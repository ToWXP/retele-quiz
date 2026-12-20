import { useEffect, useMemo, useRef, useState } from 'react'
import { createNetwork } from '../ios/index.js'
import { useStore } from '../store.jsx'
import { useNow } from '../hooks.js'
import { load, remove, save } from '../lib/storage.js'
import { duration } from '../labels.js'
import { Rich } from '../components/Rich.jsx'
import { Topology } from '../components/Topology.jsx'
import { Terminal } from '../components/Terminal.jsx'
import './lab.css'

const NOTHING = []

// The network is rebuilt from the list of typed commands; that is all that needs saving.
function boot(lab, history) {
  const net = createNetwork(lab.topology)
  const logs = {}
  const run = (id, line) => {
    const prompt = net.prompt(id)
    const { output } = net.exec(id, line)
    logs[id] = [...(logs[id] ?? []), { prompt, line, output }]
  }
  history.forEach(([id, line]) => run(id, line))
  return { net, logs, run }
}

function Clock({ startedAt, endsAt, onEnd }) {
  const now = useNow(500)
  const over = !!endsAt && now >= endsAt
  useEffect(() => {
    if (over) onEnd()
  }, [over, onEnd])
  if (!endsAt) return <span className="timer">{duration((now - startedAt) / 1000)}</span>
  return <span className={'timer' + (endsAt - now < 600_000 ? ' danger' : '')} role="timer">{duration(Math.ceil((endsAt - now) / 1000))}</span>
}

export default function Lab({ lab }) {
  const key = 'lab.' + lab.id
  const [run, setRun] = useState(() => load(key, null))
  const begin = (mode) => {
    const now = Date.now()
    const fresh = { mode, startedAt: now, endsAt: mode === 'exam' ? now + lab.durationMin * 60_000 : null, history: [], results: {}, finished: null }
    save(key, fresh)
    setRun(fresh)
  }
  if (!run) {
    return (
      <>
        <p className="muted"><a href="#/practic">Practic</a></p>
        <h1 className="page-title">{lab.title}</h1>
        <section className="card">
          <Rich text={lab.intro} />
        </section>
        <section className="card">
          <p className="muted">În simulare ai {lab.durationMin} de minute, fără indicii și fără verificare până la predare. Pentru o cerință primești punctajul întreg sau nimic, ca la concurs.</p>
          <div className="row">
            <button className="btn primary" onClick={() => begin('practice')}>Antrenament cu verificare</button>
            <button className="btn" onClick={() => begin('exam')}>Simulare cronometrată</button>
          </div>
        </section>
      </>
    )
  }
  return <Bench key={run.startedAt} lab={lab} initial={run} storageKey={key} onReset={() => { remove(key); setRun(null) }} />
}

function Bench({ lab, initial, storageKey, onReset }) {
  const { activity, addAttempt, labs, saveLab } = useStore()
  const [state, setState] = useState(initial)
  const [bench] = useState(() => boot(lab, initial.history))
  const [, redraw] = useState(0)
  const [active, setActive] = useState(lab.topology.devices[0].id)
  const [open, setOpen] = useState({})
  const { net, logs } = bench
  const exam = state.mode === 'exam'
  const locked = !!state.finished
  const max = lab.tasks.reduce((s, t) => s + t.points, 0)
  const points = lab.tasks.reduce((s, t) => s + (state.results[t.id]?.ok ? t.points : 0), 0)
  const latest = useRef(state)

  const commit = (next) => {
    latest.current = next
    save(storageKey, next)
    setState(next)
  }
  const exec = (lines) => {
    if (latest.current.finished) return
    lines.forEach((l) => bench.run(active, l))
    commit({ ...latest.current, history: [...latest.current.history, ...lines.map((l) => [active, l])] })
  }
  const grade = (tasks) => {
    const results = { ...latest.current.results }
    for (const t of tasks) results[t.id] = net.gradeTask(t)
    return results
  }
  const total = (results) => lab.tasks.reduce((s, t) => s + (results[t.id]?.ok ? t.points : 0), 0)
  const remember = (results) => saveLab(lab.id, { best: Math.max(labs[lab.id]?.best ?? 0, total(results)) })
  const check = (tasks) => {
    const before = latest.current.results
    const results = grade(tasks)
    activity(tasks.filter((t) => results[t.id].ok && !before[t.id]?.ok).length)
    commit({ ...latest.current, results })
    remember(results)
  }
  const finish = () => {
    if (latest.current.finished) return
    const now = Date.now()
    const results = grade(lab.tasks)
    const got = total(results)
    commit({ ...latest.current, results, finished: now })
    remember(results)
    activity(lab.tasks.filter((t) => results[t.id].ok).length)
    const { startedAt, endsAt } = latest.current
    addAttempt({ id: `l${startedAt}`, kind: 'lab', labId: lab.id, title: lab.title, at: now, seconds: Math.round((Math.min(now, endsAt ?? now) - startedAt) / 1000), points: got, max })
  }
  const finishRef = useRef(finish)
  useEffect(() => {
    finishRef.current = finish
  })
  const onTimeUp = useMemo(() => () => finishRef.current(), [])

  const device = net.devices.find((d) => d.id === active)
  const showDetails = !exam || locked

  return (
    <>
      <div className="row between">
        <div>
          <p className="muted"><a href="#/practic">Practic</a> · {exam ? 'Simulare' : 'Antrenament'}</p>
          <h1 className="page-title">{lab.title}</h1>
        </div>
        <div className="row">
          {(!exam || locked) && <span className="chip accent">{points}/{max}p</span>}
          {!locked && <Clock startedAt={state.startedAt} endsAt={state.endsAt} onEnd={onTimeUp} />}
          {!locked && !exam && <button className="btn" onClick={() => check(lab.tasks)}>Verifică tot</button>}
          {!locked && <button className="btn primary" onClick={() => confirm('Închei laboratorul? Configurația nu mai poate fi modificată.') && finish()}>Predă</button>}
          <button className="btn" onClick={() => (locked || confirm('Ștergi configurația și o iei de la capăt?')) && onReset()}>De la capăt</button>
        </div>
      </div>
      {locked && <p className="card highlight">Laborator încheiat: {points} din {max} puncte. Deschide cerințele ca să vezi ce a lipsit și rezolvarea.</p>}

      <div className="lab">
        <div className="lab-tasks">
          <details className="card" open={!initial.history.length}>
            <summary><b>Scenariu</b></summary>
            <Rich text={lab.intro} />
          </details>
          {lab.tasks.map((t, i) => {
            const r = showDetails ? state.results[t.id] : null
            const o = open[t.id] ?? {}
            const set = (part) => setOpen({ ...open, [t.id]: { ...o, ...part } })
            return (
              <section key={t.id} className={'card task' + (r ? (r.ok ? ' right' : ' wrong') : '')}>
                <div className="row between"><h3>{i + 1}. {t.title}</h3><span className="chip">{t.points}p{r && (r.ok ? ' ✓' : ' ✗')}</span></div>
                <Rich text={t.text} />
                {r && !r.ok && <ul className="fails">{[...new Set(r.results.filter((x) => !x.ok).map((x) => x.detail))].slice(0, 6).map((d) => <li key={d}>{d}</li>)}</ul>}
                {(o.hints > 0) && <ul className="hints">{t.hints.slice(0, o.hints).map((h) => <li key={h}>{h}</li>)}</ul>}
                {showDetails && (
                  <div className="row">
                    {!locked && <button className="btn small primary" onClick={() => check([t])}>Verifică</button>}
                    {!locked && (t.hints ?? NOTHING).length > (o.hints ?? 0) && <button className="btn small" onClick={() => set({ hints: (o.hints ?? 0) + 1 })}>Indiciu</button>}
                    <button className="btn small" aria-expanded={!!o.solution} onClick={() => set({ solution: !o.solution })}>{o.solution ? 'Ascunde rezolvarea' : 'Rezolvare'}</button>
                  </div>
                )}
                {o.solution && showDetails && Object.entries(t.solution).map(([id, cmds]) => (
                  <div key={id}>
                    <button className="linklike" onClick={() => setActive(id)}>{net.devices.find((d) => d.id === id)?.label ?? id}</button>
                    <pre className="code">{cmds.join('\n')}</pre>
                  </div>
                ))}
              </section>
            )
          })}
        </div>

        <div className="lab-bench">
          <div className="card flush"><Topology topology={lab.topology} net={net} active={active} onSelect={setActive} /></div>
          <div className="card flush">
            <div className="term-head">
              <select className="input" aria-label="Echipament" value={active} onChange={(e) => setActive(e.target.value)}>
                {net.devices.map((d) => <option key={d.id} value={d.id}>{d.label ?? d.id}</option>)}
              </select>
              <span className="hint">{device?.kind === 'pc' || device?.kind === 'server' ? 'ip, ipconfig, ping, tracert, help' : 'Tab completează · ? ajutor · ↑ istoric · Ctrl+Z ieșire'}</span>
            </div>
            <Terminal key={active} lines={logs[active] ?? NOTHING} prompt={net.prompt(active)} disabled={locked}
              onExec={(l) => { exec(l); redraw((n) => n + 1) }} onComplete={(v) => net.complete(active, v)} onHelp={(v) => net.help(active, v)} />
          </div>
        </div>
      </div>
    </>
  )
}
