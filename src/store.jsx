/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useMemo } from 'react'
import { go, usePersistent } from './hooks.js'
import { addActivity, recordAnswer } from './lib/progress.js'
import { createSession, finishSession, resolveSession, sessionAnswers } from './lib/session.js'
import { isAnswered, isCorrect } from './lib/quiz.js'
import { byId } from './content.js'

const Ctx = createContext(null)
export const useStore = () => useContext(Ctx)

const EMPTY = {}
const NONE = []
const MAX_ATTEMPTS = 60

export function StoreProvider({ children }) {
  const [progress, setProgress] = usePersistent('progress', EMPTY)
  const [days, setDays] = usePersistent('days', EMPTY)
  const [session, setSession] = usePersistent('session', null)
  const [attempts, setAttempts] = usePersistent('attempts', NONE)
  const [labs, setLabs] = usePersistent('labs', EMPTY)

  const actions = useMemo(() => {
    const record = (answers) => {
      if (!answers.length) return
      const now = Date.now()
      setProgress((m) => answers.reduce((acc, [id, ok]) => recordAnswer(acc, id, ok, now), m))
      setDays((d) => addActivity(d, answers.length, now))
    }
    const addAttempt = (a) => setAttempts((list) => (list.some((x) => x.id === a.id) ? list : [a, ...list].slice(0, MAX_ATTEMPTS)))
    return {
      start(opts) {
        if (!opts.questions.length) return
        setSession(() => createSession({ ...opts, now: Date.now() }))
        go('sesiune')
      },
      // `fn` gets the session as stored right now, never the one from the last render: two quick key presses
      // (answer, Enter) arrive before React re-renders. A finished session (other tab, timer) is left alone.
      patch(id, fn) {
        setSession((s) => (s?.id === id ? fn(resolveSession(s, byId)?.session ?? s) : s))
      },
      confirm(id, i, q) {
        let answer = null
        setSession((stored) => {
          if (stored?.id !== id) return stored
          const s = resolveSession(stored, byId)?.session
          if (!s || s.checked[i] || !isAnswered(q, s.responses[i])) return stored
          answer = [q.id, isCorrect(q, s.responses[i])]
          return { ...s, checked: { ...s.checked, [i]: true } }
        })
        if (answer) record([answer])
      },
      finish(id) {
        let done = null
        setSession((s) => {
          if (s?.id !== id) return s
          done = s
          return null
        })
        if (!done) return
        const r = resolveSession(done, byId)
        if (!r) return go('')
        let { session: s, questions } = r
        if (s.kind === 'practice') {
          // Only confirmed questions count; stopping early is not a mistake.
          const keep = questions.map((_, i) => i).filter((i) => s.checked[i])
          if (!keep.length) return go('')
          questions = keep.map((i) => questions[i])
          s = { ...s, items: keep.map((i) => s.items[i]), responses: Object.fromEntries(keep.map((i, n) => [n, s.responses[i]])) }
        } else record(sessionAnswers(s, questions))
        addAttempt(finishSession(s, questions, Date.now()))
        go('rezultat/' + s.id)
      },
      discard() {
        setSession(() => null)
      },
      activity(n) {
        if (n > 0) setDays((d) => addActivity(d, n, Date.now()))
      },
      saveLab(id, result) {
        setLabs((l) => ({ ...l, [id]: { ...l[id], ...result } }))
      },
      addAttempt,
    }
  }, [setProgress, setDays, setSession, setAttempts, setLabs])

  const value = useMemo(() => ({ progress, days, session, attempts, labs, ...actions }), [progress, days, session, attempts, labs, actions])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
