// Tiny text format used by all content: `inline code`, blank line = paragraph, "- " = bullet.
export function Inline({ text }) {
  return String(text ?? '').split(/(`[^`\n]+`)/).map((part, i) =>
    part.length > 2 && part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part)
}

export function Rich({ text, className = '' }) {
  const blocks = []
  for (const para of String(text ?? '').split(/\n{2,}/)) {
    let list = null
    let lines = []
    const flush = () => {
      if (lines.length) blocks.push({ p: lines.join('\n') })
      lines = []
    }
    for (const line of para.split('\n')) {
      if (/^\s*- /.test(line)) {
        flush()
        if (!list) blocks.push({ ul: (list = []) })
        list.push(line.replace(/^\s*- /, ''))
      } else {
        list = null
        if (line.trim()) lines.push(line)
      }
    }
    flush()
  }
  return (
    <div className={'rich ' + className}>
      {blocks.map((b, i) => b.ul
        ? <ul key={i}>{b.ul.map((li, j) => <li key={j}><Inline text={li} /></li>)}</ul>
        : <p key={i}><Inline text={b.p} /></p>)}
    </div>
  )
}
