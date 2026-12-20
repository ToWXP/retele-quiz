// Proves that a lab can be solved and that no task is graded for free. -> error strings (empty = valid)
import { createNetwork } from './index.js'
import { checkProblem } from './checks.js'

export function validateLab(lab) {
  const errors = []
  const say = (text) => errors.push(`${lab.id}: ${text}`)
  let net
  try {
    net = createNetwork(lab.topology)
  } catch (e) {
    return [`${lab.id}: topologie invalidă: ${e.message}`]
  }
  for (const e of net.errors) say(`startup: ${e}`)
  const ids = lab.topology.devices.map((d) => d.id)
  if (new Set(ids).size !== ids.length) say('id de dispozitiv duplicat')
  if (new Set(lab.tasks.map((t) => t.id)).size !== lab.tasks.length) say('id de cerință duplicat')
  const points = lab.tasks.reduce((s, t) => s + t.points, 0)
  if (points !== 100) say(`punctajele însumează ${points}, nu 100`)

  const failed = (task) => net.gradeTask(task).results.map((r, i) => (r.ok ? null : `#${i + 1} (${task.checks[i].type}) ${r.detail}`)).filter(Boolean)
  // On an untouched lab nothing may be worth points (e.g. "configuration saved" is true right after boot).
  for (const t of lab.tasks) if (t.checks?.length && !t.checks.some((c) => checkProblem(net, c)) && net.gradeTask(t).ok) say(`${t.id}: este punctată fără ca elevul să facă ceva`)
  for (const t of lab.tasks) {
    if (!t.checks?.length) {
      say(`${t.id}: nu are verificări`)
      continue
    }
    const broken = t.checks.map((c, i) => [i, checkProblem(net, c)]).filter(([, p]) => p)
    for (const [i, p] of broken) say(`${t.id}: verificarea #${i + 1}: ${p}`)
    if (broken.length) continue
    if (net.gradeTask(t).ok) say(`${t.id}: este deja rezolvată înainte de soluție`)
    for (const e of net.applySolution(t.solution ?? {})) say(`${t.id}: soluție: ${e}`)
    for (const f of failed(t)) say(`${t.id}: pică după soluție: ${f}`)
  }
  for (const t of lab.tasks) if (t.checks?.length) for (const f of failed(t)) say(`${t.id}: pică la final: ${f}`)
  if (net.lastError) say(`eroare internă a simulatorului: ${net.lastError.stack}`)
  return [...new Set(errors)]
}
