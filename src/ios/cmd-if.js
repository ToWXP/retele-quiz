// Interface configuration mode.
import { cmd } from './grammar.js'
import { ipStr, ip6Str, lenMask, maskLen, netOf, isLinkLocal, inNet, pfx } from './ip.js'
import { untype7 } from './crypt.js'
import { shortIf } from './grammar.js'
import { store, getIf, addVlan, overlaps, router } from './cmd-base.js'
import { protocolFault, linkFault } from './l2.js'

const openIfs = (c, names, range) => {
  const ifs = names.map((n) => getIf(c.dev, n))
  c.go('if', { ifs, range })
}
cmd('config', 'interface <i:if>', (c, a) => {
  const { dev } = c
  if (!c.no) return openIfs(c, [a.i], false)
  const i = dev.ifs.get(a.i)
  if (!i) return
  if (i.kind === 'phys' || a.i === 'Vlan1') return c.err('% Removal of physical interfaces is not permitted')
  dev.ifs.delete(a.i)
  if (i.kind === 'po') for (const m of dev.ifs.values()) if (m.ch?.group === +i.num) Object.assign(m, { ch: null, shutdown: true })
})
cmd('config', 'interface range <ifs:ifr>', (c, a) => openIfs(c, a.ifs, true), { no: false })

const each = (pattern, fn, opts) => cmd('if', pattern, (c, a) => {
  for (const i of c.ctx.ifs) {
    fn(i, a, c)
    if (!c.ok) return
  }
}, opts)
const val = (c, v) => (c.no ? null : v)

/* ── generic ── */
each('description ~ <d:line>', (i, a, c) => { i.desc = c.no ? '' : a.d })
each('shutdown', (i, a, c) => {
  const was = i.shutdown
  i.shutdown = !c.no
  if (c.no) i.err = null
  else {
    i.err = null
    i.ps.learned = []
  }
  if (c.boot || was === i.shutdown) return
  if (i.shutdown) return c.say(`%LINK-5-CHANGED: Interface ${i.name}, changed state to administratively down`)
  const phys = i.kind === 'phys' ? i.link && !linkFault(i) : true
  c.say(`%LINK-5-CHANGED: Interface ${i.name}, changed state to ${phys ? 'up' : 'down'}`)
  if (phys && i.kind === 'phys' && !protocolFault(i)) c.say(`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${i.name}, changed state to up`)
})
each('speed ~ s=(10|100|1000|10000|auto)', (i, a, c) => {
  if (i.type === 'Serial') return c.err("% Invalid input detected at '^' marker.")
  if (!c.no && a.s !== 'auto' && +a.s > { FastEthernet: 100, Ethernet: 10, GigabitEthernet: 1000 }[i.type]) return c.err(`% Speed ${a.s} is not supported on ${i.name}.`)
  i.speed = c.no || a.s === 'auto' ? null : +a.s
})
each('duplex ~ d=(auto|full|half)', (i, a, c) => { i.duplex = c.no || a.d === 'auto' ? null : a.d })
each('bandwidth ~ <b:1-10000000>', (i, a, c) => { i.bandwidth = val(c, a.b) })
each('delay ~ <d:1-16777215>', (i, a, c) => { i.delay = val(c, a.d) })
each('ip mtu ~ <m:68-1500>', (i, a, c) => { i.ipMtu = c.no || a.m === 1500 ? null : a.m })
each('mtu ~ <m:64-18000>', (i, a, c) => { i.mtu = c.no || a.m === 1500 ? null : a.m })
each('clock rate ~ <r:300-8000000>', (i, a, c) => {
  if (i.type !== 'Serial') return c.err('% Clock rate can be set only on serial interfaces.')
  i.clock = val(c, a.r)
}, { on: 'r' })
each('cdp enable', (i, a, c) => { i.cdp = !c.no })
each('lldp d=(transmit|receive)', (i, a, c) => { i[a.d === 'transmit' ? 'lldpTx' : 'lldpRx'] = !c.no })

/* ── encapsulation, PPP ── */
each('encapsulation ~ e=(hdlc|ppp|frame-relay)', (i, a, c) => {
  if (i.type !== 'Serial' || i.kind === 'sub') return c.err('% Encapsulation is valid only on serial interfaces.')
  i.encap = c.no || a.e === 'hdlc' ? null : a.e
}, { on: 'r' })
each('encapsulation dot1Q <v:1-4094> [native]', (i, a, c) => {
  if (i.kind !== 'sub') return c.err('% Encapsulation dot1Q is valid only on subinterfaces.')
  if (c.no) return void Object.assign(i, { vid: null, native802: false, ip: null, secondary: [] })
  const twin = [...i.dev.ifs.values()].find((x) => x !== i && x.parent === i.parent && x.vid === a.v)
  if (twin) return c.err(`%Configuration of multiple subinterfaces of the same main\ninterface with the same VID (${a.v}) is not permitted.\nThis VID is already configured on ${twin.name}.`)
  Object.assign(i, { vid: a.v, native802: !!a.native })
}, { on: 'r' })
each('ppp authentication ~ <m1:word> [<m2:word>]', (i, a, c) => {
  const list = [a.m1, a.m2].filter(Boolean)
  if (!c.no && list.some((m) => m !== 'pap' && m !== 'chap')) return c.err('% PPP authentication must be chap or pap.')
  i.ppp.auth = val(c, list)
}, { on: 'r' })
const plain = (a) => (a['7'] ? untype7(a.p) ?? a.p : a.p)
each('ppp pap sent-username ~ <u:word> password [(0|7)] <p:word>', (i, a, c) => { Object.assign(i.ppp, { papUser: val(c, a.u), papPass: val(c, c.no ? null : plain(a)) }) }, { on: 'r' })
each('ppp chap hostname ~ <h:word>', (i, a, c) => { i.ppp.chapHost = val(c, a.h) }, { on: 'r' })
each('ppp chap password ~ [(0|7)] <p:word>', (i, a, c) => { i.ppp.chapPass = val(c, c.no ? null : plain(a)) }, { on: 'r' })
store('if', 'ppp (multilink ~ [<x:line>]|quality <n:1-100>|accm <x:word>)', { on: 'r' })

/* ── IPv4 ── */
const l3 = (i, c) => {
  if (i.l2) c.err('% IP addresses may not be configured on L2 links.')
  else if (i.kind === 'sub' && i.vid === null) c.err('% Configuring IP routing on a LAN subinterface is only allowed if that\nsubinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q,\nor ISL vLAN.')
  return c.ok
}
each('ip address ~ [(dhcp|<ip:ip> <m:mask> [secondary])]', (i, a, c) => {
  if (c.no) {
    if (a.secondary) i.secondary = i.secondary.filter((x) => x.ip !== a.ip)
    else Object.assign(i, { ip: null, secondary: [], dhcp: false })
    return
  }
  if (a.ip === undefined && !a.dhcp) return c.err('% Incomplete command.')
  if (!l3(i, c)) return
  if (a.dhcp) return void Object.assign(i, { dhcp: true, dhcpSeq: ++c.net.seq, ip: null, secondary: [] })
  const len = maskLen(a.m)
  if (len < 1) return c.err(`Bad mask 0x${a.m.toString(16).toUpperCase().padStart(8, '0')} for address ${ipStr(a.ip)}`)
  const host = (a.ip & ~lenMask(len)) >>> 0
  if (a.ip >= 0xe0000000 || a.ip >>> 24 === 0 || a.ip >>> 24 === 127) return c.err(`Not a valid host address - ${ipStr(a.ip)}`)
  if (len < 31 && (host === 0 || host === ~lenMask(len) >>> 0)) return c.err(`Bad mask /${len} for address ${ipStr(a.ip)}`)
  const other = overlaps(i.dev, i, a.ip, len)
  if (other) return c.err(`% ${ipStr(netOf(a.ip, len))} overlaps with ${other.name}`)
  if (a.secondary) {
    if (!i.ip) return c.err('% A primary IP address must be configured first.')
    if (!i.secondary.some((x) => x.ip === a.ip)) i.secondary.push({ ip: a.ip, len })
  } else Object.assign(i, { ip: { ip: a.ip, len }, dhcp: false })
})
each('ip helper-address ~ [<h:ip>]', (i, a, c) => {
  if (c.no) i.helper = i.helper.filter((x) => a.h !== undefined && x !== a.h)
  else if (a.h === undefined) c.err('% Incomplete command.')
  else if (!i.helper.includes(a.h)) i.helper.push(a.h)
}, { on: 'rm' })
each('ip access-group ~ <n:acl> d=(in|out)', (i, a, c) => {
  if (!c.no) i.acl[a.d] = a.n
  else if (a.d) i.acl[a.d] = null
  else i.acl = { in: null, out: null }
})
each('ip nat d=(inside|outside)', (i, a, c) => { if (!c.no) i.nat = a.d; else if (i.nat === a.d) i.nat = null }, { on: 'rm' })
store('if', 'ip (proxy-arp|redirects|unreachables|split-horizon ~ [eigrp <n:1-65535>]|route-cache ~ [(cef|flow|policy|same-interface)]|mroute-cache|mask-reply)', { neg: true })
store('if', 'ip (tcp adjust-mss <n:500-1460>|virtual-reassembly|directed-broadcast|verify <x:line>|policy route-map <m:word>|inspect <x:line>|ips <x:line>|pim <x:line>|igmp <x:line>|flow <x:line>|arp inspection (trust|limit <x:line>)|dhcp relay <x:line>|dhcp client <x:line>|verify source ~ [<y:line>]|bandwidth-percent <x:line>)')
store('if', 'ip unnumbered <i:if>', { key: 2 })
store('if', '(crypto (map <m:word>|ipsec <x:line>)|service-policy <x:line>|zone-member security <z:word>|media-type <x:word>|storm-control <x:line>|mls <x:line>|arp <x:line>|load-interval <n:30-600>|hold-queue <x:line>|carrier-delay <x:line>|dialer <x:line>|dialer-group <n:1-10>|peer <x:line>|fair-queue|tx-ring-limit <n:1-32767>|authentication <x:line>|dot1x <x:line>|switchport block (unicast|multicast)|switchport protected|udld port ~ [aggressive]|mdix auto|power inline <x:line>|priority-queue out|max-reserved-bandwidth <n:1-100>|physical-layer <x:word>)')
store('if', 'keepalive ~ [<n:0-32767>]', { neg: true })

/* ── EIGRP, RIP and OSPF per interface ── */
const eig = (i, as) => (i.eigrp[as] ??= { summaries: [] })
each('ip hello-interval eigrp <as:1-65535> ~ <s:1-65535>', (i, a, c) => { eig(i, a.as).hello = val(c, a.s) }, { on: 'rm' })
each('ip hold-time eigrp <as:1-65535> ~ <s:1-65535>', (i, a, c) => { eig(i, a.as).hold = val(c, a.s) }, { on: 'rm' })
const eigAuth = (i, as) => {
  const e = eig(i, as)
  const keys = i.dev.blocks.get('key chain ' + e.chain)?.body.filter((l) => /key-string/.test(l)).map((l) => l.trim()).join() ?? ''
  e.auth = e.mode ? `md5:${keys}` : ''
}
each('ip authentication mode eigrp <as:1-65535> ~ md5', (i, a, c) => { eig(i, a.as).mode = !c.no; eigAuth(i, a.as) }, { on: 'rm' })
each('ip authentication key-chain eigrp <as:1-65535> ~ <k:word>', (i, a, c) => { eig(i, a.as).chain = val(c, a.k); eigAuth(i, a.as) }, { on: 'rm' })
each('ip summary-address eigrp <as:1-65535> <n:ip> <m:mask> [<ad:1-255>]', (i, a, c) => {
  const len = maskLen(a.m)
  if (len < 0) return c.err('% Invalid mask')
  const e = eig(i, a.as)
  e.summaries = e.summaries.filter((s) => s.net !== netOf(a.n, len) || s.len !== len)
  if (!c.no) e.summaries.push({ net: netOf(a.n, len), len })
}, { on: 'rm' })
each('ip rip d=(send|receive) version ~ [1] [2]', (i, a, c) => { i.rip[a.d === 'send' ? 'send' : 'recv'] = c.no || (a['1'] && a['2']) ? null : a['1'] ? 1 : 2 }, { on: 'rm' })

const ospfCommon = (p, key) => {
  each(`${p} cost ~ <n:1-65535>`, (i, a, c) => { i[key].cost = val(c, a.n) }, { on: 'rm' })
  each(`${p} hello-interval ~ <n:1-65535>`, (i, a, c) => { i[key].hello = val(c, a.n) }, { on: 'rm' })
  each(`${p} dead-interval ~ <n:1-65535>`, (i, a, c) => { i[key].dead = val(c, a.n) }, { on: 'rm' })
  each(`${p} priority ~ <n:0-255>`, (i, a, c) => { i[key].prio = c.no || a.n === 1 ? null : a.n }, { on: 'rm' })
  each(`${p} network ~ t=(broadcast|non-broadcast|point-to-point|point-to-multipoint)`, (i, a, c) => { i[key].net = val(c, a.t) }, { on: 'rm' })
  each(`${p} <pid:1-65535> area ~ <area:area>`, (i, a, c) => {
    const six = key === 'ospf6'
    if (i.l2) return c.err('% OSPF is not allowed on a switchport.')
    if (c.no) return void Object.assign(i[key], { pid: null, area: null })
    if (!six && !i.dev.ipRouting) return c.err('% IP routing not enabled')
    if (six && !i.dev.ip6Routing) return c.err('% IPv6 routing not enabled')
    router({ dev: i.dev }, key, a.pid)
    Object.assign(i[key], { pid: a.pid, area: a.area })
    if (six) i.ip6.enable ||= false
  }, { on: 'rm' })
}
ospfCommon('ip ospf', 'ospf')
ospfCommon('ipv6 ospf', 'ospf6')
each('ip ospf mtu-ignore', (i, a, c) => { i.ospf.mtuIgnore = !c.no }, { on: 'rm' })
each('ip ospf authentication ~ [t=(message-digest|null)]', (i, a, c) => { i.ospf.auth = val(c, a.t || 'simple') }, { on: 'rm' })
each('ip ospf authentication-key ~ [(0|7)] <k:word>', (i, a, c) => { i.ospf.key = val(c, a.k) }, { on: 'rm' })
each('ip ospf message-digest-key <id:1-255> ~ md5 [(0|7)] <k:word>', (i, a, c) => {
  if (c.no) delete i.ospf.md5[a.id]
  else i.ospf.md5[a.id] = a['7'] ? untype7(a.k) ?? a.k : a.k
}, { on: 'rm' })
store('if', 'ip ospf (retransmit-interval|transmit-delay|bfd|demand-circuit|database-filter) ~ [<x:line>]', { key: 3, on: 'rm' })

/* ── IPv6 ── */
each('ipv6 enable', (i, a, c) => { i.ip6.enable = !c.no })
each('ipv6 address ~ [(<ll:ip6> link-local|<p:ip6p> [(eui-64|anycast)]|autoconfig ~ [default]|dhcp)]', (i, a, c) => {
  const v = i.ip6
  if (!c.no && !l3(i, c)) return
  if (a.ll !== undefined) {
    if (!isLinkLocal(a.ll)) return c.err(`% Invalid link-local address ${ip6Str(a.ll)}`)
    v.ll = val(c, a.ll)
  } else if (a.p) {
    if (isLinkLocal(a.p.ip)) return c.err('% Use "ipv6 address X:X:X:X::X link-local" for link-local addresses')
    v.addrs = v.addrs.filter((x) => x.ip !== a.p.ip || x.len !== a.p.len)
    if (c.no) return
    const other = [...i.dev.ifs.values()].find((x) => x !== i && x.ip6.addrs.some((y) => inNet(y.ip, a.p.ip, Math.min(y.len, a.p.len))))
    if (other) return c.err(`%${i.name}: Error: ${pfx(netOf(a.p.ip, a.p.len), a.p.len)} is overlapping with ${pfx(netOf(a.p.ip, a.p.len), a.p.len)} on ${other.name}`)
    v.addrs.push({ ip: a['eui-64'] ? netOf(a.p.ip, a.p.len) : a.p.ip, len: a.p.len, eui: !!a['eui-64'] })
  } else if (a.autoconfig) v.autoconfig = !c.no
  else if (a.dhcp) v.dhcp = !c.no
  else if (c.no) Object.assign(v, { ll: null, addrs: [], autoconfig: false, dhcp: false })
  else c.err('% Incomplete command.')
})
each('ipv6 nd managed-config-flag', (i, a, c) => { i.ip6.managed = !c.no }, { on: 'rm' })
each('ipv6 nd other-config-flag', (i, a, c) => { i.ip6.other = !c.no }, { on: 'rm' })
each('ipv6 nd (ra suppress ~ [all]|suppress-ra)', (i, a, c) => { i.ip6.raSuppress = !c.no }, { on: 'rm' })
store('if', 'ipv6 nd (prefix|ra|reachable-time|router-preference|ns-interval|dad|raguard) ~ <x:line>')
each('ipv6 dhcp server ~ [<p:word>] [rapid-commit]', (i, a, c) => {
  if (!c.no && !a.p) return c.err('% Incomplete command.')
  i.ip6.pool = val(c, a.p)
}, { on: 'rm' })
store('if', 'ipv6 (dhcp (relay destination <d:ip6>|client <x:line>|guard <x:line>)|mtu <n:1280-9216>|unnumbered <i:if>|verify <x:line>|inspect <x:line>|pim|redirects|unreachables)')
each('ipv6 traffic-filter ~ <n:word> d=(in|out)', (i, a, c) => {
  if (!c.no) i.acl6[a.d] = a.n
  else if (a.d) i.acl6[a.d] = null
  else i.acl6 = { in: null, out: null }
})
each('ipv6 rip <n:word> enable', (i, a, c) => {
  if (c.no) return void i.rip6.delete(a.n)
  router({ dev: i.dev }, 'rip6', a.n)
  i.rip6.add(a.n)
}, { on: 'rm' })
each('ipv6 eigrp <as:1-65535>', (i, a, c) => {
  if (c.no) return void i.eigrp6.delete(a.as)
  router({ dev: i.dev }, 'eigrp6', a.as)
  i.eigrp6.add(a.as)
}, { on: 'rm' })
store('if', 'ipv6 (hello-interval|hold-time|summary-address|authentication) ~ <x:line>', { on: 'rm' })

/* ── HSRP ── */
const grp = (i, a) => (i.hsrp[a.g ?? 0] ??= { on: false, ip: null, prio: null, preempt: false, preemptDelay: null, track: [], extra: [] })
const hs = (pattern, fn) => each(`standby [<g:0-4095>] ${pattern}`, (i, a, c) => {
  if (i.l2) return c.err('% HSRP is valid only on routed interfaces.')
  if ((a.g ?? 0) > 255 && i.hsrpVersion === 1) return c.err('% Group number out of range for HSRP version 1 (0-255)')
  fn(grp(i, a), a, c, i)
  const g = i.hsrp[a.g ?? 0]
  if (c.no && !g.on && g.prio === null && !g.preempt && !g.track.length && !g.extra.length) delete i.hsrp[a.g ?? 0]
}, { on: 'rm' })
hs('ip ~ [<ip:ip>]', (g, a, c, i) => {
  if (!c.no && a.ip !== undefined && i.ip && a.ip === i.ip.ip) return c.err('% Warning: address is already used on this interface')
  if (!c.no && a.ip !== undefined && i.ip && !inNet(a.ip, i.ip.ip, i.ip.len)) return c.err('% Warning: address is not within a subnet on this interface')
  Object.assign(g, { on: !c.no, ip: c.no ? null : a.ip ?? g.ip })
})
hs('priority ~ <p:0-255>', (g, a, c) => { g.prio = c.no || a.p === 100 ? null : a.p })
hs('preempt ~ [delay minimum <d:0-3600>]', (g, a, c) => { Object.assign(g, { preempt: !c.no, preemptDelay: val(c, a.d ?? null) }) })
hs('track ~ (<i:if> [<d:1-255>]|<o:1-1000> [decrement <d:1-255>])', (g, a, c) => {
  g.track = g.track.filter((t) => c.no && a.i === undefined && a.o === undefined ? false : t.ifc !== (a.i ?? null) || t.obj !== (a.o ?? null))
  if (!c.no) g.track.push({ ifc: a.i ?? null, obj: a.o ?? null, dec: a.d ?? null })
})
for (const [p, k] of [['timers', 1], ['authentication', 1], ['name', 1]]) {
  hs(`${p} ~ <x:line>`, (g, a, c) => {
    g.extra = g.extra.filter((l) => l.split(' ', k)[0] !== p)
    if (!c.no) g.extra.push(`${p} ${a.x}`)
  })
}
each('standby version ~ v=(1|2)', (i, a, c) => { i.hsrpVersion = c.no ? 1 : +a.v }, { on: 'rm' })

/* ── tunnels ── */
const tun = (pattern, fn) => each(pattern, (i, a, c) => (i.kind === 'tun' ? fn(i.tun, a, c) : c.err('% Tunnel commands are valid only on tunnel interfaces.')), { on: 'r' })
tun('tunnel source ~ (<ip:ip>|<i:if>)', (t, a, c) => { t.src = val(c, a.ip ?? a.i) })
tun('tunnel destination ~ <ip:ip>', (t, a, c) => { t.dst = val(c, a.ip) })
tun('tunnel mode ~ m=(gre ip|gre multipoint|ipip|ipv6ip|ipsec ipv4)', (t, a, c) => { t.mode = c.no || a.m === 'gre ip' ? null : a.m })
store('if', 'tunnel (protection|key|path-mtu-discovery|ttl) ~ [<x:line>]', { on: 'r' })

/* ── switchport ── */
const members = (po) => [...po.dev.ifs.values()].filter((m) => m.ch?.group === +po.num)
const poOf = (i) => (i.ch ? i.dev.ifs.get('Port-channel' + i.ch.group) : null)
// A setting typed on the port-channel goes to its members; typed on the members it reaches a
// port-channel that nobody configured by hand.
const sw = (pattern, fn, opts = {}) => each(pattern, (i, a, c) => {
  if (!i.l2) return c.err(`Command rejected: ${shortIf(i.name)} not a switching port.`)
  fn(i, a, c)
  if (!c.ok || opts.own) return
  if (i.kind === 'po') {
    i.inherit = false
    for (const m of members(i)) fn(m, a, c, true)
  } else if (poOf(i)?.inherit) fn(poOf(i), a, c, true)
}, { on: opts.on ?? 'sm' })
each('switchport', (i, a, c) => {
  if (i.kind !== 'phys' && i.kind !== 'po') return c.err(`% Command rejected: ${shortIf(i.name)} not a switching port.`)
  if (i.l2 === !c.no) return
  if (poOf(i)) return c.err(`Command rejected: ${i.name} is a member of a port-channel.`)
  i.l2 = !c.no
  if (i.l2) Object.assign(i, { ip: null, secondary: [], dhcp: false, hsrp: {}, helper: [] })
  if (i.kind === 'po') i.inherit = false
}, { on: 'm' })
sw('switchport mode ~ m=(access|trunk|dynamic auto|dynamic desirable)', (i, a, c) => {
  if (i.ps.on && !c.no && a.m.startsWith('dynamic')) return c.err(`Command rejected: ${i.name} is a secure port.`)
  i.sw.mode = c.no || a.m === 'dynamic auto' ? null : a.m
})
sw('switchport access vlan ~ <v:1-4094>', (i, a, c, quiet) => {
  i.sw.access = c.no ? 1 : a.v
  if (c.no || i.dev.vlans.has(a.v)) return
  if (!quiet && !c.boot) c.say(`% Access VLAN does not exist. Creating vlan ${a.v}`)
  if (i.dev.vtp.mode !== 'client') addVlan(i.dev, a.v)
})
sw('switchport trunk native vlan ~ <v:1-4094>', (i, a, c) => { i.sw.native = c.no ? 1 : a.v })
sw('switchport trunk allowed vlan ~ [how=(add|remove|except)] <v:vlans>', (i, a, c) => {
  if (c.no) return void (i.sw.allowed = null)
  const all = Array.from({ length: 4094 }, (_, k) => k + 1)
  const cur = i.sw.allowed ?? all
  const next = a.how === 'add' ? [...new Set([...cur, ...a.v])] : a.how === 'remove' ? cur.filter((v) => !a.v.includes(v)) : a.how === 'except' ? all.filter((v) => !a.v.includes(v)) : [...a.v]
  i.sw.allowed = next.length === 4094 ? null : next.sort((x, y) => x - y)
})
sw('switchport trunk allowed vlan how=(all|none)', (i, a, c) => { i.sw.allowed = c.no || a.how === 'all' ? null : [] })
sw('switchport trunk encapsulation ~ e=(dot1q|isl|negotiate)', (i, a, c) => { i.sw.encap = c.no || a.e === 'negotiate' ? null : a.e }, { on: 'm' })
sw('switchport nonegotiate', (i, a, c) => {
  if (!c.no && (i.sw.mode ?? 'dynamic').startsWith('dynamic')) return c.err(`Command rejected: Conflict between 'nonegotiate' and 'dynamic' status.`)
  i.sw.nonegotiate = !c.no
})
sw('switchport voice vlan ~ <v:1-4094>', (i, a, c) => {
  i.sw.voice = val(c, a.v)
  if (!c.no && !i.dev.vlans.has(a.v) && i.dev.vtp.mode !== 'client') addVlan(i.dev, a.v)
})
store('if', 'switchport (host|trunk pruning vlan <v:vlans>|priority extend <x:line>)', { on: 'sm' })

/* ── port security ── */
const ps = (pattern, fn) => sw('switchport port-security ' + pattern, (i, a, c) => fn(i.ps, a, c, i), { own: true })
ps('', (p, a, c, i) => {
  if (!c.no && (i.sw.mode ?? 'dynamic').startsWith('dynamic')) return c.err(`Command rejected: ${i.name} is a dynamic port.`)
  p.on = !c.no
  p.learned = []
})
ps('maximum ~ <n:1-8192>', (p, a, c, i) => {
  if (!c.no && p.macs.length > a.n) return c.err(`Maximum is less than number of currently secured mac-addresses on ${i.name}.`)
  p.max = c.no ? 1 : a.n
})
ps('violation ~ v=(protect|restrict|shutdown)', (p, a, c) => { p.violation = c.no ? 'shutdown' : a.v })
ps('aging (time ~ <t:1-1440>|type ~ ty=(absolute|inactivity)|static)', (p, a, c) => {
  if (a.time) p.aging = c.no ? 0 : a.t
  else if (a.type) p.agingType = c.no || a.ty === 'absolute' ? null : a.ty
  else p.agingStatic = !c.no
})
ps('mac-address sticky', (p, a, c) => {
  p.sticky = !c.no
  if (c.no) {
    p.learned.push(...p.macs.filter((m) => m.sticky).map((m) => m.mac))
    p.macs = p.macs.filter((m) => !m.sticky)
  } else {
    for (const mac of p.learned) p.macs.push({ mac, sticky: true })
    p.learned = []
  }
})
ps('mac-address [sticky] <m:mac>', (p, a, c, i) => {
  if (c.no) return void (p.macs = p.macs.filter((x) => x.mac !== a.m))
  const old = p.macs.find((x) => x.mac === a.m)
  if (old) return void (old.sticky = !!a.sticky)
  if (a.sticky && !p.sticky) return c.err('Command rejected: sticky learning is not enabled on this interface.')
  if ([...i.dev.ifs.values()].some((x) => x !== i && x.ps.macs.some((y) => y.mac === a.m) && x.sw.access === i.sw.access)) return c.err(`Found duplicate mac-address ${a.m}.`)
  if (p.macs.length >= p.max) return c.err(`Total secure mac-addresses on interface ${i.name} has reached maximum limit.`)
  p.learned = p.learned.filter((m) => m !== a.m)
  p.macs.push({ mac: a.m, sticky: !!a.sticky })
})

/* ── spanning tree, snooping, EtherChannel ── */
const st = (pattern, fn) => each('spanning-tree ' + pattern, (i, a, c) => fn(i.stp, a, c, i), { on: 'sm' })
st('portfast ~ [t=(trunk|disable|edge|edge trunk)]', (s, a, c, i) => {
  s.portfast = c.no ? null : a.t === 'disable' ? false : a.t?.includes('trunk') ? 'trunk' : true
  if (!c.no && a.t !== 'disable' && !c.boot) c.say(`%Warning: portfast should only be enabled on ports connected to a single\n host. Connecting hubs, concentrators, switches, bridges, etc... to this\n interface  when portfast is enabled, can cause temporary bridging loops.\n Use with CAUTION\n\n%Portfast has been configured on ${i.name} but will only\n have effect when the interface is in a non-trunking mode.`)
})
st('bpduguard ~ v=(enable|disable)', (s, a, c) => { s.bpduguard = val(c, a.v === 'enable') })
st('bpdufilter ~ v=(enable|disable)', (s, a, c) => { s.bpdufilter = val(c, a.v === 'enable') })
st('guard ~ g=(root|loop|none)', (s, a, c) => { s.guard = c.no || a.g === 'none' ? null : a.g })
st('cost ~ <n:1-200000000>', (s, a, c) => { s.cost = val(c, a.n) })
st('port-priority ~ <n:0-240>', (s, a, c) => {
  if (!c.no && a.n % 16) return c.err('% Port Priority in increments of 16 is required')
  s.prio = val(c, a.n)
})
st('vlan <v:vlans> (cost ~ <n:1-200000000>|port-priority ~ <p:0-240>)', (s, a, c) => {
  if (a.p % 16) return c.err('% Port Priority in increments of 16 is required')
  for (const v of a.v) {
    const map = a.cost ? s.vlanCost : s.vlanPrio
    if (c.no) delete map[v]
    else map[v] = a.cost ? a.n : a.p
  }
})
st('link-type ~ t=(point-to-point|shared)', (s, a, c, i) => {
  i.extra = i.extra.filter((l) => !l.startsWith('spanning-tree link-type'))
  if (!c.no) i.extra.push('spanning-tree link-type ' + a.t)
})
each('ip dhcp snooping trust', (i, a, c) => { i.snoopTrust = !c.no }, { on: 'sm' })
store('if', 'ip dhcp snooping limit rate ~ <n:1-2048>', { key: 5, on: 'sm' })
store('if', 'channel-protocol ~ (lacp|pagp)', { key: 1, on: 'sm' })
store('if', 'lacp (port-priority|rate) ~ <x:word>', { key: 2, on: 'sm' })

const LACP = ['active', 'passive']
const family = (m) => (m === 'on' ? 'on' : LACP.includes(m) ? 'lacp' : 'pagp')
each('channel-group ~ <g:1-255> mode m=(active|passive|desirable|auto|on) [non-silent]', (i, a, c) => {
  if (i.kind !== 'phys') return c.err('% Invalid interface for channel-group.')
  if (c.no) return void (i.ch = null)
  const name = 'Port-channel' + a.g
  const fresh = !i.dev.ifs.has(name)
  const po = getIf(i.dev, name)
  const peers = members(po).filter((m) => m !== i)
  if (peers.length && family(peers[0].ch.mode) !== family(a.m)) return c.err(`Command rejected (Channel protocol mismatch for interface ${shortIf(i.name)} in group ${a.g}): the interface can not be added to the channel group\n% Range command terminated because it failed on ${i.name}`)
  if (fresh) po.l2 = i.l2
  else if (po.l2 !== i.l2 && !peers.length && po.inherit) po.l2 = i.l2
  else if (po.l2 !== i.l2) return c.err(`Command rejected (${name}, ${shortIf(i.name)}): Either port is L2 and port-channel is L3, or vice-versa`)
  if (!peers.length && po.inherit && po.l2) po.sw = { ...i.sw }
  i.ch = { group: a.g, mode: a.m }
  if (fresh && !c.boot) c.say(`Creating a port-channel interface ${name}`)
}, { on: 'sm' })
