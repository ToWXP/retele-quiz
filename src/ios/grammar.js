// Command grammar. A command is declared once with a small pattern language:
//   word            keyword (any unique prefix is accepted)
//   <name:type>     parameter, see TYPES; <n:1-4094> is an integer range
//   (a|b c)  x=(a|b)  alternatives, optionally captured as args.x
//   [ ... ]  [ ... ]*  optional / repeated
//   ~               the "no" form may stop here or anywhere after
// Patterns compile to one automaton per mode, which also drives "?" help and Tab completion.
import { parseIp, ipStr, parseIp6, ip6Str, parsePrefix, parseMac, parseVlans, vlanStr, is6 } from './ip.js'
import { HELP } from './help.js'

/* ── interface names ── */
const IF_TYPES = ['FastEthernet', 'GigabitEthernet', 'TenGigabitEthernet', 'Ethernet', 'Serial', 'Loopback', 'Port-channel', 'Vlan', 'Tunnel', 'Null', 'Wireless']
const VIRTUAL = /^(Loopback|Port-channel|Vlan|Tunnel|Null)/
const SHORT = { FastEthernet: 'Fa', GigabitEthernet: 'Gi', TenGigabitEthernet: 'Te', Ethernet: 'Et', Serial: 'Se', Loopback: 'Lo', 'Port-channel': 'Po', Vlan: 'Vl', Tunnel: 'Tu', Null: 'Nu', Wireless: 'Wi' }
export const splitIf = (name) => /^([A-Za-z-]+?)(\d.*)$/.exec(name)?.slice(1) ?? [name, '']
export const shortIf = (name) => {
  const [t, n] = splitIf(name)
  return (SHORT[t] ?? t) + n
}
export function ifType(s) {
  const l = s.toLowerCase()
  if (!l) return null
  const hits = IF_TYPES.filter((t) => t.toLowerCase().startsWith(l))
  return hits.length === 1 || (hits.length && l.length >= 1 && hits[0] === 'TenGigabitEthernet' && l !== 't') ? hits[0] : null
}
export function parseIfName(s) {
  const m = /^([a-z-]+)\s*(\d+(?:\/\d+){0,2}(?:\.\d+)?)$/i.exec(s.trim())
  const t = m && ifType(m[1])
  return t ? t + m[2] : null
}
const exists = (dev, name) => {
  if (!dev || VIRTUAL.test(name) || dev.ifs.has(name)) return true
  const dot = name.indexOf('.')
  return dot > 0 && dev.kind === 'router' && dev.ifs.has(name.slice(0, dot))
}

/* ── parameter types: (tokens, i, dev) -> { n: tokens used, v: value, c: canonical text } | null ── */
const one = (parse, text = String) => (toks, i) => {
  const v = parse(toks[i].t)
  return v === null || v === undefined ? null : { n: 1, v, c: text(v) }
}
const PORTS = { ftp: 21, 'ftp-data': 20, telnet: 23, smtp: 25, www: 80, domain: 53, pop3: 110, tftp: 69, bootps: 67, bootpc: 68, snmp: 161, snmptrap: 162, ntp: 123, syslog: 514, bgp: 179, rip: 520, isakmp: 500, 'non500-isakmp': 4500, tacacs: 49, nntp: 119, irc: 194, whois: 43, finger: 79, time: 37, login: 513, exec: 512, cmd: 514, 'pim-auto-rp': 496, ident: 113, kshell: 544, klogin: 543, lpd: 515, echo: 7, discard: 9, daytime: 13, chargen: 19, gopher: 70, hostname: 101, sunrpc: 111, talk: 517, uucp: 540 }
const PORT_NAMES = new Map(Object.entries(PORTS).filter(([k]) => !['cmd', 'exec', 'login'].includes(k)).map(([k, v]) => [v, k]))
export const portName = (p) => PORT_NAMES.get(p) ?? String(p)
const port = (s) => {
  if (/^\d+$/.test(s)) return +s <= 65535 ? +s : null
  const l = s.toLowerCase()
  if (l === 'http') return null
  const hits = Object.keys(PORTS).filter((k) => k.startsWith(l))
  return PORTS[l] ?? (hits.length === 1 ? PORTS[hits[0]] : null)
}
const rest = (toks, i) => ({ n: toks.length - i, v: toks.raw.slice(toks[i].i).replace(/\s+$/, ''), c: toks.raw.slice(toks[i].i).replace(/\s+$/, '') })

function ifParam(toks, i, dev) {
  let n = 1
  let name = parseIfName(toks[i].t)
  if (!name && ifType(toks[i].t) && toks[i + 1]) {
    name = parseIfName(toks[i].t + toks[i + 1].t)
    n = 2
  }
  if (!name || !exists(dev, name)) return null
  if (/^Vlan/.test(name) && (+name.slice(4) < 1 || +name.slice(4) > 4094)) return null
  return { n, v: name, c: name }
}
// "fa0/1 - 3, gi0/1-2, g0/0.10": everything up to the end of the line.
function ifRange(toks, i, dev) {
  const names = []
  let last = ''
  for (const part of toks.raw.slice(toks[i].i).trim().split(',')) {
    const m = /^([a-z-]+?)?\s*((?:\d+\/){0,2})(\d+)(?:\.(\d+))?(?:\s*-\s*(?:[a-z-]+\s*)?(?:\d+\/){0,2}(\d+)(?:\.(\d+))?)?$/i.exec(part.trim())
    if (!m) return null
    const type = m[1] ? ifType(m[1]) : last
    if (!type) return null
    last = type
    const sub = m[4] !== undefined
    const from = sub ? +m[4] : +m[3]
    const to = m[5] === undefined ? from : sub ? +(m[6] ?? m[5]) : +m[5]
    if (to < from || to - from > 200) return null
    for (let k = from; k <= to; k++) {
      const name = type + m[2] + (sub ? `${m[3]}.${k}` : k)
      if (!exists(dev, name)) return null
      if (!names.includes(name)) names.push(name)
    }
  }
  return { n: toks.length - i, v: names, c: names.join(', ') }
}

export const TYPES = {
  ip: { p: one(parseIp, ipStr), h: ['A.B.C.D', 'IP address'] },
  mask: { p: one(parseIp, ipStr), h: ['A.B.C.D', 'IP subnet mask'] },
  wild: { p: one(parseIp, ipStr), h: ['A.B.C.D', 'Wildcard bits'] },
  ip6: { p: one(parseIp6, ip6Str), h: ['X:X:X:X::X', 'IPv6 address'] },
  ip6p: { p: one((s) => { const p = parsePrefix(s); return p && is6(p.ip) ? p : null }, (p) => `${ip6Str(p.ip)}/${p.len}`), h: ['X:X:X:X::X/<0-128>', 'IPv6 prefix'] },
  word: { p: one((s) => s), h: ['WORD', 'Name or text string'] },
  acl: { p: one((s) => (/^\d+$/.test(s) && !((+s >= 1 && +s <= 199) || (+s >= 1300 && +s <= 2699)) ? null : s)), h: ['<1-199>/WORD', 'Access-list number or name'] },
  host: { p: one((s) => (/^[\w.:%-]+$/.test(s) ? s : null)), h: ['WORD', 'Address or hostname of a remote system'] },
  line: { p: rest, h: ['LINE', 'Text up to the end of the line'] },
  if: { p: ifParam, h: ['Interface', 'FastEthernet, GigabitEthernet, Serial, Vlan, Loopback, Port-channel, Tunnel'] },
  ifr: { p: ifRange, h: ['Interface range', 'For example: fa0/1 - 4, gi0/1'] },
  mac: { p: one(parseMac), h: ['H.H.H', '48 bit hardware address'] },
  vlans: { p: one(parseVlans, vlanStr), h: ['<1-4094>', 'VLAN IDs, for example 10,20,30-40'] },
  port: { p: one(port, portName), h: ['<0-65535>', 'Port number or name (www, ftp, telnet, domain...)'] },
  hex: { p: one((s) => (/^0x[0-9a-f]{1,4}$/i.test(s) ? '0x' + s.slice(2).toUpperCase() : null)), h: ['0x0-0xFFFF', 'Configuration register value'] },
  time: { p: one((s) => (/^\d{1,2}:\d{2}:\d{2}$/.test(s) ? s : null)), h: ['hh:mm:ss', 'Current time'] },
}
function typeOf(name) {
  if (TYPES[name]) return TYPES[name]
  const m = /^(\d+)-(\d+)$/.exec(name)
  if (!m) throw new Error('unknown parameter type ' + name)
  const [lo, hi] = [+m[1], +m[2]]
  return (TYPES[name] = { p: one((s) => (/^\d{1,10}$/.test(s) && +s >= lo && +s <= hi ? +s : null)), h: [`<${lo}-${hi}>`, 'Number'] })
}

/* ── pattern compiler (Thompson construction) ── */
const node = () => ({ eps: [], edges: [], accept: null, noOk: null })

function compile(start, cmd) {
  const s = cmd.pattern
  let i = 0
  let soft = false
  const made = []
  const mk = () => {
    const n = node()
    if (soft) n.noOk = cmd
    made.push(n)
    return n
  }
  const seq = (from, stop) => {
    let at = from
    for (;;) {
      while (s[i] === ' ') i++
      if (i >= s.length || stop.includes(s[i])) return at
      at = item(at)
    }
  }
  const alts = (from, name, close) => {
    const out = mk()
    do {
      i++
      const a = mk()
      a.begin = name
      from.eps.push(a)
      const end = seq(a, '|' + close)
      const b = mk()
      b.end = name
      end.eps.push(b)
      b.eps.push(out)
    } while (s[i] === '|')
    if (s[i] !== close) throw new Error('bad pattern ' + s)
    i++
    return out
  }
  function item(from) {
    if (s[i] === '~') {
      i++
      soft = true
      from.noOk = cmd
      return from
    }
    if (s[i] === '(') return alts(from, null, ')')
    if (s[i] === '[') {
      const inner = mk()
      from.eps.push(inner)
      const out = alts(inner, null, ']')
      from.eps.push(out)
      if (s[i] === '*') {
        i++
        out.eps.push(inner)
      }
      return out
    }
    if (s[i] === '<') {
      const end = s.indexOf('>', i)
      const [name, type] = s.slice(i + 1, end).split(':')
      i = end + 1
      const to = mk()
      from.edges.push({ type, param: typeOf(type), name, to })
      return to
    }
    const m = /^[^\s|()[\]<>~=]+/.exec(s.slice(i))
    if (!m) throw new Error('bad pattern ' + s)
    i += m[0].length
    if (s[i] === '=') {
      i++
      return alts(from, m[0], ')')
    }
    const to = mk()
    from.edges.push({ kw: m[0], low: m[0].toLowerCase(), to })
    return to
  }
  const end = seq(start, '')
  end.accept = cmd
  if (soft) end.noOk = cmd
}

const REG = []
// modes: 'if line'; opts: { on: 'rsm' (router, switch, multilayer switch), no: false | 'only' }
export function cmd(modes, pattern, run, opts = {}) {
  REG.push({ modes: modes.split(' '), pattern, run, ...opts })
}
const grammars = new Map()
const KIND = { router: 'r', switch: 's', l3switch: 'm' }
export function grammar(mode, kind) {
  const key = mode + '/' + kind
  if (!grammars.has(key)) {
    const start = node()
    for (const c of REG) {
      if (!c.modes.includes(mode) || (c.on && !c.on.includes(KIND[kind]))) continue
      const first = node()
      start.eps.push(first)
      compile(first, c)
    }
    grammars.set(key, start)
  }
  return grammars.get(key)
}

/* ── matching ── */
export function tokenize(line) {
  const toks = [...line.matchAll(/\S+/g)].map((m) => ({ t: m[0], i: m.index }))
  toks.raw = line
  return toks
}

function closure(threads) {
  const out = []
  const seen = new Set()
  const visit = (n, caps) => {
    if (seen.has(n)) return
    seen.add(n)
    if (n.begin) caps = { up: caps, begin: n.begin }
    if (n.end) caps = { up: caps, end: n.end }
    out.push({ n, caps })
    for (const e of n.eps) visit(e, caps)
  }
  for (const t of threads) visit(t.n, t.caps)
  return out
}

const kwEdges = (threads) => threads.flatMap((th) => th.n.edges.filter((e) => e.kw).map((e) => ({ e, th })))
function matchKw(threads, t) {
  const l = t.toLowerCase()
  const all = kwEdges(threads).filter(({ e }) => (/^\d/.test(e.low) ? e.low === l : e.low.startsWith(l)))
  const exact = all.filter(({ e }) => e.low === l)
  return exact.length ? exact : all
}

function args(caps, pattern) {
  const list = []
  for (let c = caps; c; c = c.up) list.unshift(c)
  const a = {}
  const text = []
  const open = []
  for (const c of list) {
    if (c.begin) open.push([c.begin, text.length])
    else if (c.end) {
      const [name, from] = open.pop()
      a[name] = text.slice(from).join(' ')
    } else {
      text.push(c.c)
      // A keyword that shares its name with a parameter of the command is not a flag.
      if (!c.kw) a[c.name] = c.v
      else if (!pattern.includes(`<${c.kw}:`) && !pattern.includes(`${c.kw}=(`)) a[c.kw] ??= true
    }
  }
  a.$ = text.join(' ')
  return a
}

// -> { cmd, args } | { error: 'invalid' | 'incomplete' | 'ambiguous' | 'empty', pos, depth }
export function match(start, toks, no, dev) {
  if (!toks.length) return { error: no ? 'incomplete' : 'empty', depth: 0 }
  const front = Array.from({ length: toks.length + 1 }, () => [])
  front[0].push({ n: start, caps: null })
  let fail = { depth: -1 }
  for (let i = 0; i < toks.length; i++) {
    if (!front[i].length) continue
    const threads = closure(front[i])
    const t = toks[i].t
    const hits = matchKw(threads, t)
    if (new Set(hits.map(({ e }) => e.low)).size > 1) return { error: 'ambiguous', pos: toks[i].i, depth: i }
    let moved = false
    if (hits.length) {
      for (const { e, th } of hits) front[i + 1].push({ n: e.to, caps: { up: th.caps, kw: e.kw, c: e.kw } })
      moved = true
    } else {
      for (const th of threads) {
        for (const e of th.n.edges) {
          const r = e.kw ? null : e.param.p(toks, i, dev)
          if (!r) continue
          front[i + r.n].push({ n: e.to, caps: { up: th.caps, name: e.name, v: r.v, c: r.c } })
          moved = true
        }
      }
    }
    if (!moved && i > fail.depth) {
      // The caret goes under the first character that cannot belong to any expected keyword.
      let off = 0
      const low = t.toLowerCase()
      for (const { e } of kwEdges(threads)) {
        let k = 0
        while (k < low.length && low[k] === e.low[k]) k++
        off = Math.max(off, k)
      }
      if (threads.some((th) => th.n.edges.some((e) => !e.kw))) off = 0
      fail = { depth: i, pos: toks[i].i + Math.min(off, t.length - 1) }
    }
  }
  const last = closure(front[toks.length])
  const done = last.filter(({ n }) => {
    const c = no ? n.noOk ?? n.accept : n.accept
    return c && !(no && c.no === false) && !(!no && c.no === 'only')
  })
  if (done.length) {
    const { n, caps } = done[0]
    const found = no ? n.noOk ?? n.accept : n.accept
    return { cmd: found, args: args(caps, found.pattern) }
  }
  if (last.some(({ n }) => n.edges.length)) return { error: 'incomplete', depth: toks.length }
  return { error: 'invalid', pos: fail.pos ?? toks[0].i, depth: Math.max(fail.depth, 0) }
}

function walkTo(start, toks, dev) {
  const front = Array.from({ length: toks.length + 1 }, () => [])
  front[0].push({ n: start, caps: null })
  for (let i = 0; i < toks.length; i++) {
    const threads = closure(front[i])
    const hits = matchKw(threads, toks[i].t)
    if (hits.length) for (const { e } of hits) front[i + 1].push({ n: e.to, caps: null })
    else {
      for (const th of threads) {
        for (const e of th.n.edges) {
          const r = e.kw ? null : e.param.p(toks, i, dev)
          if (r) front[i + r.n].push({ n: e.to, caps: null })
        }
      }
    }
  }
  return closure(front[toks.length])
}

// Options that may follow `partial`: [[word, description], ...]
export function options(start, partial, dev) {
  const toks = tokenize(partial)
  const open = toks.length && !/\s$/.test(partial) ? toks.pop().t.toLowerCase() : ''
  const out = new Map()
  let cr = false
  for (const { n } of walkTo(start, toks, dev)) {
    if (n.accept && toks.length) cr = true
    for (const e of n.edges) {
      if (e.kw) {
        if (e.low.startsWith(open)) out.set(e.kw, HELP[e.low] ?? '')
      } else if (!open) out.set(e.param.h[0], e.param.h[1])
    }
  }
  const list = [...out].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  if (cr && !open) list.push(['<cr>', ''])
  return { open, list }
}

export function completeWord(start, partial, dev) {
  const m = /\S+$/.exec(partial)
  if (!m) return partial
  const words = options(start, partial, dev).list.map(([w]) => w).filter((w) => w.toLowerCase().startsWith(m[0].toLowerCase()))
  return words.length === 1 ? partial.slice(0, m.index) + words[0] + ' ' : partial
}
