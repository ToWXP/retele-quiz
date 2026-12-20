import { useStore } from '../store.jsx'
import { useNow } from '../hooks.js'
import { allQuestions, bank, papers, pastQuestions, topics } from '../content.js'
import { dayKey, isDue, isMissed, streak, topicStats } from '../lib/progress.js'
import { shuffle } from '../lib/quiz.js'
import { count, pct } from '../labels.js'

const REVIEW_SIZE = 30

export default function Home() {
  const { progress, days, session, start, discard } = useStore()
  const now = useNow(30_000)
  const due = allQuestions.filter((q) => isDue(progress[q.id], now))
  const missed = allQuestions.filter((q) => isMissed(progress[q.id]))
  const seen = allQuestions.filter((q) => progress[q.id]).length
  const stats = topicStats(allQuestions, progress)
  const weak = topics
    .map((t) => ({ t, s: stats[t.id] }))
    .filter(({ s }) => s?.seen >= 3 && s.right / s.seen < 0.8)
    .sort((a, b) => a.s.right / a.s.seen - b.s.right / b.s.seen)
    .slice(0, 5)
  const expired = session?.endsAt && session.endsAt <= now
  const review = (title, list) => {
    if (session && !confirm(`Ai o sesiune neterminată (${session.title}). O abandonezi și începi alta?`)) return
    start({ kind: 'practice', title, questions: shuffle(list).slice(0, REVIEW_SIZE) })
  }

  return (
    <>
      <h1 className="page-title">AcadNet · Rețele, clasele XI-XII</h1>
      <p className="muted lead">
        {count(pastQuestions.length, 'întrebare', 'întrebări')} din {papers.length} subiecte reale, {count(bank.length, 'întrebare originală', 'întrebări originale')} pe programa 2027 și laboratoare Cisco IOS direct în browser.
      </p>

      {session && (
        <section className="card highlight">
          <div className="grow">
            <b>{expired ? 'Timpul a expirat' : 'Ai o sesiune neterminată'}</b>
            <p className="muted">{session.title} · {Object.keys(session.kind === 'exam' ? session.responses : session.checked).length}/{session.items.length}</p>
          </div>
          <a className="btn primary" href="#/sesiune">{expired ? 'Vezi rezultatul' : 'Continuă'}</a>
          {!expired && <button className="btn" onClick={() => confirm('Renunți la sesiunea neterminată?') && discard()}>Renunță</button>}
        </section>
      )}

      <div className="stats">
        <div className="card stat"><b>{streak(days, now)}</b><span>zile la rând</span></div>
        <div className="card stat"><b>{days[dayKey(now)] ?? 0}</b><span>răspunsuri azi</span></div>
        <div className="card stat"><b>{pct(seen, allQuestions.length)}%</b><span>întrebări văzute</span></div>
        <div className="card stat"><b>{missed.length}</b><span>greșeli de reparat</span></div>
      </div>

      <div className="grid2">
        <button className="card tile" disabled={!due.length} onClick={() => review('Recapitulare', due)}>
          <b>Recapitularea de azi</b>
          <span>{due.length ? `${count(due.length, 'întrebare programată', 'întrebări programate')} pentru repetare` : 'Nimic de repetat acum. Întrebările revin aici la 1, 3, 7, 16 și 35 de zile.'}</span>
        </button>
        <button className="card tile" disabled={!missed.length} onClick={() => review('Greșeli', missed)}>
          <b>Greșelile mele</b>
          <span>{missed.length ? 'Rămân aici până le răspunzi corect' : 'Nicio greșeală în așteptare'}</span>
        </button>
        <a className="card tile" href="#/simulari"><b>Simulare de teorie</b><span>Subiect real sau generat, cronometrat ca la concurs</span></a>
        <a className="card tile" href="#/practic"><b>Laborator practic</b><span>Configurezi echipamente Cisco și primești punctaj. Practica e 70% din nota de la națională.</span></a>
        <a className="card tile" href="#/teorie"><b>Exersează pe teme</b><span>Alegi temele și dificultatea, cu explicație după fiecare întrebare</span></a>
        <a className="card tile" href="#/antrenor"><b>Antrenor</b><span>Subnetare, VLSM, wildcard, porturi și comenzi, la nesfârșit</span></a>
      </div>

      {weak.length > 0 && (
        <section className="card">
          <h2>Teme de întărit</h2>
          {weak.map(({ t, s }) => (
            <a key={t.id} className="topic-line" href={'#/teorie/' + t.id}>
              <span>{t.title}</span><span className="bar"><i style={{ width: pct(s.right, s.seen) + '%' }} /></span><b>{pct(s.right, s.seen)}%</b>
            </a>
          ))}
        </section>
      )}
    </>
  )
}
