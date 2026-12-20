// Data plane: walks one packet through the network exactly as each device would handle it.
import { inNet, is6, isLinkLocal, addrStr, pfx } from './ip.js'
import { isHost, llOf } from './device.js'
import { aclPermits, aclSelects } from './acl.js'

export const addrsOf = (calc, ifc, six) => (six ? calc.addr6 : calc.addr4).get(ifc) ?? []
export const hasV6 = (ifc) => ifc.ip6.enable || ifc.ip6.addrs.length > 0 || ifc.ip6.autoconfig || ifc.ip6.dhcp || ifc.ip6.ll !== null

export const lookup = (routes, ip, skip) => routes?.find((r) => is6(r.net) === is6(ip) && inNet(ip, r.net, r.len) && !skip?.(r)) ?? null
export const ribOf = (calc, dev, ip) => (is6(ip) ? calc.rib6 : calc.rib4).get(dev) ?? []
export const routesFor = (dev, six) => !isHost(dev) && (six ? dev.ip6Routing : dev.ipRouting)

const hsrpOwns = (calc, ifc, ip) => (calc.hsrp.get(ifc) ?? []).some((g) => g.active && g.vip === ip)
export const owns = (calc, ifc, ip) => addrsOf(calc, ifc, is6(ip)).some((a) => a.ip === ip) || (isLinkLocal(ip) && hasV6(ifc) && llOf(ifc) === ip) || hsrpOwns(calc, ifc, ip)
const isLocal = (calc, dev, ip, inIf) => {
  if (isLinkLocal(ip)) return inIf ? owns(calc, inIf, ip) : false
  for (const i of dev.ifs.values()) if (calc.l2.up.get(i) && owns(calc, i, ip)) return true
  return false
}

/* ── port security and MAC learning along a layer 2 path ── */
function crossSwitches(hops, mac, ctx) {
  for (const { lp, vlan } of hops) {
    const port = lp.ifc
    const ps = port.ps
    if (ps.on) {
      const elsewhere = [...port.dev.ifs.values()].some((i) => i !== port && i.ps.on && i.ps.macs.some((m) => m.mac === mac) && i.sw.access === port.sw.access)
      if (!ps.macs.some((m) => m.mac === mac) && !ps.learned.includes(mac)) {
        if (elsewhere || ps.macs.length + ps.learned.length >= ps.max) {
          if (ctx.commit) {
            ps.last = mac
            if (ps.violation !== 'protect') ps.count++
            if (ps.violation === 'shutdown') {
              port.err = 'psecure-violation'
              ctx.changed = true
            }
          }
          return `port-security pe ${port.dev.hostname} ${port.name}`
        }
        if (ctx.commit) {
          if (ps.sticky) ps.macs.push({ mac, sticky: true })
          else ps.learned.push(mac)
        }
      }
    }
    if (ctx.commit) port.dev.macTable.set(`${vlan}/${mac}`, { vlan, mac, port: port.name })
  }
  return null
}

const natOwns = (dev, ip) => dev.nat && !is6(ip) && (dev.nat.statics.some((s) => s.ig === ip) || [...dev.nat.pools.values()].some((p) => ip >= p.start && ip <= p.end && dev.nat.rules.some((r) => r.pool === p.name)))

// Finds who answers for `nh` on the segment of `out`: { ifc, hops }.
export function neighbourFor(calc, out, nh) {
  const seg = calc.segment(out)
  if (out.type === 'Serial' || out.kind === 'tun') return seg[0] ?? null
  return seg.find((e) => owns(calc, e.ifc, nh)) ??
    (is6(nh) ? null : seg.find((e) => e.ifc.nat === 'outside' && natOwns(e.ifc.dev, nh)) ??
    seg.find((e) => {
      // Proxy ARP
      if (!routesFor(e.ifc.dev, false) || !addrsOf(calc, e.ifc, false).length) return false
      const r = lookup(ribOf(calc, e.ifc.dev, nh), nh)
      return r && r.nhs[0]?.ifc !== e.ifc && r.len > 0
    })) ?? null
}

/* ── NAT ── */
const entries = (dev, ctx) => [...dev.natTable.filter((e) => dev.nat.rules.includes(e.rule)), ...(ctx.nat.get(dev) ?? [])]

// Replies leave through the translation that brought the request in.
const flowKey = (dev, ip, port, proto, peer) => `${dev.id}|${ip}|${port}|${proto}|${peer}`
function natOut(calc, dev, pkt, ctx) {
  const flow = ctx.flows.get(flowKey(dev, pkt.src, pkt.sport, pkt.proto, pkt.dst))
  if (flow) return { ...pkt, src: flow.ig, sport: flow.igp }
  for (const s of dev.nat.statics) {
    if (s.il === pkt.src && (!s.proto || (s.proto === pkt.proto && s.ilp === pkt.sport))) {
      const ig = s.ifc ? addrsOf(calc, dev.ifs.get(s.ifc), false)[0]?.ip : s.ig
      return ig === undefined ? pkt : { ...pkt, src: ig, sport: s.proto ? s.igp : pkt.sport }
    }
  }
  const table = entries(dev, ctx)
  const old = table.find((e) => e.il === pkt.src && (!e.pat || (e.proto === pkt.proto && e.ilp === pkt.sport)))
  if (old) return { ...pkt, src: old.ig, sport: old.pat ? old.igp : pkt.sport }
  for (const rule of dev.nat.rules) {
    if (!aclSelects(dev, rule.acl, pkt)) continue
    const e = { proto: pkt.proto, il: pkt.src, ilp: pkt.sport, ol: pkt.dst, olp: pkt.dport, rule, pat: rule.overload }
    if (rule.ifc) e.ig = addrsOf(calc, dev.ifs.get(rule.ifc) ?? {}, false)[0]?.ip
    else {
      const pool = dev.nat.pools.get(rule.pool)
      if (!pool) return null
      if (rule.overload) e.ig = pool.start
      else for (let a = pool.start; a <= pool.end && e.ig === undefined; a++) if (!table.some((x) => x.ig === a) && !dev.nat.statics.some((s) => s.ig === a)) e.ig = a
    }
    if (e.ig === undefined) return null
    e.igp = e.ilp
    if (e.pat) while (table.some((x) => x.pat && x.proto === e.proto && x.ig === e.ig && x.igp === e.igp)) e.igp++
    if (!ctx.nat.has(dev)) ctx.nat.set(dev, [])
    ctx.nat.get(dev).push(e)
    return { ...pkt, src: e.ig, sport: e.pat ? e.igp : pkt.sport }
  }
  return pkt
}
function natIn(calc, dev, pkt, ctx) {
  for (const s of dev.nat.statics) {
    const ig = s.ifc ? addrsOf(calc, dev.ifs.get(s.ifc), false)[0]?.ip : s.ig
    if (ig === pkt.dst && (!s.proto || (s.proto === pkt.proto && s.igp === pkt.dport))) {
      const dport = s.proto ? s.ilp : pkt.dport
      ctx.flows.set(flowKey(dev, s.il, dport, pkt.proto, pkt.src), { ig, igp: pkt.dport })
      return { ...pkt, dst: s.il, dport }
    }
  }
  const e = entries(dev, ctx).find((x) => x.ig === pkt.dst && (!x.pat || (x.proto === pkt.proto && x.igp === pkt.dport)))
  return e ? { ...pkt, dst: e.il, dport: e.pat ? e.ilp : pkt.dport } : pkt
}

export const newCtx = (commit = false, id = 1) => ({ commit, id, nat: new Map(), flows: new Map(), changed: false, arp: [] })

// -> { ok, dev, inIf, pkt, hops: [{ dev, ifc, ip }], why, kind }
export function walk(calc, from, packet, ctx, ttl = 64, depth = 0) {
  let pkt = { ...packet }
  let dev = from
  let inIf = null
  const hops = []
  const six = is6(pkt.dst)
  const fail = (kind, why) => ({ ok: false, kind, why, dev, inIf, pkt, hops })
  for (let guard = 0; guard < 200; guard++) {
    if (inIf) {
      const acl = (six ? inIf.acl6 : inIf.acl).in
      if (!aclPermits(dev, acl, pkt)) return fail('acl', `blocat de ACL ${acl} (in) pe ${dev.hostname} ${inIf.name}`)
      if (!six && inIf.nat === 'outside' && dev.nat) pkt = natIn(calc, dev, pkt, ctx)
    }
    if (isLocal(calc, dev, pkt.dst, inIf)) {
      pkt.src ??= pkt.dst
      return { ok: true, dev, inIf, pkt, hops }
    }
    if (inIf) {
      if (!routesFor(dev, six)) return fail('noroute', `${dev.hostname} nu rutează ${six ? 'IPv6' : 'IPv4'}`)
      if (isLinkLocal(pkt.dst)) return fail('noroute', 'adresă link-local din altă rețea')
      if (--ttl <= 0) return fail('ttl', 'TTL expirat')
    }
    let out
    let nh
    if (isLinkLocal(pkt.dst)) {
      out = pkt.oif
      nh = pkt.dst
      if (!out) return fail('noroute', 'adresa link-local cere o interfață de ieșire')
    } else {
      const r = lookup(ribOf(calc, dev, pkt.dst), pkt.dst)
      if (!r || !r.nhs.length) return fail('noroute', `${dev.hostname} nu are rută către ${addrStr(pkt.dst)}`)
      out = r.nhs[0].ifc
      nh = r.nhs[0].ip ?? pkt.dst
      if (out.kind === 'null') return fail('noroute', `${dev.hostname} aruncă pachetul în Null0`)
    }
    if (pkt.src === null || pkt.src === undefined) {
      const mine = addrsOf(calc, out, six)
      pkt.src = isLinkLocal(pkt.dst) ? llOf(out) : mine[0]?.ip
      if (pkt.src === undefined) return fail('noaddr', `${dev.hostname} nu are adresă pe ${out.name}`)
    }
    if (!calc.l2.up.get(out)) return fail('down', `${dev.hostname} ${out.name} este down`)
    if (inIf) {
      if (!six && inIf.nat === 'inside' && out.nat === 'outside') {
        const t = natOut(calc, dev, pkt, ctx)
        if (!t) return fail('nat', `${dev.hostname} nu mai are adrese libere în pool-ul NAT`)
        pkt = t
      }
      const acl = (six ? out.acl6 : out.acl).out
      if (!aclPermits(dev, acl, pkt)) return fail('acl', `blocat de ACL ${acl} (out) pe ${dev.hostname} ${out.name}`)
    }
    if (out.kind === 'tun') {
      if (depth > 3) return fail('loop', 'rutare recursivă prin tunel')
      const peer = calc.segment(out)[0]
      if (!peer) return fail('down', `tunelul ${dev.hostname} ${out.name} nu are capăt`)
      const t = walk(calc, dev, { src: tunSource(calc, out), dst: out.tun.dst, proto: 'gre', sport: 0, dport: 0 }, ctx, 64, depth + 1)
      if (!t.ok) return fail('down', t.why)
      hops.push({ dev: peer.ifc.dev, ifc: peer.ifc })
      dev = peer.ifc.dev
      inIf = peer.ifc
      continue
    }
    const e = neighbourFor(calc, out, nh)
    if (!e) return fail('arp', `${dev.hostname}: ${addrStr(nh)} nu răspunde pe ${out.name}`)
    const blocked = crossSwitches(e.hops, out.mac, ctx)
    if (blocked) return fail('l2', blocked)
    if (ctx.commit && !six && out.type !== 'Serial') ctx.arp.push([dev, nh, e.ifc.mac, out.name])
    hops.push({ dev: e.ifc.dev, ifc: e.ifc })
    dev = e.ifc.dev
    inIf = e.ifc
  }
  return fail('loop', 'buclă de rutare')
}

export const tunSource = (calc, t) => (typeof t.tun.src === 'number' ? t.tun.src : addrsOf(calc, t.dev.ifs.get(t.tun.src) ?? {}, false)[0]?.ip)

export function commitCtx(net, ctx) {
  if (!ctx.commit) return
  for (const [dev, list] of ctx.nat) dev.natTable.push(...list)
  for (const [dev, ip, mac, ifc] of ctx.arp) dev.arp.set(ip, { mac, ifc })
  if (ctx.changed) net.touch()
}

// Request and reply must both get through.
export function ping(calc, from, dst, { src = null, oif = null, ctx = newCtx(), ttl = 64 } = {}) {
  const six = is6(dst)
  const req = walk(calc, from, { src, dst, oif, proto: 'icmp', icmp: six ? 'echo-request' : 'echo', sport: ctx.id, dport: 0 }, ctx, ttl)
  if (!req.ok) return { ok: false, leg: 'request', ...req }
  const back = walk(calc, req.dev, { src: req.pkt.dst, dst: req.pkt.src, oif: req.inIf, proto: 'icmp', icmp: 'echo-reply', sport: 0, dport: req.pkt.sport }, ctx)
  // The answer only counts when it comes from the address that was asked.
  if (back.ok && back.dev === from && back.pkt.src === dst) return { ok: true, req, back, hops: req.hops }
  return { ...back, ok: false, leg: 'reply', kind: back.ok ? 'noroute' : back.kind, why: `răspunsul nu se întoarce (${back.why ?? (back.dev === from ? `vine de la ${addrStr(back.pkt.src)}, nu de la ${addrStr(dst)}` : 'ajunge la ' + back.dev.hostname)})`, hops: req.hops }
}

const HOST_PORTS = { http: ['tcp', 80], https: ['tcp', 443], ftp: ['tcp', 21], telnet: ['tcp', 23], ssh: ['tcp', 22], smtp: ['tcp', 25], email: ['tcp', 25], pop3: ['tcp', 110], dns: ['udp', 53], tftp: ['udp', 69], ntp: ['udp', 123], syslog: ['udp', 514], snmp: ['udp', 161], radius: ['udp', 1812], aaa: ['tcp', 49], tacacs: ['tcp', 49] }

// Can a vty accept this protocol, and how does it authenticate?
export function vtyFor(dev, proto, pkt) {
  let why = 'refused'
  for (const l of dev.lines.vty.slice(0, dev.vtyCount)) {
    if (l.transport && !l.transport.includes(proto) && !l.transport.includes('all')) continue
    if (l.aclIn && !(is6(pkt.src) ? aclPermits(dev, l.aclIn, pkt) : !dev.acls.has(l.aclIn) || aclSelects(dev, l.aclIn, pkt))) { why = 'acl'; continue }
    const auth = dev.aaa ? 'local' : l.login
    if (proto === 'ssh') {
      if (!dev.rsa) return { ok: false, why: 'no-rsa' }
      if (auth !== 'local' || !dev.users.size) { why = 'no-user'; continue }
      return { ok: true, line: l, auth: 'local' }
    }
    if (auth === 'line' && !l.password) { why = 'no-password'; continue }
    if (auth === 'local' && !dev.users.size) { why = 'no-user'; continue }
    return { ok: true, line: l, auth }
  }
  return { ok: false, why }
}
const WHY = { refused: 'linia vty nu acceptă protocolul (transport input)', acl: 'access-class blochează sursa', 'no-rsa': 'nu există cheie RSA', 'no-user': 'lipsesc login local / utilizatorul', 'no-password': 'linia vty nu are parolă' }

function listens(dev, proto, port, pkt) {
  if (isHost(dev)) return { ok: [...dev.services].some((s) => HOST_PORTS[s]?.[0] === proto && HOST_PORTS[s][1] === port) || (proto === 'udp' && port === 67 && dev.dhcpd.on), why: 'serviciul este oprit' }
  if (proto === 'tcp' && (port === 23 || port === 22)) {
    const v = vtyFor(dev, port === 23 ? 'telnet' : 'ssh', pkt)
    return { ...v, why: WHY[v.why] }
  }
  if (proto === 'tcp' && (port === 80 || port === 443)) return { ok: dev.extra.includes(port === 80 ? 'ip http server' : 'ip http secure-server'), why: 'serverul HTTP este oprit' }
  return { ok: proto === 'udp' && port === 67 && dev.dhcp.on && dev.dhcp.pools.size > 0, why: 'port închis' }
}

export function connect(calc, from, dst, proto, port, { src = null, ctx = newCtx() } = {}) {
  const sport = 49152 + ctx.id
  const req = walk(calc, from, { src, dst, proto, sport, dport: port, est: false }, ctx)
  if (!req.ok) return { ok: false, leg: 'request', ...req }
  const open = listens(req.dev, proto, req.pkt.dport, req.pkt)
  const back = walk(calc, req.dev, { src: req.pkt.dst, dst: req.pkt.src, proto, sport: req.pkt.dport, dport: req.pkt.sport, est: true }, ctx)
  if (!back.ok || back.dev !== from || back.pkt.src !== dst) return { ...back, ok: false, leg: 'reply', kind: back.kind ?? 'noroute', why: `răspunsul nu se întoarce (${back.why ?? 'de la altă adresă sau către altă destinație'})` }
  return open.ok ? { ok: true, req, back, dev: req.dev, open } : { ok: false, kind: 'refused', dev: req.dev, pkt: req.pkt, open, why: `${req.dev.hostname} refuză portul ${port}: ${open.why}` }
}

export const routeText = (r) => pfx(r.net, r.len)
