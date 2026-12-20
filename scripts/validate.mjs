// Validates all content in src/data (or only the files given as arguments). Exit code 1 on any error.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve, basename, dirname, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const data = join(root, 'src/data')
const topics = new Map(JSON.parse(readFileSync(join(data, 'topics.json'), 'utf8')).map((t) => [t.id, t]))
const errors = []
const warnings = []
const seen = new Map()
const stats = {}

const isStr = (s) => typeof s === 'string' && s.trim().length > 0
const err = (w, m) => errors.push(`${w}: ${m}`)
const warn = (w, m) => warnings.push(`${w}: ${m}`)

function text(where, s) {
  if (typeof s !== 'string') return
  if (/[şţŞŢ]/.test(s)) err(where, 'cedilla ş/ţ used, must be comma-below ș/ț')
  if (/\uFFFD|Ã.|Ä.|È™|È›/.test(s)) err(where, 'broken encoding (mojibake)')
}
function indexes(w, a, n, name) {
  if (!Array.isArray(a) || !a.length) return err(w, `${name} must be a non-empty array`)
  if (a.some((i) => !Number.isInteger(i) || i < 0 || i >= n)) err(w, `${name} index out of range: ${JSON.stringify(a)} of ${n}`)
}
function question(q, file) {
  const w = `${file} ${q?.id ?? '(no id)'}`
  if (!isStr(q.id)) err(w, 'missing id')
  if (seen.has(q.id)) err(w, `duplicate id, also in ${seen.get(q.id)}`)
  seen.set(q.id, file)
  if (!topics.has(q.topic)) err(w, `unknown topic "${q.topic}"`)
  if (![1, 2, 3].includes(q.difficulty)) err(w, 'difficulty must be 1, 2 or 3')
  if (!isStr(q.question)) err(w, 'missing question')
  if (!isStr(q.explanation)) err(w, 'missing explanation')
  for (const s of [q.question, q.code, q.explanation, q.keyNote, ...(q.options ?? []), ...(q.left ?? []), ...(q.right ?? [])]) text(w, s)
  if (/\b(varianta|răspunsul|opțiunea)\s+[a-f]\b(?!\w)/i.test(q.explanation ?? '') && !/varianta a /i.test(q.explanation)) warn(w, 'explanation seems to refer to an option letter')
  if (q.image) {
    if (!existsSync(join(root, 'public', q.image))) err(w, `image not found: public/${q.image}`)
    if (!isStr(q.imageAlt)) err(w, 'image without imageAlt')
  }
  const hasOfficial = q.officialAnswers !== undefined || q.officialAccept !== undefined
  if (hasOfficial !== isStr(q.keyNote)) err(w, 'officialAnswers/officialAccept and keyNote go together')
  const n = q.options?.length ?? 0
  if (['single', 'multi', 'order'].includes(q.type)) {
    if (n < 2) err(w, 'needs at least 2 options')
    if (q.options?.some((o) => !isStr(o))) err(w, 'empty option')
    if (new Set(q.options).size !== n) err(w, 'duplicate options')
    indexes(w, q.answers, n, 'answers')
    if (q.officialAnswers) indexes(w, q.officialAnswers, n, 'officialAnswers')
    if (new Set(q.answers).size !== q.answers?.length) err(w, 'repeated answers')
    if (q.type === 'single' && q.answers?.length !== 1) err(w, 'single must have exactly 1 answer')
    if (q.type === 'order' && q.answers?.length !== n) err(w, 'order must list every option')
    if (q.type === 'order' && q.answers?.every((a, i) => a === i)) err(w, 'order options are stored already in the correct order')
    if (!q.fixedOrder && q.options?.some((o) => /de mai sus|toate variantele|niciuna din|^(adevărat|fals)$/i.test(o))) err(w, 'position-dependent option or True/False needs fixedOrder: true')
  } else if (q.type === 'match') {
    if (!(q.left?.length >= 2) || !(q.right?.length >= 2)) err(w, 'match needs left and right')
    else {
      indexes(w, q.answers, q.right.length, 'answers')
      if (q.answers?.length !== q.left.length) err(w, 'match needs one answer per left item')
    }
  } else if (['numeric', 'text'].includes(q.type)) {
    if (q.cli && q.type !== 'text') err(w, 'cli is only for text questions')
    if (!q.accept?.length || q.accept.some((a) => !isStr(a))) err(w, 'needs accept: [strings]')
  } else err(w, `unknown type "${q.type}"`)
  stats[q.type] = (stats[q.type] ?? 0) + 1
}
function paper(p, f) {
  if (p.id !== basename(f, '.json')) err(f, 'id must equal file name')
  if (!['locala', 'judeteana', 'nationala'].includes(p.stage)) err(f, 'bad stage')
  for (const k of ['title', 'grade']) if (!isStr(p[k])) err(f, `missing ${k}`)
  for (const k of ['year', 'durationMin', 'pointsPerQuestion']) if (!(p[k] > 0)) err(f, `missing ${k}`)
  p.questions.forEach((q, i) => {
    if (q.id !== `${p.id}-${String(i + 1).padStart(2, '0')}`) err(f, `question ${i + 1} has id ${q.id}`)
    question(q, f)
  })
}
function bank(b, f) {
  b.questions.forEach((q) => {
    question(q, f)
    if (topics.get(q.topic)?.module !== b.module) err(`${f} ${q.id}`, 'topic belongs to another module')
    if (!q.id?.startsWith(q.topic + '-')) err(`${f} ${q.id}`, 'id must start with the topic id')
  })
}
function lessons(l, f) {
  for (const x of l.lessons) {
    const w = `${f} ${x.topic}`
    if (topics.get(x.topic)?.module !== l.module) err(w, 'unknown topic or wrong module')
    if (!isStr(x.summary)) err(w, 'missing summary')
    if (!x.sections?.length || x.sections.some((s) => !isStr(s.heading) || !isStr(s.body))) err(w, 'bad sections')
    if (!Array.isArray(x.commands) || x.commands.some((c) => !isStr(c.cmd) || !isStr(c.desc))) err(w, 'bad commands')
    if (!Array.isArray(x.traps)) err(w, 'missing traps')
    text(w, JSON.stringify(x))
  }
  const have = new Set(l.lessons.map((x) => x.topic))
  for (const t of topics.values()) if (t.module === l.module && !have.has(t.id)) warn(f, `no lesson for ${t.id}`)
}

const all = ['papers', 'bank', 'lessons', 'labs'].flatMap((d) => existsSync(join(data, d)) ? readdirSync(join(data, d)).filter((f) => f.endsWith('.json')).map((f) => join(data, d, f)) : [])
const files = process.argv.length > 2 ? process.argv.slice(2).map((f) => resolve(f)) : all
let validateLab = null
for (const f of files) {
  const rel = relative(root, f).replaceAll('\\', '/')
  try {
    const j = JSON.parse(readFileSync(f, 'utf8'))
    const kind = basename(dirname(f))
    if (kind === 'papers') paper(j, rel)
    else if (kind === 'bank') bank(j, rel)
    else if (kind === 'lessons') lessons(j, rel)
    else if (kind === 'labs') {
      // Runs the reference solution through the IOS simulator: every check must fail before and pass after.
      validateLab ??= (await import(pathToFileURL(join(root, 'src/ios/validateLab.js')).href)).validateLab
      text(rel, JSON.stringify(j))
      if (j.id !== basename(f, '.json')) err(rel, 'id must equal file name')
      for (const t of j.topics ?? []) if (!topics.has(t)) err(rel, `unknown topic ${t}`)
      for (const e of validateLab(j)) err(rel, e)
    }
  } catch (e) { err(rel, e.message) }
}
for (const w of warnings) console.log('warn  ' + w)
for (const e of errors) console.error('ERROR ' + e)
console.log(`${files.length} files, ${seen.size} questions ${JSON.stringify(stats)}, ${errors.length} errors, ${warnings.length} warnings`)
process.exit(errors.length ? 1 : 0)
