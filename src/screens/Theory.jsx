import { useMemo, useState } from 'react'
import { useStore } from '../store.jsx'
import { usePersistent } from '../hooks.js'
import { allQuestions, bank, pastQuestions, topicById, topics } from '../content.js'
import { reviewWeight, topicStats } from '../lib/progress.js'
import { sample } from '../lib/quiz.js'
import { count, DIFFICULTY_LABEL, MODULE_LABEL, pct } from '../labels.js'

const SOURCES = { all: ['Toate', allQuestions], bank: ['Originale', bank], past: ['Din subiecte reale', pastQuestions] }
const COUNTS = [10, 20, 30, 50]
const DEFAULTS = { topics: [], levels: [1, 2, 3], source: 'all', count: 20 }

const toggle = (list, x) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

function Picks({ label, items, isOn, onPick }) {
  return (
    <div className="setting">
      <span>{label}</span>
      <div className="row">
        {items.map(([value, text]) => (
          <button key={value} className={'chip pick' + (isOn(value) ? ' on' : '')} aria-pressed={isOn(value)} onClick={() => onPick(value)}>{text}</button>
        ))}
      </div>
    </div>
  )
}

export default function Theory({ preset }) {
  const { progress, session, start } = useStore()
  const [saved, setSaved] = usePersistent('theory', DEFAULTS)
  const [cfg, setCfg] = useState(() => (topicById.has(preset) ? { ...DEFAULTS, topics: [preset] } : { ...DEFAULTS, ...saved }))
  const change = (part) => {
    const next = { ...cfg, ...part }
    setCfg(next)
    if (!preset) setSaved(() => next)
  }
  const stats = useMemo(() => topicStats(allQuestions, progress), [progress])
  const pool = SOURCES[cfg.source][1].filter((q) => (!cfg.topics.length || cfg.topics.includes(q.topic)) && cfg.levels.includes(q.difficulty))
  const begin = () => {
    if (session && !confirm(`Ai o sesiune neterminată (${session.title}). O abandonezi și începi alta?`)) return
    const title = cfg.topics.length === 1 ? topicById.get(cfg.topics[0]).title : 'Exersare'
    start({ kind: 'practice', title, questions: sample(pool, cfg.count, { weight: (q) => reviewWeight(progress[q.id]) }) })
  }

  return (
    <>
      <h1 className="page-title">Teorie pe teme</h1>
      <section className="card">
        <Picks label="Sursa" items={Object.entries(SOURCES).map(([k, [text]]) => [k, text])} isOn={(k) => cfg.source === k} onPick={(k) => change({ source: k })} />
        <Picks label="Dificultate" items={[1, 2, 3].map((d) => [d, DIFFICULTY_LABEL[d]])} isOn={(d) => cfg.levels.includes(d)} onPick={(d) => change({ levels: toggle(cfg.levels, d) })} />
        <Picks label="Întrebări" items={COUNTS.map((n) => [n, n])} isOn={(n) => cfg.count === n} onPick={(n) => change({ count: n })} />
      </section>

      {[1, 2, 3, 4].map((m) => {
        const list = topics.filter((t) => t.module === m)
        const ids = list.map((t) => t.id)
        const allOn = ids.every((id) => cfg.topics.includes(id))
        return (
          <section key={m} className="card">
            <div className="row between">
              <h2>{MODULE_LABEL[m]}</h2>
              <button className="btn small" onClick={() => change({ topics: allOn ? cfg.topics.filter((t) => !ids.includes(t)) : [...new Set([...cfg.topics, ...ids])] })}>{allOn ? 'Deselectează' : 'Tot modulul'}</button>
            </div>
            <div className="topic-grid">
              {list.map((t) => {
                const s = stats[t.id] ?? { total: 0, seen: 0, right: 0 }
                const on = cfg.topics.includes(t.id)
                return (
                  <button key={t.id} className={'topic' + (on ? ' on' : '')} aria-pressed={on} onClick={() => change({ topics: toggle(cfg.topics, t.id) })}>
                    <span>{t.title}</span>
                    <small>{s.seen ? `${s.seen}/${s.total} văzute · ${pct(s.right, s.seen)}% corecte` : count(s.total, 'întrebare', 'întrebări')}</small>
                    <span className="bar"><i style={{ width: pct(s.right, s.total) + '%' }} /></span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}

      <div className="sticky-action">
        <span className="muted">{cfg.topics.length ? count(cfg.topics.length, 'temă', 'teme') : 'Toate temele'} · {count(pool.length, 'întrebare disponibilă', 'întrebări disponibile')}</span>
        <button className="btn primary" disabled={!pool.length} onClick={begin}>Începe ({Math.min(cfg.count, pool.length)})</button>
      </div>
    </>
  )
}
