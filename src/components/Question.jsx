import { useState } from 'react'
import { isCorrect, solutionText } from '../lib/quiz.js'
import { DIFFICULTY_LABEL, TYPE_LABEL } from '../labels.js'
import { topicById } from '../content.js'
import { Inline, Rich } from './Rich.jsx'

const LETTERS = 'ABCDEFGHIJKLMNOP'

function Choice({ q, order, response, onChange, revealed }) {
  const multi = q.type === 'multi'
  const pick = (i) => onChange(multi ? (response.includes(i) ? response.filter((x) => x !== i) : [...response, i]) : [i])
  return (
    <div className="options" role={multi ? 'group' : 'radiogroup'}>
      {order.map((i, pos) => {
        const on = response.includes(i)
        const right = q.answers.includes(i)
        const state = revealed ? (right ? ' right' : on ? ' wrong' : '') : on ? ' on' : ''
        return (
          <button key={i} type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={on} className={'option' + state} disabled={revealed} onClick={() => pick(i)}>
            <span className="letter">{LETTERS[pos]}</span>
            <span className="option-text"><Inline text={q.options[i]} /></span>
            {revealed && (right || on) && <span className="mark">{right ? '✓' : '✗'}</span>}
          </button>
        )
      })}
    </div>
  )
}

function Order({ q, response, onChange, revealed }) {
  const [drag, setDrag] = useState(null)
  const current = response.length ? response : q.options.map((_, i) => i)
  const move = (from, to) => {
    if (to < 0 || to >= current.length || from === to) return
    const next = [...current]
    next.splice(to, 0, next.splice(from, 1)[0])
    onChange(next)
  }
  return (
    <div className="options">
      {!revealed && <p className="hint">Trage elementele sau folosește săgețile.</p>}
      {current.map((i, pos) => {
        const ok = q.answers[pos] === i
        return (
          <div key={i} className={'option order' + (revealed ? (ok ? ' right' : ' wrong') : drag === pos ? ' on' : '')} draggable={!revealed}
            onDragStart={() => setDrag(pos)} onDragEnd={() => setDrag(null)} onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, pos); setDrag(null) }}>
            <span className="letter">{pos + 1}</span>
            <span className="option-text"><Inline text={q.options[i]} /></span>
            {revealed
              ? <span className="mark">{ok ? '✓' : `→ ${q.answers.indexOf(i) + 1}`}</span>
              : <span className="arrows">
                  <button type="button" aria-label="Mută în sus" disabled={pos === 0} onClick={() => move(pos, pos - 1)}>▲</button>
                  <button type="button" aria-label="Mută în jos" disabled={pos === current.length - 1} onClick={() => move(pos, pos + 1)}>▼</button>
                </span>}
          </div>
        )
      })}
    </div>
  )
}

function Match({ q, order, response, onChange, revealed }) {
  return (
    <div className="match">
      {q.left.map((l, i) => {
        const ok = response[i] === q.answers[i]
        return (
          <label key={i} className={'match-row' + (revealed ? (ok ? ' right' : ' wrong') : '')}>
            <span><Inline text={l} /></span>
            <select className="input" disabled={revealed} value={response[i] ?? ''}
              onChange={(e) => onChange(q.left.map((_, j) => (j === i ? (e.target.value === '' ? null : Number(e.target.value)) : response[j] ?? null)))}>
              <option value="">alege…</option>
              {order.map((r) => <option key={r} value={r}>{q.right[r]}</option>)}
            </select>
            {revealed && !ok && <span className="match-fix">✓ {q.right[q.answers[i]]}</span>}
          </label>
        )
      })}
    </div>
  )
}

function Written({ q, response, onChange, revealed }) {
  return (
    <input className={'input wide' + (revealed ? (isCorrect(q, response) ? ' right' : ' wrong') : '')} value={response} disabled={revealed}
      inputMode={q.type === 'numeric' ? 'decimal' : 'text'} autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false}
      placeholder={q.type === 'numeric' ? 'Scrie numărul' : 'Scrie răspunsul'} aria-label="Răspuns" onChange={(e) => onChange(e.target.value)} />
  )
}

const KINDS = { single: Choice, multi: Choice, order: Order, match: Match, numeric: Written, text: Written }

export function Question({ q, order, response, onChange, revealed = false, hideTopic = false, children }) {
  const Kind = KINDS[q.type]
  const ok = revealed && isCorrect(q, response)
  // "Fie topologia de mai sus": then the picture has to come first.
  const above = /de mai sus/i.test(q.question)
  const image = q.image && <a href={q.image} target="_blank" rel="noreferrer" title="Deschide imaginea mare"><img className="qimg" src={q.image} alt={q.imageAlt} /></a>
  return (
    <div>
      <div className="row tags">
        {!hideTopic && <span className="chip accent">{topicById.get(q.topic)?.title}</span>}
        <span className="chip">{TYPE_LABEL[q.type]}</span>
        {!hideTopic && <span className={'chip d' + q.difficulty}>{DIFFICULTY_LABEL[q.difficulty]}</span>}
      </div>
      {above && image}
      <Rich text={q.question} className="question" />
      {q.code && <pre className="code">{q.code}</pre>}
      {!above && image}
      <Kind key={q.id} q={q} order={order} response={response} onChange={onChange ?? (() => {})} revealed={revealed} />
      {revealed && (
        <div className={'feedback ' + (ok ? 'right' : 'wrong')}>
          <strong>{ok ? 'Corect!' : 'Greșit.'}</strong>
          {!ok && ['order', 'numeric', 'text'].includes(q.type) && <p className="pre">Răspuns corect: <b>{solutionText(q)}</b></p>}
          <Rich text={q.explanation} />
          {q.keyNote && <div className="keynote"><b>Atenție, baremul oficial:</b> <Inline text={q.keyNote} /></div>}
        </div>
      )}
      {children}
    </div>
  )
}
