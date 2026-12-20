// Shared helpers of the command files, plus parameter types that only configuration commands use.
import { cmd, TYPES } from './grammar.js'
import { parseIp, ipStr, maskLen, inNet, invert, lenMask } from './ip.js'
import { makeIf } from './device.js'

const token = (parse, text = String) => (toks, i) => {
  const v = parse(toks[i].t)
  return v === null ? null : { n: 1, v, c: text(v) }
}
TYPES.area = { p: token((s) => (/^\d{1,10}$/.test(s) ? +s : parseIp(s))), h: ['<0-4294967295>/A.B.C.D', 'OSPF area ID'] }
TYPES.mlen = { p: token((s) => { const len = /^\/\d{1,2}$/.test(s) ? +s.slice(1) : parseIp(s) === null ? null : maskLen(parseIp(s)); return len !== null && len <= 32 ? len : null }, (l) => (l < 0 ? 'bad' : ipStr(lenMask(l)))), h: ['/nn or A.B.C.D', 'Network mask or prefix length'] }
TYPES.ips = {
  p: (toks, i) => {
    const v = toks.slice(i).map((t) => parseIp(t.t))
    return v.includes(null) ? null : { n: v.length, v, c: v.map(ipStr).join(' ') }
  },
  h: ['A.B.C.D', 'One or more IP addresses'],
}

/* ── commands that are kept in the configuration but have no simulated effect ── */
const boxes = (c) => (c.ctx.ifs ? c.ctx.ifs.map((i) => i.extra) : [(c.ctx.proc ?? c.ctx.pool)?.extra ?? c.ctx.block?.body ?? c.dev.extra])
export function put(box, text, keyWords, no, nest = null) {
  const prefix = nest ? ' ' : ''
  const key = text.split(' ').slice(0, keyWords || 99).join(' ')
  let from = 0
  let to = box.length
  if (nest) {
    from = box.indexOf(nest) + 1
    to = from
    while (box[to]?.startsWith(' ')) to++
  }
  const part = box.slice(from, to)
  const hit = (l, t) => l === prefix + t || l.startsWith(prefix + t + ' ')
  const kept = part.filter((l) => !(no ? hit(l, text) : keyWords ? hit(l, key) : l === prefix + text))
  box.splice(from, to - from, ...kept, ...(no ? [] : [prefix + text]))
  return kept.length !== part.length
}
// opts.key: number of leading words that identify the setting (a new value replaces the old one);
// opts.neg: on by default, so the "no" form is what gets stored.
export function store(modes, pattern, { key = 0, neg = false, ...opts } = {}) {
  cmd(modes, pattern, (c, a) => {
    const all = c.s.mode === 'line' ? c.ctx.lines.map((l) => l.extra) : boxes(c)
    for (const box of all) {
      if (neg) {
        put(box, a.$, 0, true)
        put(box, 'no ' + a.$, 0, !c.no)
      } else put(box, a.$, key, c.no, c.ctx.nest)
    }
  }, opts)
}
export function block(c, h, mode, prompt, late = false) {
  if (c.no) return void c.dev.blocks.delete(h)
  if (!c.dev.blocks.has(h)) c.dev.blocks.set(h, { h, body: [], late })
  c.go(mode, { block: c.dev.blocks.get(h), prompt })
}

/* ── shared state changes ── */
export const makeProc = (type, id) => ({ type, id, rid: null, nets: [], passive: new Set(), active: new Set(), passiveDefault: false, redist: [], defOrig: null, areas: new Map(), refBw: 100, defMetric: null, autoSummary: null, variance: null, version: null, k: null, distance: null, shutdown: false, extra: [] })
export function router(c, type, id) {
  const key = `${type} ${id}`
  if (!c.dev.routers.has(key)) c.dev.routers.set(key, makeProc(type, id))
  return c.dev.routers.get(key)
}
export function getIf(dev, name) {
  if (!dev.ifs.has(name)) {
    const i = makeIf(dev, name)
    if (i.kind === 'po') i.inherit = true
    dev.ifs.set(name, i)
  }
  return dev.ifs.get(name)
}
export const bumpVtp = (dev) => { if (dev.vtp.mode === 'server') dev.vtp.rev++ }
export function addVlan(dev, v) {
  if (dev.vlans.has(v)) return
  dev.vlans.set(v, { name: 'VLAN' + String(v).padStart(4, '0') })
  bumpVtp(dev)
}
export function overlaps(dev, ifc, ip, len) {
  return [...dev.ifs.values()].find((i) => i !== ifc && [i.ip, ...i.secondary].some((a) => a && (inNet(a.ip, ip, Math.min(len, a.len))))) ?? null
}
// People often type a subnet mask where a wildcard is expected: IOS inverts it, and so do we.
export const wildOf = (w) => (w !== 0 && w !== 0xffffffff && maskLen(w) > 0 ? invert(w) : w)
export const maskNet = (ip, wild) => (ip & ~wild) >>> 0
