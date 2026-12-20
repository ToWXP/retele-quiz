// Pure quiz logic: shuffling, answer checking, scoring, question sampling. No React, no storage.

export function shuffle(list, rng = Math.random) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const range = (n) => Array.from({ length: n }, (_, i) => i)

// Display order of options (indexes into q.options, or q.right for match). Responses always store
// ORIGINAL indexes, so scoring does not depend on what was shown.
export function displayOrder(q, { keepOrder = false, rng = Math.random } = {}) {
  const n = q.type === 'match' ? q.right.length : (q.options?.length ?? 0)
  return keepOrder || q.fixedOrder || q.type === 'order' ? range(n) : shuffle(range(n), rng)
}

export const normalize = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

// "12", "12.0" and "12,0" are the same number; anything that is not a number is compared as text.
function sameValue(a, b) {
  const x = normalize(a), y = normalize(b)
  if (x === y) return true
  const num = /^[+-]?\d+([.,]\d+)?$/
  return num.test(x) && num.test(y) && Number(x.replace(',', '.')) === Number(y.replace(',', '.'))
}

// IOS accepts any unambiguous shortening: "sw voice vlan 150" = "switchport voice vlan 150". Keywords match by
// prefix (2+ letters); numbers, addresses and UPPERCASE names in the expected command must be exact.
const splitInterface = (s) => s.replace(/(^|\s)([a-z]+)(\d+\/[\d/]+)/gi, '$1$2 $3').trim().split(/\s+/)
export function sameCommand(expected, typed) {
  const e = splitInterface(expected), t = splitInterface(typed)
  return e.length === t.length && e.every((word, i) => {
    const w = word.toLowerCase(), x = t[i].toLowerCase()
    if (w === x) return true
    if (!/^[a-z-]+$/.test(word)) return false
    const min = /^\d+\//.test(e[i + 1] ?? '') ? 1 : 2
    return x.length >= min && w.startsWith(x)
  })
}

export function emptyResponse(q) {
  if (q.type === 'match') return q.left.map(() => null)
  if (q.type === 'numeric' || q.type === 'text') return ''
  return []
}

export function isAnswered(q, r) {
  if (r === undefined || r === null) return false
  if (q.type === 'match') return r.length > 0 && r.every((x) => x !== null && x !== undefined)
  if (q.type === 'numeric' || q.type === 'text') return normalize(r) !== ''
  return r.length > 0
}

const sameList = (a, b) => Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i])
const sameSet = (a, b) => Array.isArray(b) && a.length === b.length && a.every((x) => b.includes(x))

export function isCorrect(q, r) {
  if (!isAnswered(q, r)) return false
  switch (q.type) {
    case 'single':
    case 'multi':
      return sameSet(r, q.answers) || sameSet(r, q.officialAnswers)
    case 'order':
    case 'match':
      return sameList(r, q.answers) || sameList(r, q.officialAnswers)
    case 'numeric':
    case 'text':
      return [...q.accept, ...(q.officialAccept ?? [])].some((a) => sameValue(a, r) || (q.cli && sameCommand(a, r)))
    default:
      return false
  }
}

export function score(questions, responses, pointsPerQuestion = 1) {
  const right = questions.filter((q, i) => isCorrect(q, responses[i])).length
  const answered = questions.filter((q, i) => isAnswered(q, responses[i])).length
  return { right, answered, total: questions.length, points: right * pointsPerQuestion, max: questions.length * pointsPerQuestion }
}

// Balanced draw: goes round the topics so a mock covers the syllabus instead of whichever topic has most
// questions. `weight(q)` (higher = earlier) lets unseen or weak questions come first inside a topic.
export function sample(pool, count, { rng = Math.random, weight = () => 0 } = {}) {
  const byTopic = new Map()
  for (const q of shuffle(pool, rng)) {
    if (!byTopic.has(q.topic)) byTopic.set(q.topic, [])
    byTopic.get(q.topic).push(q)
  }
  const lists = shuffle([...byTopic.values()], rng)
  for (const l of lists) l.sort((a, b) => weight(b) - weight(a))
  const out = []
  for (let round = 0; out.length < count; round++) {
    const before = out.length
    for (const l of lists) if (round < l.length && out.length < count) out.push(l[round])
    if (out.length === before) break
  }
  return shuffle(out, rng)
}

export function solutionText(q) {
  if (q.accept) return q.accept[0]
  if (q.type === 'match') return q.left.map((l, i) => `${l} → ${q.right[q.answers[i]]}`).join('\n')
  return q.answers.map((i) => q.options[i]).join(q.type === 'order' ? ' → ' : '\n')
}
