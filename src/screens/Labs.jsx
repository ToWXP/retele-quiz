import { useStore } from '../store.jsx'
import { topicById } from '../content.js'
import { count, DIFFICULTY_LABEL, pct, STAGE_LABEL } from '../labels.js'
import Lab from './Lab.jsx'

const labs = Object.values(import.meta.glob('../data/labs/*.json', { eager: true, import: 'default' }))
const past = labs.filter((l) => l.source === 'acadnet').sort((a, b) => b.year - a.year || b.stage.localeCompare(a.stage))
const original = labs.filter((l) => l.source !== 'acadnet').sort((a, b) => a.difficulty - b.difficulty || a.title.localeCompare(b.title, 'ro'))

// Original contest files, for training in Packet Tracer itself.
const ORIGINALS = [
  { title: 'Națională 2026', files: [['Subiect', '2026-nationala-subiect.pdf'], ['Barem', '2026-nationala-barem.pdf']] },
  { title: 'Județeană 2026', files: [['Packet Tracer', '2026-judeteana.pka'], ['Barem', '2026-judeteana-barem.txt']] },
  { title: 'Națională 2025', files: [['Packet Tracer', '2025-nationala.pka'], ['Barem', '2025-nationala-barem.txt']] },
  { title: 'Județeană 2025', files: [['Packet Tracer', '2025-judeteana.pka'], ['Barem', '2025-judeteana-barem.txt']] },
  { title: 'Națională 2024', files: [['Packet Tracer', '2024-nationala.pka'], ['Barem', '2024-nationala-barem.txt']] },
  { title: 'Județeană 2024', files: [['Packet Tracer', '2024-judeteana.pka'], ['Barem', '2024-judeteana-barem.txt']] },
]

function LabCard({ lab, state }) {
  const max = lab.tasks.reduce((s, t) => s + t.points, 0)
  return (
    <a className="card tile" href={'#/practic/' + lab.id}>
      <span className="row between">
        <b>{lab.title}</b>
        <span className={'chip d' + lab.difficulty}>{lab.stage ? STAGE_LABEL[lab.stage] : DIFFICULTY_LABEL[lab.difficulty]}</span>
      </span>
      <span>{count(lab.tasks.length, 'cerință', 'cerințe')} · {lab.topology.devices.length} echipamente · {lab.durationMin} min</span>
      <span>{lab.topics.slice(0, 4).map((t) => topicById.get(t)?.title).join(' · ')}</span>
      <span className="bar"><i style={{ width: pct(state?.best ?? 0, max) + '%' }} /></span>
      <span>{state?.best === undefined ? 'Neîncercat' : `Cel mai bun: ${state.best}/${max}p`}</span>
    </a>
  )
}

export default function Labs({ id }) {
  const { labs: results } = useStore()
  const lab = labs.find((l) => l.id === id)
  if (lab) return <Lab key={lab.id} lab={lab} />
  return (
    <>
      <h1 className="page-title">Practic</h1>
      <p className="muted lead">Configurezi routere, switch-uri și calculatoare într-un simulator Cisco IOS. Se verifică starea rețelei, nu comenzile scrise, deci orice rezolvare corectă e acceptată.</p>
      {id && <p className="card">Laboratorul „{id}” nu există.</p>}
      {past.length > 0 && <h2 className="section">După subiectele AcadNet</h2>}
      <div className="grid2">{past.map((l) => <LabCard key={l.id} lab={l} state={results[l.id]} />)}</div>
      {original.length > 0 && <h2 className="section">Laboratoare pe teme</h2>}
      <div className="grid2">{original.map((l) => <LabCard key={l.id} lab={l} state={results[l.id]} />)}</div>
      <section className="card">
        <h2>Fișierele originale</h2>
        <p className="muted">La concurs se lucrează în Cisco Packet Tracer 9. Antrenează-te și acolo înainte de probă.</p>
        {ORIGINALS.map((o) => (
          <div key={o.title} className="history">
            <span>{o.title}</span>
            <span className="row">{o.files.map(([label, f]) => <a key={f} href={'practic/' + f} download>{label}</a>)}</span>
          </div>
        ))}
      </section>
    </>
  )
}
