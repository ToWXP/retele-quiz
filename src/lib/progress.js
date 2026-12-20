// Learning progress as plain data. Record per question: { r, w, box, due, last, ok }
//  box = Leitner box (0..5), due = timestamp when it should come back, ok = was the last answer right.
const DAY = 86_400_000
const INTERVALS = [0, 1, 3, 7, 16, 35].map((d) => d * DAY)

export function recordAnswer(map, id, ok, now) {
  const p = map[id] ?? { r: 0, w: 0, box: 0 }
  // Repeating a question before it is due does not push it further away.
  const early = ok && p.ok && p.due > now
  const box = ok ? (early ? p.box : Math.min(p.box + 1, INTERVALS.length - 1)) : 0
  return { ...map, [id]: { r: p.r + (ok ? 1 : 0), w: p.w + (ok ? 0 : 1), box, due: early ? p.due : now + INTERVALS[box], last: now, ok } }
}

export const isMissed = (p) => !!p && !p.ok
export const isDue = (p, now) => !!p && p.due <= now

export function reviewWeight(p) {
  if (!p) return 2
  return p.ok ? 1 - p.box / 10 : 3
}

export function topicStats(questions, map) {
  const out = {}
  for (const q of questions) {
    const s = (out[q.topic] ??= { total: 0, seen: 0, right: 0, mastered: 0, missed: 0 })
    const p = map[q.id]
    s.total++
    if (!p) continue
    s.seen++
    if (p.ok) s.right++
    else s.missed++
    if (p.box >= 3) s.mastered++
  }
  return out
}

export const dayKey = (t) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function addActivity(days, n, now) {
  const k = dayKey(now)
  return { ...days, [k]: (days[k] ?? 0) + n }
}

// Consecutive active days. Today not worked yet does not break the streak.
export function streak(days, now) {
  const d = new Date(now)
  d.setHours(12, 0, 0, 0)
  if (!days[dayKey(d)]) d.setDate(d.getDate() - 1)
  let n = 0
  while (days[dayKey(d)]) {
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
}
