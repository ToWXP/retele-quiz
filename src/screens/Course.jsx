import { topics } from '../content.js'
import { MODULE_LABEL } from '../labels.js'
import { Inline, Rich } from '../components/Rich.jsx'

const files = Object.values(import.meta.glob('../data/lessons/*.json', { eager: true, import: 'default' }))
const lessons = new Map(files.flatMap((m) => m.lessons.map((l) => [l.topic, l])))

export default function Course({ topic }) {
  const at = topics.findIndex((t) => t.id === topic)
  return at < 0 ? <Contents /> : <Lesson t={topics[at]} prev={topics[at - 1]} next={topics[at + 1]} />
}

function Contents() {
  return (
    <>
      <h1 className="page-title">Curs</h1>
      <p className="muted lead">Câte o lecție scurtă pentru fiecare punct din programa AcadNet 2027.</p>
      {[1, 2, 3, 4].map((m) => (
        <section key={m} className="card">
          <h2>{MODULE_LABEL[m]}</h2>
          {topics.filter((t) => t.module === m).map((t) => (
            <a key={t.id} className="lesson-link" href={'#/curs/' + t.id}><span className="num">{t.syllabus.join(', ')}</span>{t.title}</a>
          ))}
        </section>
      ))}
    </>
  )
}

function Lesson({ t, prev, next }) {
  const lesson = lessons.get(t.id)
  return (
    <article className="lesson">
      <p className="muted"><a href="#/curs">Curs</a> · {MODULE_LABEL[t.module]}</p>
      <h1 className="page-title">{t.title}</h1>
      {!lesson && <p className="card">Lecția nu este disponibilă încă.</p>}
      {lesson && (
        <>
          <p className="lead"><Inline text={lesson.summary} /></p>
          {lesson.sections.map((s) => (
            <section key={s.heading} className="card">
              <h2>{s.heading}</h2>
              <Rich text={s.body} />
              {s.code && <pre className="code">{s.code}</pre>}
            </section>
          ))}
          {lesson.commands.length > 0 && (
            <section className="card">
              <h2>Comenzi</h2>
              <dl className="commands">
                {lesson.commands.map((c) => <div key={c.cmd}><dt><code>{c.cmd}</code></dt><dd><Inline text={c.desc} /></dd></div>)}
              </dl>
            </section>
          )}
          {lesson.traps.length > 0 && (
            <section className="card traps">
              <h2>Capcane la concurs</h2>
              <ul>{lesson.traps.map((x) => <li key={x}><Inline text={x} /></li>)}</ul>
            </section>
          )}
        </>
      )}
      <div className="row between">
        {prev ? <a className="btn" href={'#/curs/' + prev.id}>← {prev.title}</a> : <span />}
        <a className="btn primary" href={'#/teorie/' + t.id}>Exersează tema</a>
        {next ? <a className="btn" href={'#/curs/' + next.id}>{next.title} →</a> : <span />}
      </div>
    </article>
  )
}
