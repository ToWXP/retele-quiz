// Canonical running-config: full names, IOS ordering, defaults hidden.
import { ipStr, ip6Str, lenMask, vlanStr, addrStr } from './ip.js'
import { isHost } from './device.js'
import { type7 } from './crypt.js'
import { aceText } from './acl.js'

const pwText = (p) => (p.enc ? `7 ${type7(p.v)}` : p.v)
const maskText = (a) => `${ipStr(a.ip)} ${ipStr(lenMask(a.len))}`
const p6 = (a) => `${ip6Str(a.ip)}/${a.len}`

function switchportLines(i) {
  const { sw, ps } = i
  const out = []
  if (sw.encap) out.push('switchport trunk encapsulation ' + sw.encap)
  if (sw.access !== 1) out.push('switchport access vlan ' + sw.access)
  if (sw.native !== 1) out.push('switchport trunk native vlan ' + sw.native)
  if (sw.allowed) out.push('switchport trunk allowed vlan ' + (sw.allowed.length ? vlanStr(sw.allowed) : 'none'))
  if (sw.mode) out.push('switchport mode ' + sw.mode)
  if (sw.nonegotiate) out.push('switchport nonegotiate')
  if (sw.voice) out.push('switchport voice vlan ' + sw.voice)
  if (ps.on) out.push('switchport port-security')
  if (ps.max !== 1) out.push('switchport port-security maximum ' + ps.max)
  if (ps.violation !== 'shutdown') out.push('switchport port-security violation ' + ps.violation)
  if (ps.sticky) out.push('switchport port-security mac-address sticky')
  for (const m of ps.macs) out.push(`switchport port-security mac-address ${m.sticky ? 'sticky ' : ''}${m.mac}`)
  if (ps.aging) out.push('switchport port-security aging time ' + ps.aging)
  if (ps.agingType) out.push('switchport port-security aging type ' + ps.agingType)
  if (ps.agingStatic) out.push('switchport port-security aging static')
  return out
}

export function ifLines(i) {
  const out = []
  const l3 = !i.l2 && i.kind !== 'null'
  const add = (cond, text) => { if (cond) out.push(text) }
  add(i.desc, 'description ' + i.desc)
  add(i.dev.kind === 'l3switch' && l3 && (i.kind === 'phys' || i.kind === 'po'), 'no switchport')
  add(i.bandwidth, 'bandwidth ' + i.bandwidth)
  add(i.delay, 'delay ' + i.delay)
  add(i.mtu, 'mtu ' + i.mtu)
  add(i.encap && i.encap !== 'hdlc' && i.kind !== 'sub', 'encapsulation ' + i.encap)
  if (i.vid !== null) out.push(`encapsulation dot1Q ${i.vid}${i.native802 ? ' native' : ''}`)
  if (l3) {
    if (i.dhcp) out.push('ip address dhcp')
    else if (i.ip) out.push('ip address ' + maskText(i.ip), ...i.secondary.map((a) => `ip address ${maskText(a)} secondary`))
    else out.push('no ip address')
    add(i.ipMtu, 'ip mtu ' + i.ipMtu)
    for (const d of ['in', 'out']) add(i.acl[d], `ip access-group ${i.acl[d]} ${d}`)
    for (const h of i.helper) out.push('ip helper-address ' + ipStr(h))
    add(i.nat, 'ip nat ' + i.nat)
    for (const [as, e] of Object.entries(i.eigrp)) {
      add(e.hello, `ip hello-interval eigrp ${as} ${e.hello}`)
      add(e.hold, `ip hold-time eigrp ${as} ${e.hold}`)
      add(e.mode, `ip authentication mode eigrp ${as} md5`)
      add(e.chain, `ip authentication key-chain eigrp ${as} ${e.chain}`)
      for (const s of e.summaries ?? []) out.push(`ip summary-address eigrp ${as} ${ipStr(s.net)} ${ipStr(lenMask(s.len))}`)
    }
    add(i.rip.send, 'ip rip send version ' + i.rip.send)
    add(i.rip.recv, 'ip rip receive version ' + i.rip.recv)
    const o = i.ospf
    add(o.auth, 'ip ospf authentication' + (o.auth === 'simple' ? '' : ' ' + o.auth))
    add(o.key, 'ip ospf authentication-key ' + o.key)
    for (const [id, k] of Object.entries(o.md5)) out.push(`ip ospf message-digest-key ${id} md5 ${k}`)
    add(o.net, 'ip ospf network ' + o.net)
    add(o.hello !== null, 'ip ospf hello-interval ' + o.hello)
    add(o.dead !== null, 'ip ospf dead-interval ' + o.dead)
    add(o.prio !== null, 'ip ospf priority ' + o.prio)
    add(o.cost !== null, 'ip ospf cost ' + o.cost)
    add(o.mtuIgnore, 'ip ospf mtu-ignore')
    add(o.pid !== null, `ip ospf ${o.pid} area ${o.area}`)
    add(i.hsrpVersion === 2, 'standby version 2')
    for (const [id, g] of Object.entries(i.hsrp)) {
      const p = id === '0' ? 'standby' : 'standby ' + id
      add(g.on, g.ip === null ? `${p} ip` : `${p} ip ${ipStr(g.ip)}`)
      add(g.prio !== null && g.prio !== 100, `${p} priority ${g.prio}`)
      add(g.preempt, `${p} preempt${g.preemptDelay ? ' delay minimum ' + g.preemptDelay : ''}`)
      for (const t of g.track) out.push(`${p} track ${t.obj ?? t.ifc}${t.dec !== null ? (t.obj ? ' decrement ' : ' ') + t.dec : ''}`)
      for (const x of g.extra) out.push(`${p} ${x}`)
    }
    const v6 = i.ip6
    add(v6.ll !== null, `ipv6 address ${v6.ll !== null ? ip6Str(v6.ll) : ''} link-local`)
    for (const a of v6.addrs) out.push(`ipv6 address ${p6(a)}${a.eui ? ' eui-64' : ''}`)
    add(v6.autoconfig, 'ipv6 address autoconfig')
    add(v6.dhcp, 'ipv6 address dhcp')
    add(v6.enable, 'ipv6 enable')
    for (const d of ['in', 'out']) add(i.acl6[d], `ipv6 traffic-filter ${i.acl6[d]} ${d}`)
    add(v6.managed, 'ipv6 nd managed-config-flag')
    add(v6.other, 'ipv6 nd other-config-flag')
    add(v6.raSuppress, 'ipv6 nd ra suppress')
    add(v6.pool, 'ipv6 dhcp server ' + v6.pool)
    for (const n of i.rip6) out.push(`ipv6 rip ${n} enable`)
    for (const n of i.eigrp6) out.push('ipv6 eigrp ' + n)
    const s = i.ospf6
    add(s.net, 'ipv6 ospf network ' + s.net)
    add(s.hello !== null, 'ipv6 ospf hello-interval ' + s.hello)
    add(s.dead !== null, 'ipv6 ospf dead-interval ' + s.dead)
    add(s.prio !== null, 'ipv6 ospf priority ' + s.prio)
    add(s.cost !== null, 'ipv6 ospf cost ' + s.cost)
    add(s.pid !== null, `ipv6 ospf ${s.pid} area ${s.area}`)
    add(i.ppp.auth, 'ppp authentication ' + i.ppp.auth?.join(' '))
    add(i.ppp.papUser, `ppp pap sent-username ${i.ppp.papUser} password 0 ${i.ppp.papPass}`)
    add(i.ppp.chapHost, 'ppp chap hostname ' + i.ppp.chapHost)
    add(i.ppp.chapPass, 'ppp chap password 0 ' + i.ppp.chapPass)
    add(i.tun.src !== null, 'tunnel source ' + (typeof i.tun.src === 'number' ? ipStr(i.tun.src) : i.tun.src))
    add(i.tun.dst !== null, 'tunnel destination ' + (i.tun.dst !== null ? ipStr(i.tun.dst) : ''))
    add(i.tun.mode, 'tunnel mode ' + i.tun.mode)
    add(i.clock, 'clock rate ' + i.clock)
  } else if (i.l2) out.push(...switchportLines(i))
  if (i.l2 || i.kind === 'phys') {
    add(i.snoopTrust, 'ip dhcp snooping trust')
    const s = i.stp
    if (s.portfast !== null) out.push(s.portfast === false ? 'spanning-tree portfast disable' : 'spanning-tree portfast' + (s.portfast === 'trunk' ? ' trunk' : ''))
    if (s.bpduguard !== null) out.push('spanning-tree bpduguard ' + (s.bpduguard ? 'enable' : 'disable'))
    if (s.bpdufilter !== null) out.push('spanning-tree bpdufilter ' + (s.bpdufilter ? 'enable' : 'disable'))
    add(s.guard, 'spanning-tree guard ' + s.guard)
    add(s.cost !== null, 'spanning-tree cost ' + s.cost)
    add(s.prio !== null, 'spanning-tree port-priority ' + s.prio)
    for (const [v, c] of Object.entries(s.vlanCost)) out.push(`spanning-tree vlan ${v} cost ${c}`)
    for (const [v, c] of Object.entries(s.vlanPrio)) out.push(`spanning-tree vlan ${v} port-priority ${c}`)
    add(i.ch, `channel-group ${i.ch?.group} mode ${i.ch?.mode}`)
  }
  add(!i.cdp, 'no cdp enable')
  add(i.lldpTx === false, 'no lldp transmit')
  add(i.lldpRx === false, 'no lldp receive')
  out.push(...i.extra)
  add(i.duplex, 'duplex ' + i.duplex)
  add(i.speed, 'speed ' + i.speed)
  add(i.shutdown, 'shutdown')
  return out
}

const natural = (a, b) => {
  const x = a.num.split(/[/.]/).map(Number)
  const y = b.num.split(/[/.]/).map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1)
  return 0
}
const RANK = { lo: 0, tun: 1, po: 2, phys: 3, sub: 3, svi: 4 }
const TYPE_RANK = ['FastEthernet', 'Ethernet', 'GigabitEthernet', 'TenGigabitEthernet', 'Wireless', 'Serial']
export const sortIfs = (dev) => [...dev.ifs.values()].filter((i) => i.kind !== 'null').sort((a, b) => RANK[a.kind] - RANK[b.kind] || TYPE_RANK.indexOf(a.type) - TYPE_RANK.indexOf(b.type) || natural(a, b))

function routerLines(p) {
  const out = []
  const add = (cond, text) => { if (cond) out.push(text) }
  add(p.type === 'rip' && p.version, 'version ' + p.version)
  if (p.rid !== null) out.push((p.type === 'eigrp' || p.type === 'eigrp6' ? 'eigrp router-id ' : 'router-id ') + ipStr(p.rid))
  add(p.refBw !== 100, 'auto-cost reference-bandwidth ' + p.refBw)
  for (const [a, c] of [...p.areas].sort((x, y) => x[0] - y[0])) {
    add(c.auth, `area ${a} authentication${c.auth === 'message-digest' ? ' message-digest' : ''}`)
    add(c.type, `area ${a} ${c.type}${c.noSummary ? ' no-summary' : ''}`)
    add(c.defCost, `area ${a} default-cost ${c.defCost}`)
    for (const r of c.ranges) out.push(`area ${a} range ${typeof r.net === 'bigint' ? `${ip6Str(r.net)}/${r.len}` : `${ipStr(r.net)} ${ipStr(lenMask(r.len))}`}${r.hide ? ' not-advertise' : ''}`)
  }
  add(p.variance, 'variance ' + p.variance)
  add(p.k, 'metric weights ' + p.k)
  for (const r of p.redist) {
    const m = r.metric === null || r.metric === undefined ? '' : ' metric ' + (Array.isArray(r.metric) ? r.metric.join(' ') : r.metric)
    out.push(`redistribute ${r.proto}${r.id ? ' ' + r.id : ''}${m}${r.metricType ? ' metric-type ' + r.metricType : ''}${r.subnets ? ' subnets' : ''}${r.map ? ' route-map ' + r.map : ''}`)
  }
  add(p.passiveDefault, 'passive-interface default')
  for (const n of p.passiveDefault ? p.active : p.passive) out.push((p.passiveDefault ? 'no ' : '') + 'passive-interface ' + n)
  for (const n of p.nets) {
    if (p.type === 'ospf') out.push(`network ${ipStr(n.ip)} ${ipStr(n.wild)} area ${n.area}`)
    else if (p.type === 'eigrp') out.push(`network ${ipStr(n.ip)}${n.wild === null ? '' : ' ' + ipStr(n.wild)}`)
    else out.push('network ' + ipStr(n))
  }
  if (p.defMetric) out.push('default-metric ' + (Array.isArray(p.defMetric) ? p.defMetric.join(' ') : p.defMetric))
  if (p.defOrig) out.push(`default-information originate${p.defOrig.always ? ' always' : ''}${p.defOrig.metric ? ' metric ' + p.defOrig.metric : ''}${p.defOrig.metricType ? ' metric-type ' + p.defOrig.metricType : ''}`)
  add(p.distance, 'distance ' + p.distance)
  add(p.type === 'rip' && p.autoSummary === false, 'no auto-summary')
  add(p.type === 'eigrp' && p.autoSummary, 'auto-summary')
  out.push(...p.extra)
  add(p.shutdown, 'shutdown')
  return out
}
const ROUTER_HEAD = { ospf: (p) => `router ospf ${p.id}`, eigrp: (p) => `router eigrp ${p.id}`, rip: () => 'router rip', ospf6: (p) => `ipv6 router ospf ${p.id}`, eigrp6: (p) => `ipv6 router eigrp ${p.id}`, rip6: (p) => `ipv6 router rip ${p.id}` }

export function lineLines(l, vty) {
  const out = []
  if (l.exec) out.push(`exec-timeout ${l.exec.join(' ')}`)
  if (l.privilege !== null) out.push('privilege level ' + l.privilege)
  if (l.password) out.push('password ' + pwText(l.password))
  if (l.aclIn) out.push(`access-class ${l.aclIn} in`)
  if (l.aclOut) out.push(`access-class ${l.aclOut} out`)
  if (l.sync) out.push('logging synchronous')
  if (l.login === 'local') out.push('login local')
  else if (l.login === 'line') out.push('login')
  else if (l.login === 'none' && vty) out.push('no login')
  if (l.transport) out.push('transport input ' + l.transport.join(' '))
  out.push(...l.extra)
  return out
}

const natRule = (r) => `ip nat inside source list ${r.acl} ${r.pool ? 'pool ' + r.pool : 'interface ' + r.ifc}${r.overload ? ' overload' : ''}`
const natStatic = (s) => `ip nat inside source static ${s.proto ? `${s.proto} ${ipStr(s.il)} ${s.ilp} ${s.ifc ? 'interface ' + s.ifc : ipStr(s.ig)} ${s.igp}` : `${ipStr(s.il)} ${ipStr(s.ig)}`}`
export function staticText(s) {
  const six = typeof s.net === 'bigint'
  return `${six ? 'ipv6' : 'ip'} route ${six ? `${ip6Str(s.net)}/${s.len}` : `${ipStr(s.net)} ${ipStr(lenMask(s.len))}`}${s.ifc ? ' ' + s.ifc : ''}${s.nh !== null ? ' ' + addrStr(s.nh) : ''}${s.ad !== 1 ? ' ' + s.ad : ''}${s.name ? ' name ' + s.name : ''}`
}
const globalFirst = /^(aaa|ip cef|no ip cef|boot|license|clock timezone|logging buffered|security|login block|login on|login quiet)/

// -> [{ h: header or null, body: [lines] }]; `all` also lists VLANs that real switches keep in vlan.dat.
export function sections(dev, all = false) {
  if (isHost(dev)) return [{ h: null, body: hostLines(dev) }]
  const out = []
  const glob = (...l) => { const body = l.flat().filter(Boolean); if (body.length) out.push({ h: null, body }) }
  const block = (h, body) => out.push({ h, body })
  glob('version 15.4', 'no service timestamps log datetime msec', 'no service timestamps debug datetime msec', `${dev.encrypt ? '' : 'no '}service password-encryption`)
  glob('hostname ' + dev.hostname)
  glob(dev.enableSecret && `enable secret ${dev.enableSecret.startsWith('$1$') ? 5 : 9} ${dev.enableSecret}`, dev.enablePw && 'enable password ' + pwText(dev.enablePw))
  glob(dev.aaa && 'aaa new-model', dev.extra.filter((l) => globalFirst.test(l)))
  glob(!dev.dhcp.on && 'no service dhcp', dev.dhcp.excluded.map((x) => `ip dhcp excluded-address ${ipStr(x.from)}${x.to !== x.from ? ' ' + ipStr(x.to) : ''}`))
  for (const p of dev.dhcp.pools.values()) {
    block('ip dhcp pool ' + p.name, [
      p.net !== null && p.host === null && `network ${ipStr(p.net)} ${ipStr(lenMask(p.len))}`, p.host !== null && `host ${ipStr(p.host)} ${ipStr(lenMask(p.len))}`, p.mac && 'hardware-address ' + p.mac,
      p.gws.length && 'default-router ' + p.gws.map(ipStr).join(' '), p.dnss.length && 'dns-server ' + p.dnss.map(ipStr).join(' '), p.domain && 'domain-name ' + p.domain, ...p.extra,
    ].filter(Boolean))
  }
  glob(dev.snoop.on && 'ip dhcp snooping', dev.snoop.vlans.size && 'ip dhcp snooping vlan ' + vlanStr(dev.snoop.vlans), !dev.snoop.option82 && 'no ip dhcp snooping information option')
  glob(dev.kind === 'l3switch' && dev.ipRouting && 'ip routing', dev.kind === 'router' && !dev.ipRouting && 'no ip routing', dev.ip6Routing && 'ipv6 unicast-routing')
  for (const p of dev.dhcp6.values()) block('ipv6 dhcp pool ' + p.name, [p.prefix && 'address prefix ' + p6(p.prefix), ...p.dnss.map((d) => 'dns-server ' + ip6Str(d)), p.domain && 'domain-name ' + p.domain, ...p.extra].filter(Boolean))
  glob([...dev.users.values()].map((u) => `username ${u.name}${u.priv !== null ? ' privilege ' + u.priv : ''}${u.hash ? ` secret ${u.hash.startsWith('$1$') ? 5 : 9} ${u.hash}` : u.pw !== null ? (u.enc ? ` password 7 ${type7(u.pw)}` : ` password 0 ${u.pw}`) : ''}`))
  glob(dev.sshVersion && 'ip ssh version ' + dev.sshVersion, dev.sshExtra)
  glob(!dev.domainLookup && 'no ip domain-lookup', dev.domainName && 'ip domain-name ' + dev.domainName)
  for (const [n, t] of dev.tracks) glob(`track ${n} interface ${t.ifc} ${t.what}`)
  if (dev.kind !== 'router') {
    const v = dev.vtp
    glob(v.domain && 'vtp domain ' + v.domain, v.mode !== 'server' && 'vtp mode ' + v.mode, v.password && 'vtp password ' + v.password, v.version !== 1 && 'vtp version ' + v.version)
    glob('spanning-tree mode ' + dev.stp.mode, dev.stp.portfast && 'spanning-tree portfast default', dev.stp.bpduguard && 'spanning-tree portfast bpduguard default', [...dev.stp.off].map((x) => 'no spanning-tree vlan ' + x), prioLines(dev))
    if (all || v.mode !== 'client') for (const [id, x] of [...dev.vlans].sort((a, b) => a[0] - b[0])) if (id !== 1 && !(id >= 1002 && id <= 1005)) block('vlan ' + id, [x.name !== defaultVlanName(id) && 'name ' + x.name, x.shutdown && 'shutdown'].filter(Boolean))
  }
  for (const b of dev.blocks.values()) if (!b.late) block(b.h, b.body)
  for (const i of sortIfs(dev)) block('interface ' + i.name, ifLines(i))
  for (const p of dev.routers.values()) block(ROUTER_HEAD[p.type](p), routerLines(p))
  const n = dev.nat
  glob([...n.pools.values()].map((p) => `ip nat pool ${p.name} ${ipStr(p.start)} ${ipStr(p.end)} netmask ${ipStr(lenMask(p.len))}`), n.rules.map(natRule), n.statics.map(natStatic))
  glob(dev.defaultGw !== null && 'ip default-gateway ' + ipStr(dev.defaultGw), dev.statics.map(staticText))
  for (const a of dev.acls.values()) {
    if (/^\d+$/.test(a.name)) glob(a.entries.map((e) => `access-list ${a.name} ${aceText(e)}`))
    else block(`ip access-list ${a.type === 'std' ? 'standard' : 'extended'} ${a.name}`, a.entries.map(aceText))
  }
  glob(dev.statics6.map(staticText))
  for (const a of dev.acls6.values()) block('ipv6 access-list ' + a.name, a.entries.map(aceText))
  for (const b of dev.blocks.values()) if (b.late) block(b.h, b.body)
  glob(!dev.cdp && 'no cdp run', dev.lldp && 'lldp run', dev.extra.filter((l) => !globalFirst.test(l)))
  for (const [k, t] of Object.entries(dev.banners)) glob(`banner ${k} ^C${t}^C`)
  block('line con 0', lineLines(dev.lines.con[0], false))
  block('line aux 0', lineLines(dev.lines.aux[0], false))
  for (const [from, to] of [[0, Math.min(4, dev.vtyCount - 1)], [5, dev.vtyCount - 1]]) {
    for (let a = from; a <= to;) {
      const text = lineLines(dev.lines.vty[a], true)
      let b = a
      while (b < to && lineLines(dev.lines.vty[b + 1], true).join('\n') === text.join('\n')) b++
      block(a === b ? `line vty ${a}` : `line vty ${a} ${b}`, text)
      a = b + 1
    }
  }
  if (dev.confreg !== '0x2102') glob('config-register ' + dev.confreg)
  return out
}
export const defaultVlanName = (id) => 'VLAN' + String(id).padStart(4, '0')
function prioLines(dev) {
  const by = new Map()
  for (const [v, p] of Object.entries(dev.stp.prio)) by.set(p, [...(by.get(p) ?? []), +v])
  return [...by].map(([p, vs]) => `spanning-tree vlan ${vlanStr(vs)} priority ${p}`)
}

export function renderConfig(dev) {
  if (isHost(dev)) return hostLines(dev).join('\n')
  const out = ['!']
  for (const s of sections(dev)) {
    // config-register is not part of the IOS text, but it must survive in checks.
    if (s.body[0]?.startsWith('config-register')) continue
    if (s.h) out.push(s.h, ...s.body.map((l) => ' ' + l))
    else out.push(...s.body)
    out.push('!')
  }
  out.push('end')
  return out.join('\n')
}

export function hostLines(dev) {
  const i = [...dev.ifs.values()][0]
  const out = []
  if (i.dhcp) out.push('ip dhcp')
  else if (i.ip) out.push(`ip ${maskText(i.ip)}${i.gw !== null ? ' ' + ipStr(i.gw) : ''}`)
  if (dev.dns !== null) out.push('dns ' + dev.dns)
  if (i.ip6.autoconfig) out.push('ipv6 auto')
  else if (i.ip6.dhcp) out.push('ipv6 dhcp')
  for (const a of i.ip6.addrs) out.push(`ipv6 ${p6(a)}${i.gw6 ? ' ' + ip6Str(i.gw6) : ''}`)
  for (const s of dev.services) out.push(`service ${s} on`)
  if (dev.kind === 'server') {
    out.push('dhcp ' + (dev.dhcpd.on ? 'on' : 'off'))
    for (const p of dev.dhcpd.pools.values()) out.push(poolText(p))
  }
  return out
}
export const poolText = (p) => `dhcp pool ${p.name} gateway ${p.gw === null ? '0.0.0.0' : ipStr(p.gw)} dns ${p.dns === null ? '0.0.0.0' : ipStr(p.dns)} start ${ipStr(p.start)} mask ${ipStr(lenMask(p.len))} max ${p.max}`
