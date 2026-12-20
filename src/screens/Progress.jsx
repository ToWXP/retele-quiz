import { useMemo, useState } from 'react'
import { useStore } from '../store.jsx'
import { useNow } from '../hooks.js'
import { allQuestions, topics } from '../content.js'
import { dayKey, topicStats } from '../lib/progress.js'
import { clearAll, exportAll, importAll } from '../lib/storage.js'
import { count, dateTime, duration, MODULE_LABEL, pct } from '../labels.js'

const DAYS = 28

export default function Progress() {
  const { progress, days, attempts } = useStore()
  const now = useNow(60_000)
  const [error, setError] = useState('')
  const stats = useMemo(() => topicStats(allQuestions, progress), [progress])
  const recent = Array.from({ length: DAYS }, (_, i) => {
    const d = new Date(now)
    d.setHours(12, 0, 0, 0)
    d.setDate(d.getDate() - (DAYS - 1 - i))
    return { key: dayKey(d), n: days[dayKey(d)] ?? 0 }
  })
  const max = Math.max(1, ...recent.map((d) => d.n))

  const download = () => {
    const url = URL.createObjectURL(new Blob([exportAll()], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `retele-quiz-${dayKey(now)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const restore = async (file) => {
    if (!file || !confirm('Progresul de pe acest dispozitiv va fi înlocuit cu cel din fișier. Continui?')) return
    try {
      importAll(await file.text())
      location.reload()
    } catch (e) {
      setError(e.message)
    }
  }
  const wipe = () => {
    if (!confirm('Ștergi definitiv tot progresul de pe acest dispozitiv?')) return
    clearAll()
    location.reload()
  }

  return (
    <>
      <h1 className="page-title">Progres</h1>
      <section className="card">
        <h2>Ultimele {DAYS} de zile</h2>
        <div className="days">
          {recent.map((d) => <i key={d.key} title={`${d.key}: ${count(d.n, 'răspuns', 'răspunsuri')}`} style={{ height: d.n ? `${Math.max(8, (d.n / max) * 100)}%` : 3, opacity: d.n ? 1 : 0.35 }} />)}
        </div>
      </section>

      <section className="card">
        <h2>Istoric</h2>
        {attempts.length === 0 && <p className="muted">Nicio sesiune încheiată încă.</p>}
        {attempts.map((a) => (
          <a key={a.id} className="history" href={a.kind === 'lab' ? '#/practic/' + a.labId : '#/rezultat/' + a.id}>
            <span>{a.title}<small className="muted"> · {dateTime(a.at)} · {duration(a.seconds)}</small></span><b>{pct(a.points, a.max)}%</b>
          </a>
        ))}
      </section>

      {[1, 2, 3, 4].map((m) => (
        <section key={m} className="card">
          <h2>{MODULE_LABEL[m]}</h2>
          {topics.filter((t) => t.module === m).map((t) => {
            const s = stats[t.id] ?? { seen: 0, right: 0, total: 0 }
            return (
              <a key={t.id} className="topic-line" href={'#/teorie/' + t.id}>
                <span>{t.title}</span><span className="bar"><i style={{ width: pct(s.right, s.total) + '%' }} /></span><b>{s.right}/{s.total}</b>
              </a>
            )
          })}
        </section>
      ))}

      <section className="card">
        <h2>Datele tale</h2>
        <p className="muted">Totul este salvat doar în acest browser. Descarcă un backup ca să continui pe alt dispozitiv.</p>
        <div className="row">
          <button className="btn" onClick={download}>Descarcă backup</button>
          <label className="btn">Încarcă backup<input type="file" accept="application/json,.json" hidden onChange={(e) => { restore(e.target.files[0]); e.target.value = '' }} /></label>
          <button className="btn danger" onClick={wipe}>Șterge progresul</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </>
  )
}
