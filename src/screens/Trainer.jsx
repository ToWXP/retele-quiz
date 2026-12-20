import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Inline } from '../components/Rich.jsx'
import { usePersistent } from '../hooks.js'
import { checkDrillItem, drills } from '../lib/drills.js'
import { createRng, generators, shuffle } from '../lib/generators.js'
import './trainer.css'

const SPRINT_SECONDS = 60
const RETRY_AFTER = 3 // un item greșit revine după atâtea întrebări
const LEVELS = ['Ușor', 'Județeană', 'Națională']
// Salvat în localStorage (rq.trainer.stats): { [id]: { correct, total, ... } }
const NO_STATS = {}

const rng = createRng()
const percent = (correct, total) => (total ? `${Math.round((100 * correct) / total)}%` : '-')

/** Exercițiu nou, diferit de cel dinainte. */
function nextExercise(generator, level, previous) {
  for (let i = 0; ; i++) {
    const exercise = generator.generate(rng, level)
    if (i > 10 || exercise.prompt !== previous?.prompt || exercise.code !== previous?.code) return exercise
  }
}

/** Enter ținut apăsat nu trebuie să verifice și să treacă mai departe dintr-o dată. */
const ignoreRepeat = e => {
  if (e.key === 'Enter' && e.repeat) e.preventDefault()
}

const plainInput = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'none', spellCheck: false }

/** Explicație pas cu pas; liniile indentate cu 4 spații sunt preformatate. */
function Explanation({ text }) {
  const blocks = []
  for (const line of text.split('\n')) {
    const pre = line.startsWith('    ')
    const last = blocks.at(-1)
    if (pre && last?.pre) last.lines.push(line.slice(4))
    else blocks.push({ pre, lines: [pre ? line.slice(4) : line] })
  }
  return blocks.map((block, i) => (block.pre
    ? <pre className="code" key={i}>{block.lines.join('\n')}</pre>
    : <p key={i}><Inline text={block.lines[0]} /></p>))
}

function Field({ field, value, onChange, result, autoFocus }) {
  const id = useId()
  const state = result === undefined ? '' : result ? 'right' : 'wrong'
  const done = result !== undefined
  const verdict = done && (
    <span className={`tr-verdict ${state}`}>{result ? '✓ corect' : <>✗ corect: <b>{field.answer}</b></>}</span>
  )
  if (field.options) {
    return (
      <fieldset className="tr-field tr-choice">
        <legend>{field.label}</legend>
        <div className="row">
          {field.options.map((option, i) => {
            const mark = done && field.check(option) ? 'right' : done && value === option ? 'wrong' : ''
            return (
              <label key={option} className={`tr-option ${mark}`}>
                <input type="radio" name={id} value={option} checked={value === option} disabled={done && value !== option}
                  onChange={() => onChange(option)} autoFocus={autoFocus && i === 0} />
                {option}
              </label>
            )
          })}
        </div>
        {verdict}
      </fieldset>
    )
  }
  return (
    <div className="tr-field">
      <label htmlFor={id}>{field.label}</label>
      <input id={id} className={`input wide ${state}`} value={value} placeholder={field.placeholder} inputMode={field.inputMode}
        readOnly={done} autoFocus={autoFocus} onChange={e => onChange(e.target.value)} {...plainInput} />
      {verdict}
    </div>
  )
}

function Practice({ generator, stats, saveStats, onActivity, onExit }) {
  const [level, setLevel] = useState(stats.level ?? 1)
  const [round, setRound] = useState(() => ({ n: 0, exercise: nextExercise(generator, level) }))
  const [values, setValues] = useState({})
  const [results, setResults] = useState(null)
  const [hint, setHint] = useState(false)
  const [session, setSession] = useState({ correct: 0, total: 0, streak: 0 })
  const nextButton = useRef(null)
  const { exercise, n } = round

  // După verificare Enter apasă „Următorul”, iar pe telefon tastatura se închide și se vede rezolvarea.
  useEffect(() => {
    if (results) nextButton.current?.focus({ preventScroll: true })
  }, [results])

  function advance(newLevel = level) {
    setRound({ n: n + 1, exercise: nextExercise(generator, newLevel, exercise) })
    setValues({})
    setResults(null)
    setHint(false)
  }

  function changeLevel(newLevel) {
    if (newLevel === level) return
    setLevel(newLevel)
    saveStats(s => ({ ...s, level: newLevel }))
    advance(newLevel)
  }

  function check(giveUp = false) {
    if (!giveUp && exercise.fields.every(f => !values[f.key]?.trim())) return setHint(true)
    const checked = Object.fromEntries(exercise.fields.map(f => [f.key, f.check(values[f.key] ?? '')]))
    const ok = Object.values(checked).every(Boolean)
    const streak = ok ? session.streak + 1 : 0
    setResults(checked)
    setHint(false)
    setSession(s => ({ correct: s.correct + ok, total: s.total + 1, streak }))
    saveStats(s => ({
      ...s, level, correct: (s.correct ?? 0) + ok, total: (s.total ?? 0) + 1, bestStreak: Math.max(s.bestStreak ?? 0, streak),
    }))
    onActivity?.({ kind: 'trainer', id: generator.id, correct: ok ? 1 : 0, total: 1 })
  }

  const allRight = results && Object.values(results).every(Boolean)
  return (
    <>
      <div className="row between">
        <h1 className="page-title">{generator.title}</h1>
        <button type="button" className="btn small" onClick={onExit}>← Antrenor</button>
      </div>
      <div className="row between">
        <div className="row" role="group" aria-label="Nivel">
          {LEVELS.map((name, i) => (
            <button type="button" key={name} className={`chip pick ${level === i + 1 ? 'on' : ''}`} aria-pressed={level === i + 1}
              title={generator.levels[i]} onClick={() => changeLevel(i + 1)}>{i + 1}. {name}</button>
          ))}
        </div>
        <div className="row tr-score">
          <span>Serie <b>{session.streak}</b></span>
          <span>Record <b>{stats.bestStreak ?? 0}</b></span>
          <span>Corecte <b>{session.correct}/{session.total}</b></span>
        </div>
      </div>
      <form className="card" onKeyDown={ignoreRepeat} onSubmit={e => {
        e.preventDefault()
        if (results) advance()
        else check()
      }}>
        <p className="tr-prompt"><Inline text={exercise.prompt} /></p>
        {exercise.code && <pre className={`code ${exercise.code.includes('\n') ? '' : 'pre'}`}>{exercise.code}</pre>}
        <div className="tr-fields" key={n}>
          {exercise.fields.map((field, i) => (
            <Field key={field.key} field={field} value={values[field.key] ?? ''} result={results?.[field.key]} autoFocus={i === 0}
              onChange={value => !results && setValues(v => ({ ...v, [field.key]: value }))} />
          ))}
        </div>
        <div className="row actions">
          <button ref={nextButton} className="btn primary">{results ? 'Următorul' : 'Verifică'} <kbd className="desktop">Enter</kbd></button>
          {!results && <button type="button" className="btn" onClick={() => check(true)}>Arată rezolvarea</button>}
        </div>
        <div aria-live="polite">
          {hint && <p className="hint tr-gap">Completează cel puțin un câmp sau apasă „Arată rezolvarea”.</p>}
          {results && (
            <div className={`feedback ${allRight ? 'right' : 'wrong'}`}>
              <strong>{allRight ? 'Corect!' : 'Nu chiar. Rezolvarea:'}</strong>
              <Explanation text={exercise.explanation} />
            </div>
          )}
        </div>
      </form>
    </>
  )
}

const newRun = (drill, timed) => ({
  timed, endsAt: timed ? Date.now() + SPRINT_SECONDS * 1000 : null,
  queue: shuffle(rng, drill.items), correct: 0, total: 0, last: null, waiting: false, missed: [],
})

function Sprint({ drill, stats, saveStats, onActivity, onExit }) {
  const [run, setRun] = useState(null)
  const [summary, setSummary] = useState(null)
  const [input, setInput] = useState('')
  const [left, setLeft] = useState(SPRINT_SECONDS)
  const field = useRef(null)

  function start(timed) {
    setRun(newRun(drill, timed))
    setSummary(null)
    setInput('')
    setLeft(SPRINT_SECONDS)
  }

  function finish(done) {
    setRun(null)
    setSummary({ ...done, record: done.timed && done.correct > (stats.best60 ?? 0) })
    if (done.total === 0) return
    saveStats(s => ({
      ...s, correct: (s.correct ?? 0) + done.correct, total: (s.total ?? 0) + done.total,
      best60: done.timed ? Math.max(s.best60 ?? 0, done.correct) : s.best60,
    }))
    onActivity?.({ kind: 'trainer', id: drill.id, correct: done.correct, total: done.total })
  }

  const tick = useEffectEvent(() => {
    const remaining = run.endsAt - Date.now()
    if (remaining <= 0) finish(run)
    else setLeft(Math.ceil(remaining / 1000))
  })
  const endsAt = run?.endsAt
  useEffect(() => {
    if (!endsAt) return
    const timer = setInterval(() => tick(), 200)
    return () => clearInterval(timer)
  }, [endsAt])

  function answer(text) {
    const [item, ...rest] = run.queue
    const ok = checkDrillItem(drill, item, text)
    const next = { ...run, correct: run.correct + ok, total: run.total + 1, last: { item, ok }, waiting: !ok, queue: rest }
    if (!ok) {
      next.queue.splice(RETRY_AFTER, 0, item)
      if (!run.missed.includes(item)) next.missed = [...run.missed, item]
    } else if (rest.length === 0) {
      if (!run.timed) return finish(next)
      next.queue = shuffle(rng, drill.items)
    }
    setRun(next)
    if (ok) setInput('')
    field.current?.focus()
  }

  function resume() {
    setRun({ ...run, waiting: false, last: null })
    setInput('')
    field.current?.focus()
  }

  const header = (
    <div className="row between">
      <h1 className="page-title">{drill.title}</h1>
      <button type="button" className="btn small" onClick={() => {
        if (run) finish(run)
        onExit()
      }}>← Antrenor</button>
    </div>
  )

  if (!run) {
    return (
      <>
        {header}
        {summary && (
          <section className="card" aria-live="polite">
            <h2>{summary.timed ? 'Timpul a expirat' : summary.queue.length ? 'Rundă oprită' : 'Rundă terminată'}{summary.record ? ' · record nou!' : ''}</h2>
            <p className="score">{summary.correct}<small>/{summary.total} răspunsuri corecte</small></p>
            {summary.missed.length > 0 && (
              <div className="tr-missed">
                <h3>De repetat</h3>
                {summary.missed.map(item => <p key={item.q}>{item.q}: <b>{item.accept[0]}</b>{item.note && <span className="muted"> {item.note}</span>}</p>)}
              </div>
            )}
          </section>
        )}
        <section className="card">
          <p className="tr-prompt">{drill.description} {drill.items.length} întrebări. Ce greșești revine după câteva întrebări.</p>
          {drill.kind === 'command' && <p className="muted">Merg și prescurtările acceptate de IOS, de exemplu <code>sh ip int br</code>.</p>}
          <div className="row actions">
            <button type="button" className="btn primary" autoFocus onClick={() => start(true)}>Sprint {SPRINT_SECONDS} s</button>
            <button type="button" className="btn" onClick={() => start(false)}>Fără limită de timp</button>
            {stats.best60 > 0 && <span className="muted">Record în {SPRINT_SECONDS} s: {stats.best60}</span>}
          </div>
        </section>
      </>
    )
  }

  // Cât timp se arată răspunsul corect, întrebarea greșită rămâne pe ecran.
  const { last, waiting } = run
  const item = waiting ? last.item : run.queue[0]
  return (
    <>
      {header}
      <div className="row between tr-score">
        <span>Corecte <b>{run.correct}/{run.total}</b></span>
        {run.timed
          ? <span className={`timer ${left <= 10 ? 'danger' : ''}`} role="timer">{left} s</span>
          : <span>Rămase <b>{run.queue.length}</b></span>}
      </div>
      <form className="card" onKeyDown={ignoreRepeat} onSubmit={e => {
        e.preventDefault()
        if (waiting) resume()
        else if (input.trim()) answer(input)
      }}>
        <label className="tr-prompt" htmlFor="tr-answer">{item.q}</label>
        <input id="tr-answer" ref={field} autoFocus className={`input wide ${waiting ? 'wrong' : ''}`} value={input} {...plainInput}
          placeholder={drill.kind === 'command' ? 'scrie comanda' : 'scrie răspunsul'} onChange={e => !waiting && setInput(e.target.value)} />
        <div className="row actions">
          <button className="btn primary">{waiting ? 'Continuă' : 'Verifică'} <kbd className="desktop">Enter</kbd></button>
          {!waiting && <button type="button" className="btn" onClick={() => answer('')}>Nu știu</button>}
          {!run.timed && <button type="button" className="btn" onClick={() => finish(run)}>Termină runda</button>}
        </div>
        <div aria-live="polite">
          {last && (
            <p className={`tr-last ${last.ok ? 'right' : 'wrong'}`}>
              {last.ok ? '✓ ' : '✗ corect: '}{last.ok && <span className="muted">{last.item.q}: </span>}<b>{last.item.accept[0]}</b>
              {last.item.note && <span className="muted"> {last.item.note}</span>}
            </p>
          )}
        </div>
      </form>
    </>
  )
}

function Tile({ title, description, stats, record, onClick }) {
  return (
    <button type="button" className="card tile" onClick={onClick}>
      <b>{title}</b>
      <span>{description}</span>
      {stats?.total > 0 && <span className="tr-tile-stats">{percent(stats.correct, stats.total)} din {stats.total}{record > 0 && ` · record ${record}`}</span>}
    </button>
  )
}

export default function Trainer({ onActivity }) {
  const [allStats, setAllStats] = usePersistent('trainer.stats', NO_STATS)
  const [open, setOpen] = useState(null)

  if (open) {
    const props = {
      stats: allStats[open.id] ?? NO_STATS,
      saveStats: fn => setAllStats(all => ({ ...all, [open.id]: fn(all[open.id] ?? {}) })),
      onActivity,
      onExit: () => setOpen(null),
    }
    return open.generate ? <Practice generator={open} {...props} /> : <Sprint drill={open} {...props} />
  }
  return (
    <>
      <h1 className="page-title">Antrenor</h1>
      <p className="muted lead">Exerciții generate la nesfârșit, cu rezolvarea pas cu pas, și runde rapide de memorat.</p>
      <h2 className="section">Calcule</h2>
      <div className="tr-grid">
        {generators.map(g => (
          <Tile key={g.id} title={g.title} description={g.description} stats={allStats[g.id]} record={allStats[g.id]?.bestStreak} onClick={() => setOpen(g)} />
        ))}
      </div>
      <h2 className="section">Viteză</h2>
      <div className="tr-grid">
        {drills.map(d => (
          <Tile key={d.id} title={d.title} description={d.description} stats={allStats[d.id]} record={allStats[d.id]?.best60} onClick={() => setOpen(d)} />
        ))}
      </div>
    </>
  )
}
