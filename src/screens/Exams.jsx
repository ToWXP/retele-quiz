import { useStore } from '../store.jsx'
import { allQuestions, papers } from '../content.js'
import { reviewWeight } from '../lib/progress.js'
import { sample } from '../lib/quiz.js'
import { count, dateTime, pct, STAGE_LABEL } from '../labels.js'

// Same format as the real papers.
const MOCKS = [
  { stage: 'judeteana', size: 50, durationMin: 60, pointsPerQuestion: 2, levels: [1, 2, 3] },
  { stage: 'nationala', size: 30, durationMin: 30, pointsPerQuestion: 1, levels: [2, 3] },
]

export default function Exams() {
  const { attempts, progress, session, start } = useStore()
  const begin = (opts) => {
    if (session && !confirm(`Ai o sesiune neterminată (${session.title}). O abandonezi și începi alta?`)) return
    start(opts)
  }
  const mock = (m) => begin({
    kind: 'exam', title: `Simulare ${STAGE_LABEL[m.stage].toLowerCase()}`, durationMin: m.durationMin, pointsPerQuestion: m.pointsPerQuestion,
    questions: sample(allQuestions.filter((q) => m.levels.includes(q.difficulty)), m.size, { weight: (q) => reviewWeight(progress[q.id]) }),
  })
  const real = (p, kind) => begin({
    kind, title: p.title, paperId: p.id, questions: p.questions, keepOrder: true, pointsPerQuestion: p.pointsPerQuestion,
    durationMin: kind === 'exam' ? p.durationMin : null,
  })
  return (
    <>
      <h1 className="page-title">Simulări de teorie</h1>
      <p className="muted lead">În simulare nu vezi răspunsurile până la final, iar cronometrul merge și dacă închizi pagina.</p>
      <section className="card">
        <h2>Simulare generată</h2>
        <p className="muted">Întrebări din toată programa, cu prioritate pentru cele nevăzute sau greșite.</p>
        <div className="row">
          {MOCKS.map((m) => <button key={m.stage} className="btn primary" onClick={() => mock(m)}>{STAGE_LABEL[m.stage]} · {m.size} întrebări · {m.durationMin} min</button>)}
        </div>
      </section>
      <h2 className="section">Subiecte reale</h2>
      <div className="grid2">
        {papers.map((p) => {
          const max = p.questions.length * p.pointsPerQuestion
          const tries = attempts.filter((a) => a.paperId === p.id && a.kind === 'exam')
          const best = tries.length ? Math.max(...tries.map((a) => a.points)) : null
          return (
            <section key={p.id} className="card">
              <div className="row between"><h3>{p.title}</h3><span className={'chip stage-' + p.stage}>{STAGE_LABEL[p.stage]}</span></div>
              <p className="muted">{count(p.questions.length, 'întrebare', 'întrebări')} · {p.durationMin} min · {max}p</p>
              <p className="muted">{best === null ? 'Neîncercat' : `Cel mai bun: ${best}p (${pct(best, max)}%) · ultima dată ${dateTime(tries[0].at)}`}</p>
              <div className="row">
                <button className="btn primary" onClick={() => real(p, 'exam')}>Simulare</button>
                <button className="btn" onClick={() => real(p, 'practice')}>Cu explicații</button>
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
}
