// Layer 2 as a pure function of the configuration: link state, PPP, EtherChannel, DTP, STP, broadcast domains.
import { isSwitch, bwOf } from './device.js'

export const vlanActive = (dev, v) => dev.vlans.has(v) && !dev.vlans.get(v).shutdown

export function bpduguardOn(ifc) {
  if (ifc.stp.bpduguard !== null) return ifc.stp.bpduguard
  return ifc.dev.stp.bpduguard && portfastOn(ifc)
}
export function portfastOn(ifc) {
  if (ifc.stp.portfast !== null) return ifc.stp.portfast !== false
  return ifc.dev.stp.portfast && ifc.sw.mode !== 'trunk'
}
const isPort = (i) => isSwitch(i.dev) && i.l2

// Why a physical link is down, or null when it is up.
export function linkFault(ifc) {
  const p = ifc.link
  if (!p) return 'notconnect'
  if (ifc.shutdown) return 'admin'
  if (ifc.err) return ifc.err
  if (p.shutdown || p.err) return 'notconnect'
  if (ifc.speed && p.speed && ifc.speed !== p.speed) return 'speed'
  for (const x of [ifc, p]) {
    if (isPort(x) && isPort(x.link) && bpduguardOn(x) && x.link.stp.bpdufilter !== true) return x === ifc ? 'bpduguard' : 'notconnect'
  }
  return null
}

const pppAuthOk = (a, b) => (a.ppp.auth ?? []).every((method) => {
  // `a` authenticates `b`.
  const name = method === 'chap' ? b.ppp.chapHost ?? b.dev.hostname : b.ppp.papUser
  const user = name && a.dev.users.get(name)
  if (!user) return false
  if (method === 'pap') return user.pw === b.ppp.papPass
  return user.pw !== null && user.pw === (b.dev.users.get(a.ppp.chapHost ?? a.dev.hostname)?.pw ?? b.ppp.chapPass)
})
export function protocolFault(ifc) {
  if (ifc.type !== 'Serial') return null
  const p = ifc.link
  if ((ifc.encap ?? 'hdlc') !== (p.encap ?? 'hdlc')) return 'encapsulation'
  return ifc.encap === 'ppp' && !(pppAuthOk(ifc, p) && pppAuthOk(p, ifc)) ? 'ppp' : null
}

const LACP = { active: 1, passive: 1 }
const PAGP = { desirable: 1, auto: 1 }
const modesBundle = (a, b) => (a === 'on' && b === 'on') || (LACP[a] && LACP[b] && (a === 'active' || b === 'active')) || (PAGP[a] && PAGP[b] && (a === 'desirable' || b === 'desirable'))

const opConfig = (i) => (i.l2 ? [i.sw.mode ?? 'dynamic auto', i.sw.native, i.sw.allowed?.join() ?? 'all', i.sw.mode === 'trunk' ? '' : i.sw.access].join('|') : 'routed')

const costOf = (mbps) => [[10000, 2], [2000, 3], [1000, 4], [400, 8], [300, 9], [200, 12], [100, 19], [10, 100]].find(([b]) => mbps >= b)?.[1] ?? 250

const cmp = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  return 0
}

export function buildL2(net) {
  const fault = new Map()
  const up = new Map() // line protocol
  const lports = new Map() // device -> logical ports
  const lpOf = new Map() // interface -> logical port it belongs to
  const flags = new Map() // channel member -> P | s | I | D
  const phys = net.devs.flatMap((d) => [...d.ifs.values()].filter((i) => i.kind === 'phys'))
  for (const i of phys) fault.set(i, linkFault(i) ?? (i.link && !linkFault(i.link) ? protocolFault(i) : null))

  /* EtherChannel */
  const compatible = (i) => {
    const po = i.dev.ifs.get('Port-channel' + i.ch.group)
    return !!po && !po.shutdown && opConfig(po) === opConfig(i)
  }
  const bundles = new Map()
  for (const i of phys) {
    if (!i.ch) continue
    const p = i.link
    if (fault.get(i)) flags.set(i, 'D')
    else if (!compatible(i)) flags.set(i, 's')
    else if (p.ch && modesBundle(i.ch.mode, p.ch.mode)) {
      if (!compatible(p)) { flags.set(i, 's'); continue }
      const key = i.dev.ifs.get('Port-channel' + i.ch.group)
      const b = bundles.get(key) ?? { peer: p.dev, group: p.ch.group, speed: bwOf(i), members: [] }
      if (b.peer === p.dev && b.group === p.ch.group && b.speed === bwOf(i)) {
        b.members.push(i)
        bundles.set(key, b)
        flags.set(i, 'P')
      } else flags.set(i, 's')
    } else if (i.ch.mode === 'on' || p.ch?.mode === 'on') {
      flags.set(i, 'D')
      fault.set(i, 'channel-misconfig')
    } else flags.set(i, 'I')
  }
  // Both ends must agree that the link is in the bundle.
  for (const b of bundles.values()) {
    b.members = b.members.filter((i) => flags.get(i.link) === 'P' || (flags.set(i, 's'), false))
  }

  const addPort = (ifc, members) => {
    const lp = { ifc, dev: ifc.dev, members, peer: null, mode: 'routed', blocked: new Set(), stp: new Map(), bw: members.reduce((s, m) => s + Math.min(bwOf(m), bwOf(m.link)), 0) / 1000 }
    lp.id = ((ifc.stp.prio ?? 128) << 16) + (ifc.kind === 'po' ? 4096 + +ifc.num : ifc.index)
    if (!lports.has(ifc.dev)) lports.set(ifc.dev, [])
    lports.get(ifc.dev).push(lp)
    lpOf.set(ifc, lp)
    for (const m of members) lpOf.set(m, lp)
    up.set(ifc, true)
  }
  for (const i of phys) {
    const bundled = flags.get(i) === 'P'
    const ok = !fault.get(i) && !(i.link && fault.get(i.link)) && flags.get(i) !== 's' && flags.get(i) !== 'D'
    up.set(i, ok)
    if (ok && !bundled && flags.get(i.link) !== 's') addPort(i, [i])
  }
  for (const [po, b] of bundles) if (b.members.length) addPort(po, b.members)
  for (const list of lports.values()) {
    for (const lp of list) lp.peer = lpOf.get(lp.members[0].link) ?? null
  }

  /* Access / trunk (DTP) */
  const mode = (i) => i.sw.mode ?? 'dynamic auto'
  for (const list of lports.values()) {
    for (const lp of list) {
      const i = lp.ifc
      if (!isPort(i)) continue
      const m = mode(i)
      const p = lp.peer?.ifc
      if (m === 'access' || m === 'trunk') lp.mode = m
      else {
        const da = i.dev.vtp.domain
        const db = p && isPort(p) ? p.dev.vtp.domain : null
        const talks = p && isPort(p) && !p.sw.nonegotiate && !i.sw.nonegotiate && mode(p) !== 'access' && !(da && db && da !== db)
        lp.mode = talks && (mode(p) !== 'dynamic auto' || m === 'dynamic desirable') ? 'trunk' : 'access'
      }
    }
  }
  const carries = (lp, v) => lp.mode !== 'routed' && vlanActive(lp.dev, v) && (lp.mode === 'access' ? lp.ifc.sw.access === v : !lp.ifc.sw.allowed || lp.ifc.sw.allowed.includes(v))
  const tagOut = (lp, v) => (lp.mode === 'access' || lp.ifc.sw.native === v ? 0 : v) // 0 = untagged
  const tagIn = (lp, tag) => {
    const v = tag || (lp.mode === 'access' ? lp.ifc.sw.access : lp.ifc.sw.native)
    return (lp.mode === 'access' && tag) || !carries(lp, v) ? null : v
  }

  /* Spanning tree: one tree per connected set of (switch, vlan) nodes */
  const nodes = new Map()
  for (const dev of net.devs.filter(isSwitch)) {
    for (const v of dev.vlans.keys()) {
      if (!vlanActive(dev, v)) continue
      const prio = (dev.stp.prio[v] ?? 32768) + v
      nodes.set(`${dev.id}/${v}`, { dev, v, prio, bid: String(prio).padStart(5, '0') + dev.mac, edges: [], on: !dev.stp.off.has(v) })
    }
  }
  const portCost = (lp, v) => lp.ifc.stp.vlanCost[v] ?? lp.ifc.stp.cost ?? costOf(lp.bw)
  for (const n of nodes.values()) {
    for (const lp of lports.get(n.dev) ?? []) {
      if (!carries(lp, n.v)) continue
      const q = lp.peer
      n.hasPort = true
      if (!q || !isPort(q.ifc)) {
        lp.stp.set(n.v, { role: 'Desg', state: 'FWD', cost: portCost(lp, n.v) })
        continue
      }
      const tag = tagOut(lp, n.v)
      const v2 = tagIn(q, tag)
      if (!tag && v2 !== n.v && (lp.mode === 'trunk' || q.mode === 'trunk')) {
        // Native VLAN mismatch: PVST+ blocks both VLANs on both ends (inconsistent local / peer vlan).
        const other = q.mode === 'access' ? q.ifc.sw.access : q.ifc.sw.native
        for (const v of [n.v, other]) { lp.blocked.add(v); q.blocked.add(v) }
        continue
      }
      const m = v2 && nodes.get(`${q.dev.id}/${v2}`)
      if (m && n.on && m.on) n.edges.push({ lp, q, to: m, cost: portCost(lp, n.v) })
      else lp.stp.set(n.v, { role: 'Desg', state: 'FWD', cost: portCost(lp, n.v) })
    }
  }
  const done = new Set()
  for (const first of nodes.values()) {
    if (done.has(first)) continue
    const comp = [first]
    done.add(first)
    for (const n of comp) for (const e of n.edges) if (!done.has(e.to)) { done.add(e.to); comp.push(e.to) }
    for (const n of comp) n.edges = n.edges.filter((e) => !e.lp.blocked.has(n.v) && !e.q.blocked.has(e.to.v))
    const root = comp.reduce((a, b) => (b.bid < a.bid ? b : a))
    for (const n of comp) Object.assign(n, { root, best: n === root ? [0, '', 0, 0] : null, rootEdge: null })
    for (let changed = true, k = 0; changed && k < 100; k++) {
      changed = false
      for (const n of comp) {
        if (n === root) continue
        for (const e of n.edges) {
          if (!e.to.best) continue
          const prio = (e.q.ifc.stp.vlanPrio[e.to.v] ?? (e.q.id >> 16)) * 65536 + (e.q.id & 65535)
          const vec = [e.to.best[0] + e.cost, e.to.bid, prio, e.lp.id]
          if (!n.best || cmp(vec, n.best) < 0) {
            n.best = vec
            n.rootEdge = e
            changed = true
          }
        }
      }
    }
    for (const n of comp) {
      if (!n.best) Object.assign(n, { root: n, best: [0, '', 0, 0] })
      for (const e of n.edges) {
        const wins = !e.to.best || cmp([n.best[0], n.bid, e.lp.id], [e.to.best[0], e.to.bid, e.q.id]) < 0
        const role = e === n.rootEdge ? 'Root' : wins ? 'Desg' : 'Altn'
        e.lp.stp.set(n.v, { role, state: role === 'Altn' ? 'BLK' : 'FWD', cost: e.cost })
        if (role === 'Altn') e.lp.blocked.add(n.v)
      }
    }
  }

  /* Remaining interfaces */
  const passes = (lp, v) => carries(lp, v) && !lp.blocked.has(v)
  for (const dev of net.devs) {
    for (const i of dev.ifs.values()) {
      if (i.kind === 'lo' || i.kind === 'null') up.set(i, !i.shutdown)
      else if (i.kind === 'sub') up.set(i, !i.shutdown && !!up.get(i.parent) && i.vid !== null)
      else if (i.kind === 'po') up.set(i, !i.shutdown && lpOf.has(i))
      else if (i.kind === 'svi') up.set(i, !i.shutdown && vlanActive(dev, +i.num) && (lports.get(dev) ?? []).some((lp) => passes(lp, +i.num)))
      else if (i.kind === 'tun') up.set(i, false)
    }
  }

  // Interfaces that hear a frame sent out of `lp` with `tag`, on a non-switched end.
  const listeners = (lp, tag) => {
    const i = lp.ifc
    const subs = [...i.dev.ifs.values()].filter((s) => s.kind === 'sub' && s.parent === i && (tag ? s.vid === tag && !s.native802 : s.native802))
    return (tag ? subs : [i, ...subs]).filter((x) => up.get(x))
  }
  const segs = new Map()
  // Broadcast domain of a layer 3 interface: [{ ifc, hops: [{ lp, vlan }] }] (hops = switch ingress ports).
  const segment = (ifc) => {
    if (segs.has(ifc)) return segs.get(ifc)
    const out = []
    segs.set(ifc, out)
    if (!up.get(ifc) || ifc.kind === 'lo' || ifc.kind === 'tun' || ifc.kind === 'null') return out
    const queue = []
    const seen = new Set()
    const enter = (lp, tag, hops) => {
      if (!lp) return
      if (lp.mode === 'routed') {
        for (const x of listeners(lp, tag)) if (x !== ifc) out.push({ ifc: x, hops })
        return
      }
      const v = tagIn(lp, tag)
      if (v && passes(lp, v)) visit(lp.dev, v, [...hops, { lp, vlan: v }], lp)
    }
    const visit = (dev, v, hops, from) => {
      const key = `${dev.id}/${v}`
      if (seen.has(key)) return
      seen.add(key)
      queue.push({ dev, v, hops, from })
    }
    if (ifc.kind === 'svi') visit(ifc.dev, +ifc.num, [], null)
    else {
      const lp = lpOf.get(ifc.kind === 'sub' ? ifc.parent : ifc)
      if (!lp || lp.mode !== 'routed') return out
      enter(lp.peer, ifc.kind === 'sub' && !ifc.native802 ? ifc.vid : 0, [])
    }
    for (const { dev, v, hops, from } of queue) {
      const svi = dev.ifs.get('Vlan' + v)
      if (svi && svi !== ifc && up.get(svi)) out.push({ ifc: svi, hops })
      for (const lp of lports.get(dev) ?? []) if (lp !== from && passes(lp, v)) enter(lp.peer, tagOut(lp, v), hops)
    }
    return out
  }

  return { fault, up, lports, lpOf, flags, nodes, carries, passes, segment }
}

// VTP: servers and clients of one domain converge on the database with the highest revision.
export function syncVtp(net) {
  const switches = net.devs.filter((d) => isSwitch(d))
  if (switches.length < 2 || !switches.some((d) => d.vtp.domain)) return false
  const l2 = buildL2(net)
  let any = false
  for (let round = 0, changed = true; changed && round < switches.length + 2; round++) {
    changed = false
    for (const d of switches) {
      for (const lp of l2.lports.get(d) ?? []) {
        const n = lp.peer?.dev
        if (lp.mode !== 'trunk' || lp.peer?.mode !== 'trunk' || !d.vtp.domain) continue
        if (!n.vtp.domain && n.vtp.mode !== 'transparent' && d.vtp.mode !== 'transparent') {
          n.vtp.domain = d.vtp.domain
          changed = any = true
        }
      }
    }
  }
  // Transparent switches relay advertisements, so reachability is over trunks of the same domain.
  for (const src of switches.filter((d) => d.vtp.mode === 'server' && d.vtp.domain).sort((a, b) => b.vtp.rev - a.vtp.rev)) {
    const seen = new Set([src])
    for (const d of seen) {
      for (const lp of l2.lports.get(d) ?? []) {
        const n = lp.peer?.dev
        if (lp.mode !== 'trunk' || lp.peer?.mode !== 'trunk' || seen.has(n) || n.vtp.domain !== src.vtp.domain) continue
        seen.add(n)
        if (n.vtp.mode !== 'server' && n.vtp.mode !== 'client') continue
        if ((n.vtp.password ?? '') !== (src.vtp.password ?? '')) continue
        const same = JSON.stringify([...n.vlans].sort((a, b) => a[0] - b[0])) === JSON.stringify([...src.vlans].sort((a, b) => a[0] - b[0]))
        if (src.vtp.rev > n.vtp.rev || (src.vtp.rev === n.vtp.rev && n.vtp.mode === 'client' && !same)) {
          n.vlans = new Map([...src.vlans].map(([v, o]) => [v, { ...o }]))
          n.vtp.rev = src.vtp.rev
          any = true
        }
      }
    }
  }
  return any
}
