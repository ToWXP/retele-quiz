import { useEffect, useRef, useState } from 'react'

const isSecret = (prompt) => /password|secret/i.test(prompt)

// One device console. `lines` = [{ prompt, line, output }]. Behaves like a real IOS session:
// Tab completes, ? shows help at once, arrows recall commands, Ctrl+Z ends, pasted blocks run line by line.
export function Terminal({ lines, prompt, onExec, onComplete, onHelp, disabled }) {
  const [value, setValue] = useState('')
  const [back, setBack] = useState(0)
  const [help, setHelp] = useState('')
  const input = useRef(null)
  const box = useRef(null)
  const recall = lines.filter((l) => l.line && !isSecret(l.prompt)).map((l) => l.line)

  useEffect(() => {
    box.current.scrollTop = box.current.scrollHeight
  }, [lines.length, help, prompt])

  const run = (text) => {
    onExec(text)
    setValue('')
    setBack(0)
    setHelp('')
  }
  const showRecall = (n) => {
    if (n < 0 || n > recall.length) return
    setBack(n)
    setValue(n ? recall[recall.length - n] : '')
  }
  const onKeyDown = (e) => {
    const mod = e.ctrlKey && !e.altKey
    if (e.key === 'Enter') run([value])
    else if (e.key === 'Tab' && !e.shiftKey && value) setValue(onComplete(value))
    else if (e.key === 'ArrowUp') showRecall(back + 1)
    else if (e.key === 'ArrowDown') showRecall(back - 1)
    else if (e.key === '?' && !isSecret(prompt)) setHelp(`${prompt}${value}?\n${onHelp(value)}`)
    else if (mod && e.key === 'z' && /\(config/.test(prompt)) run(['end'])
    else if (mod && e.key === 'c' && !String(window.getSelection())) { setValue(''); setHelp('') }
    else return
    e.preventDefault()
  }
  const onPaste = (e) => {
    const text = e.clipboardData.getData('text')
    if (!/[\r\n]/.test(text)) return
    e.preventDefault()
    const rows = (value + text).split(/\r?\n/)
    // The last piece has no newline after it: leave it in the prompt, as a real terminal does.
    const rest = rows.pop()
    run(rows)
    setValue(rest)
  }

  return (
    // Clicking anywhere focuses the prompt, unless the user is selecting text to copy.
    <div className="terminal" ref={box} onClick={() => !String(window.getSelection()) && input.current?.focus({ preventScroll: true })}>
      {lines.map((l, i) => (
        <pre key={i}><span className="prompt">{l.prompt}</span>{isSecret(l.prompt) ? '' : l.line}{l.output && '\n' + l.output.replace(/\n$/, '')}</pre>
      ))}
      {help && <pre className="help">{help}</pre>}
      <div className="cmdline">
        <span className="prompt">{prompt}</span>
        <input ref={input} value={value} disabled={disabled} type={isSecret(prompt) ? 'password' : 'text'} aria-label="Linie de comandă"
          autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false}
          onChange={(e) => { setValue(e.target.value); setHelp('') }} onKeyDown={onKeyDown} onPaste={onPaste} />
      </div>
    </div>
  )
}
