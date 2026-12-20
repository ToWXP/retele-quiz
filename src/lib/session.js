// A running quiz (practice or exam) as serialisable data, so a refresh or a closed tab loses nothing.
import { displayOrder, emptyResponse, isAnswered, isCorrect, score } from './quiz.js'

export function createSession({ kind, title, questions, paperId = null, durationMin = null, pointsPerQuestion = 1, keepOrder = false, now, rng }) {
  return {
    id: `s${now}`, kind, title, paperId, pointsPerQuestion,
    items: questions.map((q) => ({ id: q.id, order: displayOrder(q, { keepOrder, rng }) })),
    responses: {}, checked: {}, flags: {}, cur: 0,
    startedAt: now,
    // Wall-clock deadline: closing the tab does not stop an exam, like in the contest.
    endsAt: durationMin ? now + durationMin * 60_000 : null,
  }
}

// Joins a stored session with the current content. Questions removed from the content are dropped.
export function resolveSession(s, byId) {
  if (!s?.items?.length) return null
  const keep = s.items.map((it, i) => ({ it, i, q: byId.get(it.id) })).filter(({ it, q }) => {
    if (!q) return false
    const n = q.type === 'match' ? q.right.length : (q.options?.length ?? 0)
    return it.order.length === n
  })
  if (!keep.length) return null
  if (keep.length === s.items.length) return { session: s, questions: keep.map((k) => k.q) }
  const remap = (o) => Object.fromEntries(keep.flatMap((k, n) => (o[k.i] === undefined ? [] : [[n, o[k.i]]])))
  return {
    session: { ...s, items: keep.map((k) => k.it), responses: remap(s.responses), checked: remap(s.checked), flags: remap(s.flags), cur: Math.min(s.cur, keep.length - 1) },
    questions: keep.map((k) => k.q),
  }
}

export const responseOf = (s, i, q) => s.responses[i] ?? emptyResponse(q)

export function finishSession(s, questions, now) {
  const sc = score(questions, s.responses, s.pointsPerQuestion)
  return {
    id: s.id, kind: s.kind, title: s.title, paperId: s.paperId, at: now,
    seconds: Math.round((Math.min(now, s.endsAt ?? now) - s.startedAt) / 1000),
    ...sc,
    items: s.items, responses: s.responses,
  }
}

// [questionId, ok] for every answered question; in practice only the confirmed ones count.
export function sessionAnswers(s, questions) {
  return questions.flatMap((q, i) => (isAnswered(q, s.responses[i]) ? [[q.id, isCorrect(q, s.responses[i])]] : []))
}
