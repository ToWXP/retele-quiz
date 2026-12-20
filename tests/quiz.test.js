import test from 'node:test'
import assert from 'node:assert/strict'
import { displayOrder, isAnswered, isCorrect, sample, score, shuffle } from '../src/lib/quiz.js'
import { addActivity, isDue, isMissed, recordAnswer, streak, topicStats } from '../src/lib/progress.js'
import { createSession, finishSession, resolveSession, sessionAnswers } from '../src/lib/session.js'

const single = { id: 'a', topic: 't1', type: 'single', options: ['x', 'y', 'z'], answers: [1] }
const multi = { id: 'b', topic: 't1', type: 'multi', options: ['x', 'y', 'z'], answers: [0, 2], officialAnswers: [0, 1] }
const order = { id: 'c', topic: 't2', type: 'order', options: ['x', 'y', 'z'], answers: [2, 0, 1] }
const match = { id: 'd', topic: 't2', type: 'match', left: ['1', '2'], right: ['p', 'q', 'r'], answers: [2, 0] }
const num = { id: 'e', topic: 't3', type: 'numeric', accept: ['12'] }
const text = { id: 'f', topic: 't3', type: 'text', accept: ['no shutdown'] }
const all = [single, multi, order, match, num, text]
const right = [[1], [2, 0], [2, 0, 1], [2, 0], ' 12,0 ', 'No   Shutdown']

test('every type: right answer passes, wrong and empty fail', () => {
  all.forEach((q, i) => assert.equal(isCorrect(q, right[i]), true, q.type))
  const wrong = [[0], [0], [0, 1, 2], [0, 2], '13', 'shutdown']
  all.forEach((q, i) => assert.equal(isCorrect(q, wrong[i]), false, q.type))
  for (const e of [undefined, null, [], '']) all.forEach((q) => assert.equal(isCorrect(q, e), false))
  assert.equal(isAnswered(match, [1, null]), false)
})
test('the official key is accepted too', () => assert.equal(isCorrect(multi, [1, 0]), true))
test('a superset of a multi answer is wrong', () => assert.equal(isCorrect(multi, [0, 1, 2]), false))
test('numbers are compared as numbers, addresses as text', () => {
  assert.equal(isCorrect({ type: 'text', accept: ['10.0.0.1'] }, '10.0.0.10'), false)
  assert.equal(isCorrect({ type: 'numeric', accept: ['0'] }, 'abc'), false)
})
test('shuffle is a permutation; fixedOrder and order questions are not shuffled', () => {
  for (let i = 0; i < 50; i++) assert.deepEqual(shuffle([1, 2, 3, 4]).sort(), [1, 2, 3, 4])
  assert.deepEqual(displayOrder({ ...single, fixedOrder: true }), [0, 1, 2])
  assert.deepEqual(displayOrder(order), [0, 1, 2])
  assert.deepEqual([...displayOrder(match)].sort(), [0, 1, 2])
})
test('score', () => {
  const s = score(all, { 0: [1], 1: [0] }, 2)
  assert.deepEqual(s, { right: 1, answered: 2, total: 6, points: 2, max: 12 })
})
test('sample is balanced, unique and never longer than the pool', () => {
  const pool = [...Array(50)].map((_, i) => ({ id: 'x' + i, topic: 'big' })).concat([...Array(3)].map((_, i) => ({ id: 'y' + i, topic: 'small' })))
  const s = sample(pool, 6)
  assert.equal(s.length, 6)
  assert.equal(s.filter((q) => q.topic === 'small').length, 3)
  assert.equal(new Set(sample(pool, 999).map((q) => q.id)).size, 53)
  assert.deepEqual(sample([], 5), [])
})
test('spaced repetition', () => {
  const t0 = 1_000_000_000_000, day = 86_400_000
  let m = recordAnswer({}, 'a', false, t0)
  assert.ok(isMissed(m.a) && isDue(m.a, t0))
  m = recordAnswer(m, 'a', true, t0)
  assert.ok(!isMissed(m.a) && !isDue(m.a, t0) && isDue(m.a, t0 + day))
  const again = recordAnswer(m, 'a', true, t0 + 1000)
  assert.equal(again.a.box, m.a.box, 'early repeats do not inflate the box')
  assert.equal(again.a.due, m.a.due)
  m = recordAnswer(m, 'a', true, t0 + day)
  assert.equal(m.a.box, 2)
  assert.equal(recordAnswer(m, 'a', false, t0 + day).a.box, 0)
  assert.equal(topicStats(all, m).t1.seen, 1)
})
test('streak survives a day that is not finished yet', () => {
  const now = new Date(2026, 2, 30, 9).getTime() // around the DST change
  let d = {}
  for (let i = 1; i <= 5; i++) d = addActivity(d, 1, new Date(2026, 2, 30 - i, 23, 30).getTime())
  assert.equal(streak(d, now), 5)
  assert.equal(streak(addActivity(d, 1, now), now), 6)
  assert.equal(streak({}, now), 0)
})
test('session survives serialisation and removed questions', () => {
  const s = createSession({ kind: 'exam', title: 'T', questions: all, durationMin: 60, now: 1000 })
  s.responses = Object.fromEntries(right.map((r, i) => [i, r]))
  const stored = JSON.parse(JSON.stringify(s))
  const byId = new Map(all.map((q) => [q.id, q]))
  assert.equal(finishSession(stored, resolveSession(stored, byId).questions, 5000).right, 6)
  byId.delete('b')
  const r = resolveSession(stored, byId)
  assert.equal(r.questions.length, 5)
  assert.equal(sessionAnswers(r.session, r.questions).filter(([, ok]) => ok).length, 5)
  assert.equal(resolveSession(stored, new Map()), null)
  assert.equal(finishSession(stored, all, 10 ** 9).seconds, 3600, 'time is capped at the limit')
})
test('IOS abbreviations are accepted only for cli questions and only where IOS would', () => {
  const q = (accept) => ({ type: 'text', cli: true, accept: [accept] })
  const yes = [['switchport voice vlan 150', 'sw voice vl 150'], ['no shutdown', 'no shut'], ['ip nat inside source list 1 interface serial0/1/0 overload', 'ip nat ins so list 1 int s0/1/0 over'], ['zone-member security INSIDE', 'zone-mem sec inside']]
  const no = [['switchport voice vlan 150', 'sw voice vlan 15'], ['no shutdown', 'shut'], ['no shutdown', 'no s'], ['zone-member security INSIDE', 'zone sec in'], ['ipv6 address fe80::1 link-local', 'ipv6 add fe80:: link'], ['ipv6 unicast-routing', 'ip unicast']]
  for (const [a, t] of yes) assert.equal(isCorrect(q(a), t), true, t)
  for (const [a, t] of no) assert.equal(isCorrect(q(a), t), false, t)
  assert.equal(isCorrect({ type: 'text', accept: ['no shutdown'] }, 'no shu'), false)
})
