import { useMemo, useState } from 'react'
import { useStore } from '../store.jsx'
import { byId, paperById, topicById } from '../content.js'
import { isAnswered, isCorrect, shuffle } from '../lib/quiz.js'
import { resolveSession, responseOf } from '../lib/session.js'
import { count, dateTime, duration, pct } from '../labels.js'
import { Question } from '../components/Question.jsx'

export default function Result({ id }) {
  const { attempts, session: active, start } = useStore()
  const attempt = attempts.find((a) => a.id === id)
  const [filter, setFilter] = useState('wrong')
  const view = useMemo(() => attempt?.items && resolveSession({ ...attempt, checked: {}, flags: {}, cur: 0 }, byId), [attempt])
  if (!view) return <div className="card center"><h2>Rezultatul nu mai este disponibil</h2><a className="btn primary" href="#/progres">Istoric</a></div>

  const { session, questions } = view
  const rows = questions.map((q, i) => ({ q, i, r: responseOf(session, i, q), ok: isCorrect(q, session.responses[i]), answered: isAnswered(q, session.responses[i]) }))
  const wrong = rows.filter((r) => !r.ok)
  const perTopic = Object.values(rows.reduce((acc, { q, ok }) => {
    const t = (acc[q.topic] ??= { id: q.topic, right: 0, total: 0 })
    t.total++
    if (ok) t.right++
    return acc
  }, {})).sort((a, b) => a.right / a.total - b.right / b.total)
  const percent = pct(attempt.points, attempt.max)
  const retry = () => {
    if (active && !confirm(`Ai o sesiune neterminată (${active.title}). O abandonezi și începi alta?`)) return
    start({ kind: 'practice', title: 'Reia greșelile', questions: shuffle(wrong.map((r) => r.q)) })
  }

  return (
    <>
      <section className="card center">
        <p className="muted">{attempt.title} · {dateTime(attempt.at)}</p>
        <div className={'score ' + (percent >= 80 ? 'good' : percent >= 60 ? 'mid' : 'bad')}>{attempt.points}<small>/{attempt.max}</small></div>
        <p>
          {percent}% · {attempt.right} corecte, {attempt.answered - attempt.right} greșite
          {attempt.total > attempt.answered && `, ${attempt.total - attempt.answered} fără răspuns`} · {duration(attempt.seconds)}
        </p>
        {paperById.get(attempt.paperId)?.stage === 'judeteana' && <p className="muted">Pentru națională ai nevoie de cel puțin 60% din punctajul total și de cel mai bun scor din județ.</p>}
        <div className="row center">
          {wrong.length > 0 && <button className="btn primary" onClick={retry}>Reia {count(wrong.length, 'greșeală', 'greșeli')}</button>}
          <a className="btn" href={attempt.kind === 'exam' ? '#/simulari' : '#/teorie'}>Altă sesiune</a>
        </div>
      </section>

      <section className="card">
        <h2>Pe teme</h2>
        {perTopic.map((t) => (
          <a key={t.id} className="topic-line" href={'#/curs/' + t.id} title="Deschide lecția">
            <span>{topicById.get(t.id)?.title}</span><span className="bar"><i style={{ width: pct(t.right, t.total) + '%' }} /></span><b>{t.right}/{t.total}</b>
          </a>
        ))}
      </section>

      <div className="row section">
        <button className={'chip pick' + (filter === 'wrong' ? ' on' : '')} aria-pressed={filter === 'wrong'} onClick={() => setFilter('wrong')}>Greșite și necompletate ({wrong.length})</button>
        <button className={'chip pick' + (filter === 'all' ? ' on' : '')} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Toate ({rows.length})</button>
      </div>
      {(filter === 'wrong' ? wrong : rows).map(({ q, i, r, answered }) => (
        <section key={q.id} className="card">
          <p className="muted">Întrebarea {i + 1}{!answered && ' · fără răspuns'}</p>
          <Question q={q} order={session.items[i].order} response={r} revealed />
        </section>
      ))}
    </>
  )
}
