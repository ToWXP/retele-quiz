// Derives the whole operational state (L2, addresses, routes, leases) from the configuration. Pure and deterministic.
import { netOf, inNet, eui64, lenMask } from './ip.js'
import { isHost, llOf } from './device.js'
import { buildL2 } from './l2.js'
import { addrsOf, hasV6, walk, newCtx, tunSource, lookup, routesFor } from './forward.js'
import { aclPermits } from './acl.js'
import { connectedRoutes, staticRoutes, mergeRoutes, ribSignature, ospfInstances, ospfRoutes, eigrpInstances, eigrpRoutes, ripInstances, ripRoutes } from './routing.js'

const ifaces = (net) => net.devs.flatMap((d) => [...d.ifs.values()])

function staticAddresses(net, calc) {
  for (const i of ifaces(net)) {
    if (i.ip && !i.dhcp) calc.addr4.set(i, [i.ip, ...i.secondary])
    if (i.ip6.addrs.length) calc.addr6.set(i, i.ip6.addrs.map((a) => ({ ip: a.eui ? netOf(a.ip, a.len) | eui64(i.mac) : a.ip, len: a.len })))
  }
}

function hsrp(net, calc) {
  calc.hsrp = new Map()
  for (const i of ifaces(net)) {
    const groups = []
    for (const [id, g] of Object.entries(i.hsrp)) {
      if (!g.on) continue
      if (!calc.l2.up.get(i) || !addrsOf(calc, i, false).length) {
        groups.push({ id: +id, cfg: g, vip: g.ip, active: false, state: 'Init', prio: g.prio ?? 100, ifc: i })
        continue
      }
      let prio = g.prio ?? 100
      for (const t of g.track) {
        const name = t.obj ? i.dev.tracks.get(t.obj)?.ifc : t.ifc
        const x = name && i.dev.ifs.get(name)
        if (!x || !calc.l2.up.get(x)) prio -= t.dec ?? 10
      }
      groups.push({ id: +id, cfg: g, vip: g.ip, prio: Math.max(0, prio), active: false, state: 'Listen', ifc: i })
    }
    if (groups.length) calc.hsrp.set(i, groups)
  }
  for (const [i, groups] of calc.hsrp) {
    for (const g of groups) {
      if (g.state === 'Init') continue
      const peers = [g, ...calc.l2.segment(i).flatMap((s) => (calc.hsrp.get(s.ifc) ?? []).filter((x) => x.id === g.id && x.state !== 'Init' && x.ifc.hsrpVersion === i.hsrpVersion))]
      g.vip ??= peers.find((p) => p.cfg.ip)?.cfg.ip ?? null
      const rank = peers.filter((p) => p.cfg.ip || p === g).sort((a, b) => b.prio - a.prio || addrsOf(calc, b.ifc, false)[0].ip - addrsOf(calc, a.ifc, false)[0].ip)
      if (g.vip === null) continue
      g.active = rank[0] === g
      g.state = g.active ? 'Active' : rank[1] === g ? 'Standby' : 'Listen'
      g.activePeer = rank[0]
      g.standbyPeer = rank[1]
    }
  }
}

function ribs(net, calc, six) {
  const devs = net.devs
  let rib = new Map(devs.map((d) => [d, mergeRoutes(connectedRoutes(calc, d, six))]))
  const key = six ? '6' : ''
  calc['ospf' + key] = []
  calc['eigrp' + key] = []
  calc['rip' + key] = []
  let sig = ''
  for (let round = 0; round < 12; round++) {
    const extra = new Map()
    const put = (map) => { for (const [inst, rs] of map) extra.set(inst.dev, [...(extra.get(inst.dev) ?? []), ...rs]) }
    const ospf = ospfInstances(net, calc, six, rib)
    put(ospfRoutes(ospf, calc, six))
    const eigrp = eigrpInstances(net, calc, six, rib)
    put(eigrpRoutes(eigrp))
    const rip = ripInstances(net, calc, six, rib)
    put(ripRoutes(rip))
    calc['ospf' + key] = ospf
    calc['eigrp' + key] = eigrp
    calc['rip' + key] = rip
    const next = new Map()
    for (const d of devs) {
      const all = connectedRoutes(calc, d, six)
      if (isHost(d)) {
        const i = [...d.ifs.values()][0]
        const gw = six ? i.gw6 ?? calc.auto6.get(i)?.gw : i.dhcp ? calc.leases.get(i)?.gw : i.gw
        if (gw !== null && gw !== undefined && calc.l2.up.get(i)) all.push({ net: six ? 0n : 0, len: 0, src: 'GW', ad: 1, metric: 0, nhs: [{ ifc: i, ip: gw }] })
      } else if (routesFor(d, six)) {
        all.push(...staticRoutes(calc, d, six, rib.get(d)), ...(extra.get(d) ?? []))
        if (!six) {
          for (const i of d.ifs.values()) {
            const gw = i.dhcp && calc.leases.get(i)?.gw
            if (gw) all.push({ net: 0, len: 0, src: 'S*', ad: 254, metric: 0, nhs: [{ ifc: i, ip: gw }] })
          }
        }
      } else if (!six && d.defaultGw !== null) {
        const via = lookup(all, d.defaultGw)
        if (via) all.push({ net: 0, len: 0, src: 'GW', ad: 1, metric: 0, nhs: [{ ifc: via.nhs[0].ifc, ip: d.defaultGw }] })
      }
      next.set(d, mergeRoutes(all))
    }
    rib = next
    const s = ribSignature(rib)
    if (s === sig) break
    sig = s
  }
  calc['rib' + (six ? 6 : 4)] = rib
}

function tunnels(net, calc) {
  let any = false
  const tuns = ifaces(net).filter((i) => i.kind === 'tun' && !i.shutdown && i.tun.dst !== null && i.tun.src !== null)
  const reach = new Map()
  for (const t of tuns) {
    const src = tunSource(calc, t)
    const own = src !== undefined && [...t.dev.ifs.values()].some((i) => calc.l2.up.get(i) && addrsOf(calc, i, false).some((a) => a.ip === src))
    if (!own || !lookup(calc.rib4.get(t.dev), t.tun.dst)) continue
    calc.l2.up.set(t, true)
    any = true
    const w = walk(calc, t.dev, { src, dst: t.tun.dst, proto: 'gre', sport: 0, dport: 0 }, newCtx())
    if (w.ok) reach.set(t, { dev: w.dev, src: w.pkt.src, dst: w.pkt.dst })
  }
  for (const [t, r] of reach) {
    const peer = tuns.find((x) => x.dev === r.dev && x !== t && tunSource(calc, x) === r.dst && x.tun.dst === r.src && (x.tun.mode ?? '') === (t.tun.mode ?? '') && calc.l2.up.get(x))
    if (peer) calc.tunPeers.set(t, [{ ifc: peer, hops: [] }])
  }
  return any
}

/* ── DHCP ── */
const poolFor = (dev, ip) => {
  if (isHost(dev)) return dev.dhcpd.on ? [...dev.dhcpd.pools.values()].find((p) => inNet(ip, p.start, p.len)) : null
  return dev.dhcp.on ? [...dev.dhcp.pools.values()].find((p) => p.net !== null && p.host === null && inNet(ip, p.net, p.len)) : null
}
function dhcpLeases(net, calc) {
  const leases = new Map()
  const trail = new Map()
  const fixed = new Set([...calc.addr4].filter(([i]) => !i.dhcp).flatMap(([i, a]) => (calc.l2.up.get(i) ? a.map((x) => x.ip) : [])))
  for (const i of ifaces(net)) for (const g of Object.values(i.hsrp)) if (g.ip) fixed.add(g.ip)
  const used = new Set()
  const clients = ifaces(net).filter((i) => i.dhcp && !i.released && calc.l2.up.get(i)).sort((a, b) => a.dhcpSeq - b.dhcpSeq || a.dev.index - b.dev.index)
  // Offers must enter every snooping switch on a trusted port, on the way back to the client.
  const trusted = (from, to) => calc.l2.segment(from).find((s) => s.ifc === to)?.hops.every(({ lp, vlan }) => !lp.dev.snoop.on || !lp.dev.snoop.vlans.has(vlan) || lp.ifc.snoopTrust) ?? false
  for (const c of clients) {
    const offers = []
    const why = []
    const discover = { src: 0, dst: 0xffffffff, proto: 'udp', sport: 68, dport: 67 }
    for (const { ifc: s } of calc.l2.segment(c)) {
      const me = addrsOf(calc, s, false)[0]
      if (!me || !aclPermits(s.dev, s.acl.in, discover)) continue
      const pool = poolFor(s.dev, me.ip)
      const manual = !isHost(s.dev) && [...s.dev.dhcp.pools.values()].find((p) => p.host !== null && p.mac === c.mac)
      if (pool || manual) {
        if (trusted(s, c)) offers.push({ dev: s.dev, pool: manual || pool, direct: true })
        else why.push('DHCP snooping: portul dinspre server nu este trusted')
      }
      for (const h of s.helper) {
        const req = walk(calc, s.dev, { src: me.ip, dst: h, proto: 'udp', sport: 67, dport: 67 }, newCtx())
        if (!req.ok) { why.push(`releul către ${s.dev.hostname}: ${req.why}`); continue }
        const p = poolFor(req.dev, me.ip)
        if (!p) { why.push(`${req.dev.hostname} nu are pool pentru rețeaua clientului`); continue }
        const back = walk(calc, req.dev, { src: req.pkt.dst, dst: me.ip, proto: 'udp', sport: 67, dport: 67 }, newCtx())
        if (!back.ok || back.dev !== s.dev) { why.push(`serverul DHCP nu ajunge înapoi la releu: ${back.why ?? ''}`); continue }
        if (trusted(s, c)) offers.push({ dev: req.dev, pool: p, direct: false })
        else why.push('DHCP snooping: portul dinspre releu nu este trusted')
      }
    }
    for (const { dev, pool } of offers.sort((a, b) => b.direct - a.direct)) {
      let ip = null
      if (pool.host !== undefined && pool.host !== null) ip = pool.host
      else {
        const server = isHost(dev)
        const lo = server ? pool.start : netOf(pool.net, pool.len) + 1
        const last = ((netOf(lo, pool.len) | ~lenMask(pool.len)) >>> 0) - 1
        const hi = server ? Math.min(last, pool.start + pool.max - 1) : last
        const barred = (a) => a === pool.gw || fixed.has(a) || used.has(a) || (!server && dev.dhcp.excluded.some((x) => a >= x.from && a <= x.to))
        for (let a = lo; a <= hi && ip === null; a++) if (!barred(a)) ip = a
      }
      if (ip === null) { why.push(`pool-ul ${pool.name} nu mai are adrese libere`); continue }
      used.add(ip)
      leases.set(c, { ip, len: pool.len, gw: pool.gw, dns: pool.dns, domain: pool.domain, dev, pool })
      break
    }
    if (!leases.has(c)) trail.set(c, why[0] ?? 'niciun server DHCP nu răspunde în această rețea')
  }
  calc.leases = leases
  calc.leaseFail = trail
  for (const i of ifaces(net)) if (i.dhcp) calc.addr4.delete(i)
  for (const [i, l] of leases) calc.addr4.set(i, [{ ip: l.ip, len: l.len }])
}

// Router advertisements: SLAAC addresses and stateful / stateless DHCPv6.
function autoconf6(net, calc) {
  let n = 0n
  for (const i of ifaces(net)) {
    if (!(i.ip6.autoconfig || i.ip6.dhcp) || !calc.l2.up.get(i)) continue
    for (const { ifc: r } of calc.l2.segment(i)) {
      if (isHost(r.dev) || !r.dev.ip6Routing || r.ip6.raSuppress || !hasV6(r)) continue
      const pool = r.dev.dhcp6.get(r.ip6.pool)
      const prefix = addrsOf(calc, r, true).find((a) => a.len === 64)
      const addrs = []
      if (pool?.prefix && (r.ip6.managed || i.ip6.dhcp)) addrs.push({ ip: netOf(pool.prefix.ip, pool.prefix.len) | (0x1000n + ++n), len: pool.prefix.len, dhcp: true })
      else if (prefix && i.ip6.autoconfig) addrs.push({ ip: netOf(prefix.ip, 64) | eui64(i.mac), len: 64 })
      if (!addrs.length) continue
      calc.addr6.set(i, [...i.ip6.addrs, ...addrs])
      const info = pool && (r.ip6.managed || r.ip6.other || i.ip6.dhcp) ? pool : null
      calc.auto6.set(i, { gw: llOf(r), dns: info?.dns ?? null, domain: info?.domain ?? null, router: r })
      break
    }
  }
}

export function compute(net) {
  const l2 = buildL2(net)
  const calc = { net, l2, addr4: new Map(), addr6: new Map(), auto6: new Map(), tunPeers: new Map(), leases: new Map(), leaseFail: new Map(), hsrp: new Map() }
  calc.segment = (ifc) => (ifc.kind === 'tun' ? calc.tunPeers.get(ifc) ?? [] : l2.segment(ifc))
  staticAddresses(net, calc)
  hsrp(net, calc)
  autoconf6(net, calc)
  ribs(net, calc, false)
  ribs(net, calc, true)
  if (tunnels(net, calc)) {
    ribs(net, calc, false)
    ribs(net, calc, true)
  }
  const all = ifaces(net)
  if (all.some((i) => i.dhcp)) {
    // Routers may themselves be DHCP clients, which can open the way to more servers.
    for (let round = 0; round < 4; round++) {
      const before = [...calc.leases].map(([i, l]) => i.dev.id + i.name + l.ip).join()
      dhcpLeases(net, calc)
      ribs(net, calc, false)
      if ([...calc.leases].map(([i, l]) => i.dev.id + i.name + l.ip).join() === before) break
    }
  }
  return calc
}
export const primary = (calc, ifc) => addrsOf(calc, ifc, false)[0] ?? null
