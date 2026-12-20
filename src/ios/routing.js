// Control plane: OSPF, EIGRP, RIP (IPv4 and IPv6) and static routes, computed to convergence from the configuration.
import { netOf, inNet, is6, classLen, wildMatch, pfx, ipStr, addrStr, lenMask } from './ip.js'
import { bwOf, delayOf, isHost, llOf } from './device.js'
import { aclPermits, aclSelects } from './acl.js'
import { addrsOf, hasV6, lookup, owns } from './forward.js'

const DEFAULT = (six) => (six ? 0n : 0)
const netsOf = (calc, ifc, six) => addrsOf(calc, ifc, six).map((a) => ({ net: netOf(a.ip, a.len), len: a.len }))
export const nhOf = (calc, ifc, six) => (six ? llOf(ifc) : addrsOf(calc, ifc, false)[0]?.ip)
const addNh = (list, more) => {
  for (const n of more) if (!list.some((x) => x.ifc === n.ifc && x.ip === n.ip)) list.push(n)
  return list
}
const isPassive = (proc, name) => (proc.passiveDefault ? !proc.active.has(name) : proc.passive.has(name))
const l3up = (calc, dev, six) => [...dev.ifs.values()].filter((i) => calc.l2.up.get(i) && (six ? hasV6(i) : addrsOf(calc, i, false).length))
const procs = (net, type) => net.devs.filter((d) => !isHost(d)).flatMap((dev) => [...dev.routers.values()].filter((p) => p.type === type).map((proc) => ({ dev, proc })))
const highestIp = (calc, dev) => {
  const all = l3up(calc, dev, false)
  const pick = (l) => l.flatMap((i) => addrsOf(calc, i, false).slice(0, 1)).reduce((m, a) => Math.max(m, a.ip), 0)
  return pick(all.filter((i) => i.kind === 'lo')) || pick(all.filter((i) => i.kind !== 'lo')) || null
}
const mtuOf = (ifc) => ifc.ipMtu ?? ifc.mtu ?? 1500
const sameNet = (a, b) => a && b && a.len === b.len && netOf(a.ip, a.len) === netOf(b.ip, b.len)
// Hellos are subject to the inbound ACL of the receiving interface.
const helloPasses = (calc, a, b, six, proto, group) => [[a, b], [b, a]].every(([to, from]) => aclPermits(to.dev, (six ? to.acl6 : to.acl).in, { src: six ? llOf(from) : addrsOf(calc, from, false)[0].ip, dst: group, proto, sport: 0, dport: 0 }))

/* ── redistribution ── */
const FAMILY = { C: 'connected', S: 'static', O: 'ospf', D: 'eigrp', R: 'rip' }
function redistributed(calc, dev, proc, six, rib) {
  const out = []
  for (const e of proc.redist) {
    for (const r of rib ?? []) {
      if (r.src === 'L' || r.src === 'GW') continue
      let fits = FAMILY[r.src[0]] === e.proto && (!e.id || e.proto === 'static' || e.proto === 'connected' || String(r.pid) === String(e.id))
      // Connected networks that take part in the source protocol are redistributed with it.
      if (!fits && r.src === 'C' && ['ospf', 'eigrp', 'rip'].includes(e.proto)) {
        const list = { ospf: six ? calc.ospf6 : calc.ospf, eigrp: six ? calc.eigrp6 : calc.eigrp, rip: six ? calc.rip6 : calc.rip }[e.proto]
        fits = list.some((i) => i.dev === dev && (!e.id || String(i.proc.id) === String(e.id)) && i.ifs.some((x) => x.ifc === r.nhs[0]?.ifc))
      }
      if (fits && !out.some((o) => o.net === r.net && o.len === r.len)) out.push({ net: r.net, len: r.len, entry: e, route: r })
    }
  }
  return out
}

/* ── OSPF ── */
export const ospfNetType = (ifc, six) => (six ? ifc.ospf6 : ifc.ospf).net ?? (ifc.kind === 'lo' ? 'loopback' : ifc.type === 'Serial' || ifc.kind === 'tun' ? 'point-to-point' : 'broadcast')

export function ospfInstances(net, calc, six, rib) {
  const list = []
  const taken = new Set()
  for (const { dev, proc } of procs(net, six ? 'ospf6' : 'ospf')) {
    const rid = proc.rid ?? highestIp(calc, dev)
    if (!(six ? dev.ip6Routing : dev.ipRouting) || rid === null || proc.shutdown) continue
    const inst = { dev, proc, rid, six, ifs: [], nbrs: [], areas: new Set() }
    for (const ifc of l3up(calc, dev, six)) {
      const c = six ? ifc.ospf6 : ifc.ospf
      const addrs = addrsOf(calc, ifc, six)
      let area = c.pid === proc.id ? c.area : null
      if (area === null && c.pid === null && !six) {
        const hits = proc.nets.filter((n) => wildMatch(addrs[0].ip, n.ip, n.wild)).sort((a, b) => a.wild - b.wild)
        if (hits.length) area = hits[0].area
      }
      if (area === null || taken.has(ifc)) continue
      taken.add(ifc)
      const type = ospfNetType(ifc, six)
      const hello = c.hello ?? (type === 'non-broadcast' || type === 'point-to-multipoint' ? 30 : 10)
      inst.ifs.push({
        ifc, area, type, hello, dead: c.dead ?? hello * 4, prio: c.prio ?? 1, me: addrs[0] ?? null,
        cost: c.cost ?? (ifc.kind === 'lo' ? 1 : Math.min(65535, Math.max(1, Math.floor((proc.refBw * 1000) / bwOf(ifc))))),
        passive: isPassive(proc, ifc.name) || c.passive === true || ifc.kind === 'lo',
        auth: six ? null : c.auth ?? proc.areas.get(area)?.auth ?? null,
        nets: ifc.kind === 'lo' && type === 'loopback' ? addrs.map((a) => ({ net: a.ip, len: six ? 128 : 32 })) : netsOf(calc, ifc, six),
      })
      inst.areas.add(area)
    }
    list.push(inst)
  }
  const areaType = (inst, a) => inst.proc.areas.get(a)?.type ?? null
  const why = (a, x, b, y) => {
    if (x.passive || y.passive) return 'interfață pasivă'
    if (x.area !== y.area) return `arii diferite (${x.area} / ${y.area})`
    if (!six && !sameNet(x.me, y.me)) return 'subrețele diferite'
    if (x.hello !== y.hello || x.dead !== y.dead) return `timere hello/dead diferite (${x.hello}/${x.dead} față de ${y.hello}/${y.dead})`
    if (areaType(a, x.area) !== areaType(b, y.area)) return 'tip de arie diferit (stub/nssa)'
    if (a.rid === b.rid) return `același router-id ${ipStr(a.rid)}`
    if ((x.type === 'broadcast') !== (y.type === 'broadcast')) return 'tip de rețea OSPF diferit'
    if (mtuOf(x.ifc) !== mtuOf(y.ifc) && !x.ifc.ospf.mtuIgnore && !y.ifc.ospf.mtuIgnore) return 'MTU diferit'
    if ((x.auth ?? '') !== (y.auth ?? '')) return 'tip de autentificare diferit'
    if (x.auth === 'message-digest' && !Object.entries(x.ifc.ospf.md5).some(([k, v]) => y.ifc.ospf.md5[k] === v) && (Object.keys(x.ifc.ospf.md5).length || Object.keys(y.ifc.ospf.md5).length)) return 'cheie de autentificare diferită'
    if (x.auth === 'simple' && x.ifc.ospf.key !== y.ifc.ospf.key) return 'parolă de autentificare diferită'
    return helloPasses(calc, x.ifc, y.ifc, six, 'ospf', six ? 0xff02n << 112n | 5n : 0xe0000005) ? null : 'un ACL blochează OSPF'
  }
  const byIf = new Map(list.flatMap((inst) => inst.ifs.map((x) => [x.ifc, { inst, x }])))
  for (const inst of list) {
    for (const x of inst.ifs) {
      x.peers = []
      for (const s of calc.segment(x.ifc)) {
        const o = byIf.get(s.ifc)
        if (o && o.inst.dev !== inst.dev) x.peers.push({ inst: o.inst, x: o.x, why: why(inst, x, o.inst, o.x) })
      }
      const good = x.peers.filter((p) => !p.why)
      if (x.type === 'broadcast') {
        const cand = [{ inst, x }, ...good].filter((p) => p.x.prio > 0).sort((a, b) => b.x.prio - a.x.prio || b.inst.rid - a.inst.rid)
        x.dr = cand[0]?.inst ?? null
        x.bdr = cand[1]?.inst ?? null
        if (!x.dr) for (const p of good) p.why = 'nu se poate alege DR (toate prioritățile sunt 0)'
      }
    }
    for (const x of inst.ifs) {
      for (const p of x.peers) {
        if (p.why) continue
        p.state = x.type !== 'broadcast' || [inst, p.inst].some((i) => i === x.dr || i === x.bdr) ? 'FULL' : '2WAY'
        p.role = x.type !== 'broadcast' ? '-' : p.inst === x.dr ? 'DR' : p.inst === x.bdr ? 'BDR' : 'DROTHER'
        inst.nbrs.push({ x, y: p.x, inst: p.inst })
      }
    }
    // External routes injected by this router.
    inst.ext = []
    for (const r of redistributed(calc, inst.dev, inst.proc, six, rib?.get(inst.dev))) {
      if (r.len === 0 || (!six && !r.entry.subnets && r.len !== classLen(r.net)) || (r.route.src[0] === 'O' && r.route.pid === inst.proc.id)) continue
      inst.ext.push({ net: r.net, len: r.len, metric: r.entry.metric ?? inst.proc.defMetric ?? 20, type: r.entry.metricType ?? 2 })
    }
    const d = inst.proc.defOrig
    if (d && (d.always || (rib?.get(inst.dev) ?? []).some((r) => r.len === 0 && !(r.src[0] === 'O' && r.pid === inst.proc.id)))) inst.ext.push({ net: DEFAULT(six), len: 0, metric: d.metric ?? 1, type: d.metricType ?? 2 })
  }
  return list
}

const better = (map, key, cand) => {
  const old = map.get(key)
  if (!old || cand.cost < old.cost) map.set(key, { ...cand, nhs: [...cand.nhs] })
  else if (cand.cost === old.cost) addNh(old.nhs, cand.nhs)
}

export function ospfRoutes(list, calc, six) {
  for (const inst of list) {
    inst.abr = inst.areas.size > 1 && inst.areas.has(0)
    inst.intra = new Map()
    inst.spf = new Map()
    for (const area of inst.areas) {
      const dist = new Map([[inst, { d: 0, nhs: [] }]])
      const todo = new Set([inst])
      while (todo.size) {
        const u = [...todo].reduce((a, b) => (dist.get(b).d < dist.get(a).d ? b : a))
        todo.delete(u)
        for (const n of u.nbrs) {
          if (n.x.area !== area) continue
          const d = dist.get(u).d + n.x.cost
          const nhs = u === inst ? [{ ifc: n.x.ifc, ip: nhOf(calc, n.y.ifc, six) }] : dist.get(u).nhs
          const old = dist.get(n.inst)
          if (!old || d < old.d) {
            dist.set(n.inst, { d, nhs: [...nhs] })
            todo.add(n.inst)
          } else if (d === old.d && n.inst !== inst) addNh(old.nhs, nhs)
        }
      }
      inst.spf.set(area, dist)
      const map = new Map()
      for (const [o, { d, nhs }] of dist) {
        for (const x of o.ifs) if (x.area === area) for (const p of x.nets) better(map, pfx(p.net, p.len), { ...p, cost: d + x.cost, nhs, area })
        if (o.ext.length) better(map, 'R:' + o.dev.id + '/' + o.proc.id, { asbr: o, cost: d, nhs, area })
      }
      inst.intra.set(area, map)
    }
  }
  // Inter-area: ABRs summarise into the backbone, then out of it.
  const advert = (abr, area, entries) => {
    const ranges = abr.proc.areas.get(area)?.ranges ?? []
    const out = new Map()
    for (const [key, r] of entries) {
      const g = !r.asbr && ranges.find((x) => inNet(r.net, x.net, x.len) && r.len >= x.len)
      if (g) {
        const k = pfx(g.net, g.len)
        if (!g.hide) out.set(k, { net: g.net, len: g.len, cost: Math.max(out.get(k)?.cost ?? 0, r.cost) })
      } else out.set(key, r)
    }
    return out
  }
  const learn = (inst, area, offers) => {
    for (const [abr, map] of offers) {
      const at = inst.spf.get(area)?.get(abr)
      if (!at || abr === inst) continue
      for (const [key, r] of map) better(inst.inter, key, { net: r.net, len: r.len, asbr: r.asbr, cost: at.d + r.cost, nhs: at.nhs, area })
    }
  }
  const abrs = list.filter((i) => i.abr)
  for (const i of list) i.inter = new Map()
  const up = abrs.map((b) => {
    const all = new Map()
    for (const a of b.areas) if (a !== 0) for (const [k, r] of advert(b, a, b.intra.get(a))) if (!all.has(k) || r.cost < all.get(k).cost) all.set(k, r)
    return [b, all]
  })
  for (const i of list) if (i.areas.has(0)) learn(i, 0, up)
  const areas = new Set(list.flatMap((i) => [...i.areas]))
  areas.delete(0)
  for (const area of areas) {
    const offers = abrs.filter((b) => b.areas.has(area)).map((b) => {
      const cfg = b.proc.areas.get(area)
      const all = new Map()
      const put = (k, r) => { if (!b.intra.get(area).has(k) && (!all.has(k) || r.cost < all.get(k).cost)) all.set(k, r) }
      if (!cfg?.noSummary) {
        for (const a of b.areas) if (a !== area) for (const [k, r] of advert(b, a, b.intra.get(a))) if (!cfg?.type || !r.asbr) put(k, r)
        for (const [k, r] of b.inter) if (!cfg?.type || !r.asbr) put(k, r)
      }
      if (cfg?.type === 'stub' || cfg?.noSummary) all.set(pfx(DEFAULT(six), 0), { net: DEFAULT(six), len: 0, cost: cfg.defCost ?? 1 })
      return [b, all]
    })
    for (const i of list) if (i.areas.has(area) && !i.abr) learn(i, area, offers)
  }
  const out = new Map()
  for (const inst of list) {
    const routes = []
    const seen = new Set()
    const add = (r, src, metric) => {
      const key = pfx(r.net, r.len)
      if (seen.has(key)) return
      seen.add(key)
      if (r.nhs.length) routes.push({ net: r.net, len: r.len, src: r.len === 0 ? src.replace('O', 'O*').replace('* ', '*') : src, ad: inst.proc.distance ?? 110, metric, nhs: r.nhs, pid: inst.proc.id, area: r.area })
    }
    const intra = new Map()
    for (const m of inst.intra.values()) for (const [k, r] of m) if (!r.asbr) better(intra, k, r)
    for (const r of intra.values()) add(r, 'O', r.cost)
    for (const r of inst.inter.values()) if (!r.asbr) add(r, six ? 'OI' : 'O IA', r.cost)
    const reach = new Map()
    for (const m of [...inst.intra.values(), inst.inter]) for (const [k, r] of m) if (r.asbr && r.asbr !== inst) better(reach, k, r)
    const ext = new Map()
    const closed = (a) => inst.proc.areas.get(a)?.type
    if ([...inst.areas].some((a) => !closed(a)) || [...inst.areas].some((a) => closed(a) === 'nssa')) {
      for (const r of reach.values()) {
        const n = closed(r.area) === 'nssa'
        for (const e of r.asbr.ext) {
          const cost = e.type === 1 ? e.metric + r.cost : e.metric
          const rank = [e.type, cost, r.cost]
          const k = pfx(e.net, e.len)
          const old = ext.get(k)
          const d = old ? rank.findIndex((v, i) => v !== old.rank[i]) : 0
          if (!old || (d >= 0 && rank[d] < old.rank[d])) ext.set(k, { net: e.net, len: e.len, nhs: [...r.nhs], rank, cost, src: (six ? 'O' : 'O ') + (n ? 'N' : 'E') + e.type, area: r.area })
          else if (d < 0) addNh(old.nhs, r.nhs)
        }
      }
    }
    for (const r of ext.values()) add(r, r.src, r.cost)
    out.set(inst, routes)
  }
  return out
}

/* ── Distance vector engine shared by EIGRP and RIP ── */
function distanceVector(list, alg, six) {
  for (const i of list) i.table = new Map()
  for (let round = 0, changed = true; changed && round < 60; round++) {
    changed = false
    const next = new Map()
    for (const inst of list) {
      const offers = new Map()
      const offer = (net, len, c) => {
        const k = pfx(net, len)
        if (!offers.has(k)) offers.set(k, { net, len, cands: [] })
        offers.get(k).cands.push(c)
      }
      for (const l of inst.local) offer(l.net, l.len, { ...l, metric: alg.metric(l.vec), rd: 0, nbr: null })
      for (const n of inst.nbrs) {
        for (const r of n.inst.table.values()) {
          if (r.best.some((b) => b.ifc === n.y.ifc)) continue // split horizon
          const adv = alg.advert(n.inst, n.y, r)
          if (!adv) continue
          const vec = alg.step(adv.vec, n.x)
          const metric = alg.metric(vec)
          if (metric === Infinity) continue
          offer(adv.net, adv.len, { vec, metric, rd: alg.metric(adv.vec), ext: r.best[0].ext, nbr: n, ifc: n.x.ifc, ip: nhOf({ addr4: alg.calc.addr4 }, n.y.ifc, six) })
        }
      }
      const table = new Map()
      for (const [k, o] of offers) {
        const pool = o.cands.filter((c) => c.ext === !o.cands.some((x) => !x.ext))
        const min = Math.min(...pool.map((c) => c.metric))
        const own = pool.filter((c) => c.metric === min && !c.nbr)
        table.set(k, { net: o.net, len: o.len, cands: pool.sort((a, b) => a.metric - b.metric), metric: min, best: own.length ? own : pool.filter((c) => c.metric === min) })
      }
      for (const s of alg.summaries?.(inst, table) ?? []) table.set(pfx(s.net, s.len), s)
      next.set(inst, table)
    }
    const sig = (t) => [...t].map(([k, r]) => k + r.metric + r.best.map((b) => (b.ifc?.dev.id ?? '') + (b.ifc?.name ?? '') + String(b.ip)).sort().join()).sort().join('|')
    for (const inst of list) {
      if (sig(inst.table) !== sig(next.get(inst))) changed = true
      inst.table = next.get(inst)
    }
  }
}
const autoSummary = (y, r) => {
  const me = y.me
  if (r.len === 0 || is6(r.net) || !me) return { net: r.net, len: r.len }
  const c = classLen(r.net)
  return netOf(r.net, c) === netOf(me.ip, classLen(me.ip)) || r.len <= c ? { net: r.net, len: r.len } : { net: netOf(r.net, c), len: c }
}
const classful = (ip) => ({ ip: netOf(ip, classLen(ip)), wild: ~lenMask(classLen(ip)) >>> 0 })

/* ── EIGRP ── */
export function eigrpInstances(net, calc, six, rib) {
  const list = []
  for (const { dev, proc } of procs(net, six ? 'eigrp6' : 'eigrp')) {
    const rid = proc.rid ?? highestIp(calc, dev)
    if (!(six ? dev.ip6Routing : dev.ipRouting) || rid === null || proc.shutdown) continue
    const inst = { dev, proc, rid, six, ifs: [], nbrs: [] }
    for (const ifc of l3up(calc, dev, six)) {
      const a = addrsOf(calc, ifc, six)
      const on = six ? ifc.eigrp6.has(proc.id) : proc.nets.some((n) => { const c = n.wild === null ? classful(n.ip) : n; return wildMatch(a[0].ip, c.ip, c.wild) })
      if (on) inst.ifs.push({ ifc, me: a[0] ?? null, passive: isPassive(proc, ifc.name) || ifc.kind === 'lo', vec: { bw: bwOf(ifc), delay: delayOf(ifc) }, nets: netsOf(calc, ifc, six) })
    }
    list.push(inst)
  }
  const byIf = new Map(list.flatMap((inst) => inst.ifs.map((x) => [x.ifc.dev.id + x.ifc.name + inst.proc.id, { inst, x }])))
  for (const inst of list) {
    for (const x of inst.ifs) {
      x.peers = []
      for (const s of calc.segment(x.ifc)) {
        const same = byIf.get(s.ifc.dev.id + s.ifc.name + inst.proc.id)
        const other = same ?? list.filter((i) => i.dev === s.ifc.dev).flatMap((i) => i.ifs.filter((y) => y.ifc === s.ifc).map((y) => ({ inst: i, x: y })))[0]
        if (!other || other.inst.dev === inst.dev) continue
        const y = other.x
        const ax = x.ifc.eigrp[inst.proc.id] ?? {}
        const ay = y.ifc.eigrp[inst.proc.id] ?? {}
        const why = !same ? `numere AS diferite (${inst.proc.id} / ${other.inst.proc.id})`
          : x.passive || y.passive ? 'interfață pasivă'
            : !six && !sameNet(x.me, y.me) ? 'subrețele diferite'
              : (inst.proc.k ?? '') !== (other.inst.proc.k ?? '') ? 'valori K diferite'
                : (ax.auth ?? '') !== (ay.auth ?? '') ? 'autentificare diferită'
                  : helloPasses(calc, x.ifc, y.ifc, six, 'eigrp', six ? 0xff02n << 112n | 10n : 0xe000000a) ? null : 'un ACL blochează EIGRP'
        x.peers.push({ inst: other.inst, x: y, why })
        if (!why) inst.nbrs.push({ x, y, inst: other.inst })
      }
    }
    inst.local = inst.ifs.flatMap((x) => x.nets.map((n) => ({ ...n, vec: x.vec, ext: false, ifc: x.ifc })))
    for (const r of redistributed(calc, inst.dev, inst.proc, six, rib?.get(inst.dev))) {
      if (r.route.src[0] === 'D' && r.route.pid === inst.proc.id) continue
      const m = r.entry.metric ?? inst.proc.defMetric
      const i = r.route.nhs[0]?.ifc
      const vec = m ? { bw: m[0], delay: m[1] * 10 } : ['C', 'S'].includes(r.route.src[0]) && i ? { bw: bwOf(i), delay: delayOf(i) } : null
      if (vec && !inst.local.some((l) => l.net === r.net && l.len === r.len)) inst.local.push({ net: r.net, len: r.len, vec, ext: true, ifc: i })
    }
  }
  distanceVector(list, {
    calc,
    metric: (v) => 256 * (Math.floor(1e7 / v.bw) + Math.floor(v.delay / 10)),
    step: (v, x) => ({ bw: Math.min(v.bw, x.vec.bw), delay: v.delay + x.vec.delay }),
    advert: (from, y, r) => {
      const vec = r.best[0].vec
      const sum = (y.ifc.eigrp[from.proc.id]?.summaries ?? []).find((s) => inNet(r.net, s.net, s.len) && r.len > s.len)
      if (sum) return { ...sum, vec }
      return { ...(from.proc.autoSummary ? autoSummary(y, r) : r), vec }
    },
  }, six)
  return list
}
export function eigrpRoutes(list) {
  const out = new Map()
  for (const inst of list) {
    const routes = []
    const v = inst.proc.variance ?? 1
    for (const r of inst.table.values()) {
      if (!r.best[0].nbr) continue
      r.paths = r.cands.filter((c) => c.nbr && (c.metric === r.metric || (c.rd < r.metric && c.metric <= v * r.metric)))
      const ext = r.best[0].ext
      routes.push({ net: r.net, len: r.len, src: (r.len === 0 ? 'D*' : 'D') + (ext ? (r.len === 0 ? 'EX' : ' EX') : ''), ad: ext ? 170 : 90, metric: r.metric, nhs: addNh([], r.paths.map((c) => ({ ifc: c.ifc, ip: c.ip }))), pid: inst.proc.id })
    }
    // Summaries leave a discard route on the router that makes them.
    for (const x of inst.ifs) for (const s of x.ifc.eigrp[inst.proc.id]?.summaries ?? []) if ([...inst.table.values()].some((r) => r.len > s.len && inNet(r.net, s.net, s.len))) routes.push({ net: s.net, len: s.len, src: 'D', ad: 5, metric: 0, nhs: [{ ifc: NULL_IF, ip: null }], pid: inst.proc.id })
    out.set(inst, routes)
  }
  return out
}
export const NULL_IF = { name: 'Null0', kind: 'null', type: 'Null', num: '0', acl: {}, acl6: {} }

/* ── RIP / RIPng ── */
export function ripInstances(net, calc, six, rib) {
  const list = []
  for (const { dev, proc } of procs(net, six ? 'rip6' : 'rip')) {
    if (!(six ? dev.ip6Routing : dev.ipRouting)) continue
    const inst = { dev, proc, six, ifs: [], nbrs: [] }
    for (const ifc of l3up(calc, dev, six)) {
      const a = addrsOf(calc, ifc, six)
      const on = six ? ifc.rip6.has(proc.id) : proc.nets.some((n) => netOf(a[0].ip, classLen(a[0].ip)) === n)
      if (!on) continue
      inst.ifs.push({ ifc, me: a[0] ?? null, passive: isPassive(proc, ifc.name), nets: netsOf(calc, ifc, six), send: ifc.rip.send ?? (proc.version ?? 1), recv: ifc.rip.recv ?? proc.version ?? 0 })
    }
    list.push(inst)
  }
  for (const inst of list) {
    for (const x of inst.ifs) {
      for (const s of calc.segment(x.ifc)) {
        for (const o of list) {
          const y = o !== inst && o.ifs.find((z) => z.ifc === s.ifc)
          if (!y || y.passive || (six ? false : !sameNet(x.me, y.me)) || (!six && x.recv && x.recv !== y.send)) continue
          if (!aclPermits(inst.dev, (six ? x.ifc.acl6 : x.ifc.acl).in, { src: nhOf(calc, y.ifc, six), dst: six ? 0xff02n << 112n | 9n : y.send === 1 ? 0xffffffff : 0xe0000009, proto: 'udp', sport: 520, dport: 520 })) continue
          inst.nbrs.push({ x, y, inst: o })
        }
      }
    }
    inst.local = inst.ifs.flatMap((x) => x.nets.map((n) => ({ ...n, vec: 0, ext: false, ifc: x.ifc })))
    for (const r of redistributed(calc, inst.dev, inst.proc, six, rib?.get(inst.dev))) {
      if (r.route.src[0] === 'R' || inst.local.some((l) => l.net === r.net && l.len === r.len)) continue
      const m = r.entry.metric ?? inst.proc.defMetric ?? (['C', 'S'].includes(r.route.src[0]) ? 0 : null)
      if (m !== null) inst.local.push({ net: r.net, len: r.len, vec: m, ext: false, ifc: r.route.nhs[0]?.ifc })
    }
    if (inst.proc.defOrig && !inst.local.some((l) => l.len === 0)) inst.local.push({ net: DEFAULT(six), len: 0, vec: 0, ext: false, ifc: null })
  }
  distanceVector(list, {
    calc,
    metric: (v) => (v >= 16 ? Infinity : v),
    step: (v) => v + 1,
    advert: (from, y, r) => {
      const vec = r.best[0].vec
      if (six || from.proc.autoSummary === false) return { net: r.net, len: r.len, vec }
      const a = autoSummary(y, r)
      if (y.send === 1 && a.len !== 0 && a.len > classLen(a.net) && a.len !== y.me.len) return null
      return { ...a, vec }
    },
  }, six)
  return list
}
export function ripRoutes(list) {
  const out = new Map()
  for (const inst of list) {
    out.set(inst, [...inst.table.values()].filter((r) => r.best[0].nbr).map((r) => ({ net: r.net, len: r.len, src: r.len === 0 ? 'R*' : 'R', ad: inst.proc.distance ?? 120, metric: r.metric, nhs: addNh([], r.best.map((c) => ({ ifc: c.ifc, ip: c.ip }))), pid: inst.proc.id })))
  }
  return out
}

/* ── RIB assembly ── */
export function connectedRoutes(calc, dev, six) {
  const out = []
  for (const ifc of l3up(calc, dev, six)) {
    for (const a of addrsOf(calc, ifc, six)) {
      const full = six ? 128 : 32
      const nhs = [{ ifc, ip: null }]
      out.push({ net: netOf(a.ip, a.len), len: a.len, src: 'C', ad: 0, metric: 0, nhs })
      if (a.len !== full && !isHost(dev)) out.push({ net: a.ip, len: full, src: 'L', ad: 0, metric: 0, nhs })
    }
  }
  return out
}
export function staticRoutes(calc, dev, six, prev) {
  const out = []
  const usable = (ifc) => ifc && calc.l2.up.get(ifc)
  for (const s of six ? dev.statics6 : dev.statics) {
    const src = s.len === 0 ? 'S*' : 'S'
    let nhs = null
    if (s.ifc) {
      const ifc = s.ifc === 'Null0' ? NULL_IF : dev.ifs.get(s.ifc)
      if (ifc === NULL_IF || (usable(ifc) && (six ? hasV6(ifc) : addrsOf(calc, ifc, false).length))) nhs = [{ ifc, ip: s.nh }]
    } else {
      if ([...dev.ifs.values()].some((i) => usable(i) && owns(calc, i, s.nh))) continue
      const via = lookup(prev, s.nh, (r) => r.src === 'L' || r.src === 'GW' || (r.net === s.net && r.len === s.len))
      if (via && via.nhs.length) nhs = via.nhs.map((n) => ({ ifc: n.ifc, ip: n.ip ?? s.nh }))
    }
    if (nhs) out.push({ net: s.net, len: s.len, src, ad: s.ad, metric: 0, nhs, text: s })
  }
  return out
}
export function mergeRoutes(all) {
  const best = new Map()
  for (const r of all) {
    const k = pfx(r.net, r.len) + (r.src === 'L' ? 'L' : '')
    const old = best.get(k)
    if (!old || r.ad < old.ad || (r.ad === old.ad && r.metric < old.metric && r.src[0] === old.src[0])) best.set(k, { ...r, nhs: [...r.nhs] })
    else if (r.ad === old.ad && r.metric === old.metric && r.src[0] === old.src[0]) addNh(old.nhs, r.nhs)
  }
  return [...best.values()].sort((a, b) => b.len - a.len || (a.net < b.net ? -1 : a.net > b.net ? 1 : 0))
}
export const ribSignature = (rib) => [...rib].map(([d, rs]) => d.id + rs.map((r) => `${r.src}${addrStr(r.net)}/${r.len}:${r.ad}:${r.metric}:${r.nhs.map((n) => n.ifc.name + String(n.ip)).join()}`).join(';')).join('\n')
export { aclSelects }
