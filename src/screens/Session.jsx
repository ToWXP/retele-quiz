import { useEffect, useMemo, useRef } from 'react'
import { useStore } from '../store.jsx'
import { useNow } from '../hooks.js'
import { byId } from '../content.js'
import { resolveSession, responseOf } from '../lib/session.js'
import { isAnswered, isCorrect } from '../lib/quiz.js'
import { duration } from '../labels.js'
import { Question } from '../components/Question.jsx'

function Countdown({ endsAt, onEnd }) {
  const now = useNow(500)
  const left = endsAt - now
  const over = left <= 0
  useEffect(() => {
    if (over) onEnd()
  }, [over, onEnd])
  return <span className={'timer' + (left < 300_000 ? ' danger' : left < 600_000 ? ' warn' : '')} role="timer">{duration(Math.ceil(left / 1000))}</span>
}

export default function Session() {
  const store = useStore()
  const resolved = useMemo(() => resolveSession(store.session, byId), [store.session])
  if (!resolved) return <div className="card center"><h2>Nicio sesiune activă</h2><a className="btn primary" href="#/teorie">Alege întrebări</a></div>
  return <Running key={resolved.session.id} store={store} session={resolved.session} questions={resolved.questions} />
}

function Running({ store, session, questions }) {
  const { patch, confirm: confirmAnswer, finish } = store
  const exam = session.kind === 'exam'
  const i = session.cur
  const q = questions[i]
  const order = session.items[i].order
  const response = responseOf(session, i, q)
  const revealed = !exam && !!session.checked[i]
  const answered = isAnswered(q, response)
  const last = i === questions.length - 1
  const nAnswered = questions.filter((x, n) => isAnswered(x, session.responses[n])).length
  const nDone = exam ? nAnswered : Object.keys(session.checked).length
  const top = useRef(null)
  const onEnd = useMemo(() => () => finish(session.id), [finish, session.id])

  const setResponse = (r) => patch(session.id, (s) => ({
    ...s, responses: { ...s.responses, [i]: typeof r === 'function' ? r(responseOf(s, i, q)) : r },
  }))
  const toggleFlag = () => patch(session.id, (s) => ({ ...s, flags: { ...s.flags, [i]: !s.flags[i] } }))
  const goTo = (n) => {
    if (n < 0 || n >= questions.length) return
    patch(session.id, (s) => ({ ...s, cur: n }))
    top.current?.scrollIntoView({ block: 'start' })
  }
  const end = () => {
    const left = questions.length - nAnswered
    if (exam && !confirm(left ? `Întrebări fără răspuns: ${left}. Predai lucrarea?` : 'Predai lucrarea?')) return
    finish(session.id)
  }
  const primary = () => {
    if (!exam && !revealed) confirmAnswer(session.id, i, q) // ignored while there is no answer
    else if (last) end()
    else goTo(i + 1)
  }

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const tag = e.target.tagName
      if (tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.key === 'Enter') {
        // A focused button or link keeps its own Enter, except answer options (Space toggles those).
        if (tag === 'A' || (tag === 'BUTTON' && !e.target.classList.contains('option'))) return
        e.preventDefault()
        primary()
        return
      }
      if (tag === 'INPUT') return
      if (e.key === 'ArrowRight') return goTo(i + 1)
      if (e.key === 'ArrowLeft') return goTo(i - 1)
      if (revealed || (q.type !== 'single' && q.type !== 'multi')) return
      const k = e.key.toLowerCase()
      const opt = order[/^[1-9]$/.test(k) ? Number(k) - 1 : /^[a-j]$/.test(k) ? k.charCodeAt(0) - 97 : -1]
      if (opt === undefined) return
      setResponse((now) => (q.type === 'single' ? [opt] : now.includes(opt) ? now.filter((x) => x !== opt) : [...now, opt]))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="session" ref={top}>
      <div className="row between">
        <b>{session.title}</b>
        <div className="row">
          <span className="muted">{i + 1}/{questions.length}</span>
          {session.endsAt && <Countdown endsAt={session.endsAt} onEnd={onEnd} />}
          <button className="btn small" onClick={end}>{exam ? 'Predă' : 'Încheie'}</button>
        </div>
      </div>
      <div className="bar slim"><i style={{ width: `${(nDone / questions.length) * 100}%` }} /></div>

      <section className="card">
        <Question q={q} order={order} response={response} onChange={setResponse} revealed={revealed} hideTopic={exam} />
        <div className="row between actions">
          <button className="btn" disabled={i === 0} onClick={() => goTo(i - 1)}>Înapoi</button>
          <div className="row">
            {exam && (
              <button className={'btn' + (session.flags[i] ? ' flagged' : '')} aria-pressed={!!session.flags[i]} onClick={toggleFlag}>
                {session.flags[i] ? '⚑ Marcată' : '⚐ Marchează'}
              </button>
            )}
            {!exam && !revealed && !last && <button className="btn" onClick={() => goTo(i + 1)}>Sari</button>}
            <button className="btn primary" disabled={!exam && !revealed && !answered} onClick={primary}>
              {!exam && !revealed ? 'Confirmă' : !last ? 'Următoarea' : exam ? 'Predă' : 'Vezi rezultatul'}
            </button>
          </div>
        </div>
      </section>

      <div className="nav-grid">
        {questions.map((x, n) => {
          const r = session.responses[n]
          const state = exam ? (isAnswered(x, r) ? ' done' : '') : session.checked[n] ? (isCorrect(x, r) ? ' right' : ' wrong') : ''
          return (
            <button key={x.id} className={'nav-cell' + state + (n === i ? ' cur' : '') + (session.flags[n] ? ' flag' : '')}
              aria-label={`Întrebarea ${n + 1}`} aria-current={n === i} onClick={() => goTo(n)}>{n + 1}</button>
          )
        })}
      </div>
      <p className="hint center desktop">Taste: A-F sau 1-9 alege · Enter continuă · săgeți pentru navigare</p>
    </div>
  )
}
