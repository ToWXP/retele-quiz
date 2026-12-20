// Routing protocols, static routes, DHCP servers, access lists and NAT.
import { cmd } from './grammar.js'
import { ipStr, maskLen, netOf, classLen, isLinkLocal } from './ip.js'
import { store, router, wildOf, maskNet } from './cmd-base.js'
import { aceText } from './acl.js'
import { owns } from './forward.js'

const RM = { on: 'rm' }

/* ── routing processes ── */
function dropProc(dev, type, id) {
  dev.routers.delete(`${type} ${id}`)
  for (const i of dev.ifs.values()) {
    if (type.startsWith('ospf') && i[type].pid === id) Object.assign(i[type], { pid: null, area: null })
    if (type === 'eigrp6') i.eigrp6.delete(id)
    if (type === 'rip6') i.rip6.delete(id)
  }
}
// Switching routing off also removes the routing processes of that protocol family.
const toggle = (field, six) => (c) => {
  c.dev[field] = !c.no
  if (c.no) for (const p of [...c.dev.routers.values()]) if (p.type.endsWith('6') === six) dropProc(c.dev, p.type, p.id)
}
cmd('config', 'ip routing', toggle('ipRouting', false), RM)
cmd('config', 'ipv6 unicast-routing', toggle('ip6Routing', true))
const open = (head, type, idOf) => cmd('config', head, (c, a) => {
  const id = idOf(a)
  if (c.no) return dropProc(c.dev, type, id)
  const six = type.endsWith('6')
  if (!six && !c.dev.ipRouting) return c.err('% IP routing not enabled')
  if (six && !c.dev.ip6Routing) return c.err('% IPv6 routing not enabled')
  c.go(type, { proc: router(c, type, id) })
}, RM)
open('router ospf <p:1-65535> [vrf <v:word>]', 'ospf', (a) => a.p)
open('router eigrp <p:1-65535>', 'eigrp', (a) => a.p)
open('router rip', 'rip', () => 0)
open('ipv6 router ospf <p:1-65535>', 'ospf6', (a) => a.p)
open('ipv6 router eigrp <p:1-65535>', 'eigrp6', (a) => a.p)
open('ipv6 router rip <p:word>', 'rip6', (a) => a.p)

const proc = (modes, pattern, fn, opts) => cmd(modes, pattern, (c, a) => fn(c.ctx.proc, a, c), opts)
const val = (c, v) => (c.no ? null : v)
proc('ospf ospf6', 'router-id ~ <r:ip>', (p, a, c) => { p.rid = val(c, a.r) })
proc('eigrp eigrp6', 'eigrp router-id ~ <r:ip>', (p, a, c) => {
  if (!c.no && a.r === 0) return c.err('% Invalid EIGRP router-id 0.0.0.0')
  p.rid = val(c, a.r)
})
proc('eigrp6', 'router-id ~ <r:ip>', (p, a, c) => { p.rid = val(c, a.r) })
proc('ospf eigrp rip ospf6 eigrp6 rip6', 'passive-interface (default|<i:if>)', (p, a, c) => {
  if (a.default) Object.assign(p, { passiveDefault: !c.no, passive: new Set(), active: new Set() })
  else if (p.passiveDefault) p.active[c.no ? 'add' : 'delete'](a.i)
  else p.passive[c.no ? 'delete' : 'add'](a.i)
})
proc('ospf', 'network <n:ip> <w:wild> area <area:area>', (p, a, c) => {
  const wild = wildOf(a.w)
  const ip = maskNet(a.n, wild)
  p.nets = p.nets.filter((x) => x.ip !== ip || x.wild !== wild || (c.no && x.area !== a.area))
  if (!c.no) p.nets.push({ ip, wild, area: a.area })
})
proc('eigrp', 'network <n:ip> [<w:wild>]', (p, a, c) => {
  const wild = a.w === undefined ? null : wildOf(a.w)
  const ip = wild === null ? netOf(a.n, classLen(a.n)) : maskNet(a.n, wild)
  p.nets = p.nets.filter((x) => x.ip !== ip || x.wild !== wild)
  if (!c.no) p.nets.push({ ip, wild })
})
proc('rip', 'network <n:ip>', (p, a, c) => {
  const ip = netOf(a.n, classLen(a.n))
  p.nets = p.nets.filter((x) => x !== ip)
  if (!c.no) p.nets.push(ip)
})
proc('rip', 'version ~ v=(1|2)', (p, a, c) => { p.version = c.no ? null : +a.v })
proc('eigrp rip', 'auto-summary', (p, a, c) => { p.autoSummary = p.type === 'rip' ? (c.no ? false : null) : !c.no })
proc('ospf ospf6', 'auto-cost reference-bandwidth ~ <b:1-4294967>', (p, a, c) => {
  p.refBw = c.no ? 100 : a.b
  if (!c.boot) c.say('% OSPF: Reference bandwidth is changed.\n        Please ensure reference bandwidth is consistent across all routers.')
})
proc('ospf ospf6 rip rip6', 'default-information originate ~ [(always|metric <m:0-16777214>|metric-type <t:1-2>|route-map <r:word>)]*', (p, a, c) => { p.defOrig = c.no ? null : { always: !!a.always, metric: a.m ?? null, metricType: a.t ?? null } })
proc('ospf ospf6', 'default-metric ~ <m:1-16777214>', (p, a, c) => { p.defMetric = val(c, a.m) })
proc('rip', 'default-metric ~ <m:1-16>', (p, a, c) => { p.defMetric = val(c, a.m) })
proc('eigrp eigrp6', 'default-metric ~ <b:1-4294967295> <d:0-4294967295> <r:0-255> <l:1-255> <m:1-65535>', (p, a, c) => { p.defMetric = val(c, [a.b, a.d, a.r, a.l, a.m]) })
proc('ospf ospf6 rip', 'distance ~ <d:1-255>', (p, a, c) => { p.distance = val(c, a.d) })
proc('eigrp eigrp6', 'variance ~ <v:1-128>', (p, a, c) => { p.variance = c.no || a.v === 1 ? null : a.v })
proc('eigrp eigrp6', 'metric weights ~ <t:0-0> <k1:0-255> <k2:0-255> <k3:0-255> <k4:0-255> <k5:0-255>', (p, a, c) => {
  const k = `0 ${a.k1} ${a.k2} ${a.k3} ${a.k4} ${a.k5}`
  p.k = c.no || k === '0 1 0 1 0 0' ? null : k
})
proc('eigrp6 ospf6', 'shutdown', (p, a, c) => { p.shutdown = !c.no })

const SRC = 'src=(connected|static|rip|ospf <id:1-65535>|eigrp <id:1-65535>|bgp <id:1-65535>)'
const redistribute = (modes, options) => proc(modes, `redistribute ${SRC} ~ ${options}`, (p, a, c) => {
  const [proto, id] = a.src.split(' ')
  p.redist = p.redist.filter((r) => r.proto !== proto || (r.id ?? null) !== (id ?? null))
  if (c.no) return
  const metric = a.bw !== undefined ? [a.bw, a.dl, a.rl, a.ld, a.mt] : a.m ?? null
  p.redist.push({ proto, id: id ?? null, metric, metricType: a.t ?? null, subnets: !!a.subnets, map: a.map ?? null })
  if (p.type === 'ospf' && !a.subnets && !c.boot) c.say('% Only classful networks will be redistributed')
})
redistribute('ospf ospf6', '[(subnets|metric <m:0-16777214>|metric-type <t:1-2>|route-map <map:word>|tag <tag:0-4294967295>|include-connected|match <x:word>)]*')
redistribute('eigrp eigrp6', '[(metric <bw:1-4294967295> <dl:0-4294967295> <rl:0-255> <ld:1-255> <mt:1-65535>|route-map <map:word>|include-connected)]*')
redistribute('rip rip6', '[(metric <m:0-16>|route-map <map:word>|include-connected)]*')

const areaOf = (p, n) => {
  if (!p.areas.has(n)) p.areas.set(n, { auth: null, type: null, noSummary: false, defCost: null, ranges: [] })
  return p.areas.get(n)
}
proc('ospf ospf6', 'area <n:area> authentication ~ [message-digest]', (p, a, c) => { areaOf(p, a.n).auth = c.no ? null : a['message-digest'] ? 'message-digest' : 'simple' })
proc('ospf ospf6', 'area <n:area> type=(stub|nssa) ~ [(no-summary|default-information-originate|no-redistribution)]*', (p, a, c) => {
  if (a.n === 0) return c.err('OSPF: Backbone can not be configured as stub area')
  const x = areaOf(p, a.n)
  if (c.no && a['no-summary']) x.noSummary = false
  else Object.assign(x, { type: val(c, a.type), noSummary: !c.no && !!a['no-summary'] })
})
proc('ospf ospf6', 'area <n:area> default-cost ~ <v:0-16777215>', (p, a, c) => { areaOf(p, a.n).defCost = val(c, a.v) })
const range = (p, a, c, net, len) => {
  const x = areaOf(p, a.n)
  x.ranges = x.ranges.filter((r) => r.net !== net || r.len !== len)
  if (!c.no) x.ranges.push({ net, len, hide: !!a['not-advertise'] })
}
proc('ospf', 'area <n:area> range <ip:ip> <m:mask> [(advertise|not-advertise)]', (p, a, c) => {
  const len = maskLen(a.m)
  if (len < 0) return c.err('% Invalid mask')
  range(p, a, c, netOf(a.ip, len), len)
})
proc('ospf6', 'area <n:area> range <x:ip6p> [(advertise|not-advertise)]', (p, a, c) => range(p, a, c, netOf(a.x.ip, a.x.len), a.x.len))
store('ospf ospf6', '(area <n:area> virtual-link <r:ip> ~ [<x:line>]|summary-address <i:ip> <m:mask> ~ [not-advertise]|timers <x:line>|neighbor <i:ip> ~ [<x:line>]|distribute-list <x:line>|prefix-suppression|bfd all-interfaces|nsf ~ [<x:word>]|distance ospf <x:line>|max-metric <x:line>)')
store('ospf eigrp ospf6 eigrp6 rip rip6', '(log-adjacency-changes ~ [detail]|maximum-paths <n:1-32>)', { key: 1 })
store('eigrp eigrp6', '(eigrp (stub ~ [<x:line>]|log-neighbor-changes|log-neighbor-warnings)|distance eigrp <i:1-255> <e:1-255>|timers <x:line>|neighbor <x:line>|distribute-list <x:line>|offset-list <x:line>)')
store('rip rip6', '(timers <x:line>|neighbor <x:ip>|distribute-list <x:line>|offset-list <x:line>|validate-update-source)')

/* ── static routes ── */
cmd('config', 'ip route <n:ip> <m:mask> ~ (<h:ip>|<i:if> [<h:ip>]) [(<ad:1-255>|name <name:word>|permanent|track <t:1-1000>|tag <g:1-4294967295>)]*', (c, a) => {
  const { dev } = c
  const len = maskLen(a.m)
  if (len < 0 || netOf(a.n, len) !== a.n) return c.err('%Inconsistent address and mask')
  const same = (s) => s.net === a.n && s.len === len && (a.h === undefined || s.nh === a.h) && (a.i === undefined || s.ifc === a.i)
  if (c.no) {
    if (!dev.statics.some(same)) return c.err('%No matching route to delete')
    dev.statics = dev.statics.filter((s) => !same(s))
    return
  }
  if (a.h !== undefined && !c.boot && [...dev.ifs.values()].some((i) => i.ip?.ip === a.h)) return c.err("%Invalid next hop address (it's this router)")
  dev.statics = dev.statics.filter((s) => s.net !== a.n || s.len !== len || s.nh !== (a.h ?? null) || s.ifc !== (a.i ?? null))
  dev.statics.push({ net: a.n, len, nh: a.h ?? null, ifc: a.i ?? null, ad: a.ad ?? 1, name: a.name ?? null })
  if (a.i && a.h === undefined && !c.boot && /Ethernet|Vlan/.test(a.i)) c.say('%Default route without gateway, if not a point-to-point interface, may impact performance')
})
cmd('config', 'ipv6 route <p:ip6p> ~ (<h:ip6>|<i:if> [<h:ip6>]) [(<ad:1-254>|name <name:word>)]*', (c, a) => {
  const { dev } = c
  const net = netOf(a.p.ip, a.p.len)
  const { len } = a.p
  const same = (s) => s.net === net && s.len === len && (a.h === undefined || s.nh === a.h) && (a.i === undefined || s.ifc === a.i)
  if (c.no) {
    if (!dev.statics6.some(same)) return c.err('%No matching route to delete')
    dev.statics6 = dev.statics6.filter((s) => !same(s))
    return
  }
  if (a.h !== undefined && isLinkLocal(a.h) && !a.i) return c.err('% Interface has to be specified for a link-local nexthop')
  if (a.h !== undefined && !c.boot && [...dev.ifs.values()].some((i) => i.ip6.addrs.length && owns(c.net.calc, i, a.h))) return c.err("%Invalid next hop address (it's this router)")
  dev.statics6 = dev.statics6.filter((s) => s.net !== net || s.len !== len || s.nh !== (a.h ?? null) || s.ifc !== (a.i ?? null))
  dev.statics6.push({ net, len, nh: a.h ?? null, ifc: a.i ?? null, ad: a.ad ?? 1, name: a.name ?? null })
})
cmd('config', 'ip default-gateway ~ <g:ip>', (c, a) => { c.dev.defaultGw = val(c, a.g) })

/* ── DHCP ── */
cmd('config', 'ip dhcp excluded-address <a:ip> [<b:ip>]', (c, a) => {
  const d = c.dev.dhcp
  const to = a.b ?? a.a
  if (to < a.a) return c.err('% Invalid address range')
  const n = d.excluded.length
  d.excluded = d.excluded.filter((x) => x.from !== a.a || x.to !== to)
  if (c.no) return n === d.excluded.length ? c.err(`% Range [${ipStr(a.a)}, ${ipStr(to)}] is not excluded.`) : undefined
  d.excluded.push({ from: a.a, to })
}, RM)
cmd('config', 'ip dhcp pool <n:word>', (c, a) => {
  const { pools } = c.dev.dhcp
  if (c.no) return pools.delete(a.n) ? undefined : c.err(`% Pool ${a.n} is not in the database.`)
  if (!pools.has(a.n)) {
    pools.set(a.n, { name: a.n, net: null, len: null, host: null, mac: null, gws: [], dnss: [], domain: null, extra: [], get gw() { return this.gws[0] ?? null }, get dns() { return this.dnss[0] ?? null } })
  }
  c.go('dhcp', { pool: pools.get(a.n) })
}, RM)
store('config', 'ip dhcp (ping (packets|timeout) ~ <n:0-10000>|use <x:line>|relay <x:line>|conflict logging|database <x:line>|smart-relay|bootp ignore)', RM)
const pool = (modes, pattern, fn) => cmd(modes, pattern, (c, a) => fn(c.ctx.pool, a, c))
pool('dhcp', 'network ~ <n:ip> [<len:mlen>]', (p, a, c) => {
  if (c.no) return void Object.assign(p, { net: null, len: null })
  const len = a.len ?? classLen(a.n)
  if (len < 1 || len > 31) return c.err('% Invalid network mask')
  Object.assign(p, { net: netOf(a.n, len), len, host: null })
})
pool('dhcp', 'host ~ <n:ip> [<len:mlen>]', (p, a, c) => {
  if (a.len < 0) return c.err('% Invalid host mask')
  Object.assign(p, c.no ? { host: null, len: null } : { host: a.n, len: a.len ?? classLen(a.n), net: null })
})
pool('dhcp', '(hardware-address|client-identifier) ~ <m:word>', (p, a, c) => {
  const hex = (a.m ?? '').replace(/[.:-]/g, '').toLowerCase()
  if (!c.no && !/^(01)?[0-9a-f]{12}$/.test(hex)) return c.err('% Invalid hardware address')
  p.mac = c.no ? null : hex.slice(-12).match(/.{4}/g).join('.')
})
pool('dhcp', 'default-router ~ <a:ips>', (p, a, c) => { p.gws = c.no ? (a.a ? p.gws.filter((x) => !a.a.includes(x)) : []) : a.a })
pool('dhcp', 'dns-server ~ <a:ips>', (p, a, c) => { p.dnss = c.no ? (a.a ? p.dnss.filter((x) => !a.a.includes(x)) : []) : a.a })
pool('dhcp dhcp6', 'domain-name ~ <d:word>', (p, a, c) => { p.domain = val(c, a.d) })
store('dhcp', '(lease|option|netbios-name-server|netbios-node-type|next-server|bootfile|client-name|import|relay) ~ <x:line>', { key: 1 })

cmd('config', 'ipv6 dhcp pool <n:word>', (c, a) => {
  if (c.no) return void c.dev.dhcp6.delete(a.n)
  if (!c.dev.dhcp6.has(a.n)) c.dev.dhcp6.set(a.n, { name: a.n, prefix: null, dnss: [], domain: null, extra: [], get dns() { return this.dnss[0] ?? null } })
  c.go('dhcp6', { pool: c.dev.dhcp6.get(a.n) })
}, RM)
pool('dhcp6', 'address prefix ~ <p:ip6p> [lifetime <x:line>]', (p, a, c) => { p.prefix = c.no ? null : { ip: netOf(a.p.ip, a.p.len), len: a.p.len } })
pool('dhcp6', 'dns-server ~ <d:ip6>', (p, a, c) => {
  p.dnss = p.dnss.filter((x) => a.d !== undefined && x !== a.d)
  if (!c.no) p.dnss.push(a.d)
})
store('dhcp6', '(prefix-delegation|information|import|sntp) ~ <x:line>')

/* ── access lists ── */
const isExtNum = (n) => (+n >= 100 && +n <= 199) || (+n >= 2000 && +n <= 2699)
function aclOf(c, name, type) {
  const map = type === '6' ? c.dev.acls6 : c.dev.acls
  const old = map.get(name)
  if (old && old.type !== type) return void c.err(`% A named ${old.type === 'std' ? 'Standard' : 'Extended'} IP access list with this name already exists`)
  if (!old) map.set(name, { name, type, entries: [] })
  return map.get(name)
}
function addAce(c, acl, ace, seq) {
  const text = aceText(ace)
  if (c.no) {
    acl.entries = acl.entries.filter((e) => aceText(e) !== text || (seq !== undefined && e.seq !== seq))
    return
  }
  if (acl.entries.some((e) => e.remark === undefined && aceText(e) === text)) return
  if (seq !== undefined && acl.entries.some((e) => e.seq === seq)) return c.err('% Duplicate sequence number')
  ace.seq = seq ?? (acl.entries.length ? (Math.floor(acl.entries[acl.entries.length - 1].seq / 10) + 1) * 10 : 10)
  acl.entries.push(ace)
  acl.entries.sort((x, y) => x.seq - y.seq)
}
const addr = (text, ip, wild) => (text === 'any' ? { any: true } : { ip: maskNet(ip, wild ?? 0), wild: wild ?? 0 })
const port = (op, p, b) => (op ? { op, a: p, b } : null)
const LOG = '[(log|log-input)]'
const ICMP = ['echo', 'echo-reply', 'unreachable', 'host-unreachable', 'net-unreachable', 'port-unreachable', 'protocol-unreachable', 'ttl-exceeded', 'time-exceeded', 'redirect', 'traceroute', 'administratively-prohibited', 'source-quench', 'packet-too-big', 'parameter-problem', 'information-request', 'timestamp-request']
const ICMP_NUM = { 0: 'echo-reply', 3: 'unreachable', 5: 'redirect', 8: 'echo', 11: 'time-exceeded' }
const END = (p) => `${p}=(any|host <${p}h:ip>|<${p}a:ip> <${p}w:wild>)`
const PT = (p) => `[(${p}op=(eq|neq|gt|lt) <${p}p:port>|${p}op=(range) <${p}p:port> <${p}q:port>)]`
const STD = `act=(permit|deny) s=(any|host <sh:ip>|<sa:ip> [<sw:wild>]) ${LOG}`
const EXT = [
  `act=(permit|deny) proto=(ip|ospf|eigrp|gre|esp|ahp|igmp|pim|ipinip|nos|<pn:0-255>) ${END('s')} ${END('d')} [(log|log-input|fragments|time-range <tr:word>|dscp <ds:word>|precedence <pr:word>|tos <to:word>)]*`,
  `act=(permit|deny) proto=(tcp) ${END('s')} ${PT('s')} ${END('d')} ${PT('d')} [(established|log|log-input|ack|syn|fin|rst|psh|urg|time-range <tr:word>)]*`,
  `act=(permit|deny) proto=(udp) ${END('s')} ${PT('s')} ${END('d')} ${PT('d')} [(log|log-input|time-range <tr:word>)]*`,
  `act=(permit|deny) proto=(icmp) ${END('s')} ${END('d')} [(icmp=(${ICMP.join('|')})|<it:0-255>)] ${LOG}`,
]
const PROTO_NUM = { 1: 'icmp', 2: 'igmp', 6: 'tcp', 17: 'udp', 47: 'gre', 50: 'esp', 51: 'ahp', 88: 'eigrp', 89: 'ospf', 103: 'pim' }
const stdAce = (a) => ({ act: a.act, src: addr(a.s, a.sh ?? a.sa, a.sw), log: !!a.log })
const extAce = (a) => ({
  act: a.act, proto: PROTO_NUM[a.proto] ?? a.proto, src: addr(a.s, a.sh ?? a.sa, a.sw), dst: addr(a.d, a.dh ?? a.da, a.dw),
  sport: port(a.sop, a.sp, a.sq), dport: port(a.dop, a.dp, a.dq), est: !!(a.established || a.ack), icmp: a.icmp || ICMP_NUM[a.it] || (a.it !== undefined ? String(a.it) : null), log: !!(a.log || a['log-input']),
})

const numbered = (num, body, make, type) => cmd('config', `access-list ${num} ~ ${body}`, (c, a) => {
  // Removing any line of a numbered list this way removes the whole list, as in IOS.
  if (c.no) return void c.dev.acls.delete(String(a.n))
  const acl = aclOf(c, String(a.n), type)
  if (acl) addAce(c, acl, make(a))
})
const STDN = '(<n:1-99>|<n:1300-1999>)'
const EXTN = '(<n:100-199>|<n:2000-2699>)'
numbered(STDN, STD, stdAce, 'std')
for (const e of EXT) numbered(EXTN, e, extAce, 'ext')
numbered(STDN, 'remark <r:line>', (a) => ({ remark: a.r }), 'std')
numbered(EXTN, 'remark <r:line>', (a) => ({ remark: a.r }), 'ext')

cmd('config', 'ip access-list t=(standard|extended) <n:acl>', (c, a) => {
  const type = a.t === 'standard' ? 'std' : 'ext'
  if (c.no) return c.dev.acls.delete(a.n) ? undefined : c.err('% Access list not found')
  if (/^\d+$/.test(a.n) && isExtNum(a.n) !== (type === 'ext')) return c.err('% Invalid access list name.')
  const acl = aclOf(c, a.n, type)
  if (acl) c.go(type === 'std' ? 'sacl' : 'eacl', { acl })
})
cmd('config', 'ip access-list resequence <n:acl> <s:1-2147483647> <i:1-2147483647>', (c, a) => { c.dev.acls.get(a.n)?.entries.forEach((e, k) => { e.seq = a.s + k * a.i }) }, { no: false })
const ace = (mode, body, make) => cmd(mode, `[<seq:1-2147483647>] ${body}`, (c, a) => addAce(c, c.ctx.acl, make(a), a.seq))
ace('sacl', STD, stdAce)
for (const e of EXT) ace('eacl', e, extAce)
ace('sacl eacl acl6', 'remark <r:line>', (a) => ({ remark: a.r }))
cmd('sacl eacl', '<seq:1-2147483647>', (c, a) => {
  const { acl } = c.ctx
  const n = acl.entries.length
  acl.entries = acl.entries.filter((e) => e.seq !== a.seq)
  if (n === acl.entries.length) c.err('% Sequence number not found')
}, { no: 'only' })
cmd('acl6', 'sequence <seq:1-4294967294>', (c, a) => { c.ctx.acl.entries = c.ctx.acl.entries.filter((e) => e.seq !== a.seq) }, { no: 'only' })

cmd('config', 'ipv6 access-list <n:word>', (c, a) => {
  if (c.no) return void c.dev.acls6.delete(a.n)
  c.go('acl6', { acl: aclOf(c, a.n, '6') })
})
const END6 = (p) => `${p}=(any|host <${p}h:ip6>|<${p}a:ip6p>)`
const ICMP6 = 'echo-request|echo-reply|nd-na|nd-ns|router-advertisement|router-solicitation|unreachable|packet-too-big|time-exceeded|parameter-problem|destination-unreachable'
const addr6 = (text, h, p) => (text === 'any' ? { any: true } : h !== undefined ? { ip: h, len: 128 } : { ip: netOf(p.ip, p.len), len: p.len })
const ace6 = (a) => ({ act: a.act, proto: PROTO_NUM[a.proto] ?? a.proto, src: addr6(a.s, a.sh, a.sa), dst: addr6(a.d, a.dh, a.da), sport: port(a.sop, a.sp, a.sq), dport: port(a.dop, a.dp, a.dq), est: !!a.established, icmp: a.icmp || null, log: !!a.log })
for (const e of [
  `act=(permit|deny) proto=(ipv6|ospf|eigrp|gre|esp|ahp|<pn:0-255>) ${END6('s')} ${END6('d')} [(log|log-input)]`,
  `act=(permit|deny) proto=(tcp|udp) ${END6('s')} ${PT('s')} ${END6('d')} ${PT('d')} [(established|log|log-input)]*`,
  `act=(permit|deny) proto=(icmp) ${END6('s')} ${END6('d')} [icmp=(${ICMP6})] ${LOG}`,
]) cmd('acl6', `[sequence <seq:1-4294967294>] ${e}`, (c, a) => addAce(c, c.ctx.acl, ace6(a), a.seq))

/* ── NAT ── */
const dropRule = (c, rule) => { c.dev.natTable = c.dev.natTable.filter((e) => e.rule !== rule) }
cmd('config', 'ip nat pool <n:word> ~ <s:ip> <e:ip> (netmask <m:mask>|prefix-length <l:1-32>) [type rotary]', (c, a) => {
  const { nat } = c.dev
  if (c.no) return nat.pools.delete(a.n) ? undefined : c.err(`%Pool ${a.n} not found`)
  const len = a.l ?? maskLen(a.m)
  if (len < 1) return c.err('%Pool mask is invalid')
  if (a.e < a.s) return c.err('%End address less than start address')
  if (netOf(a.s, len) !== netOf(a.e, len)) return c.err('%Start and end addresses on different subnets')
  nat.pools.set(a.n, { name: a.n, start: a.s, end: a.e, len })
}, RM)
cmd('config', 'ip nat inside source list <acl:acl> ~ (pool <p:word>|interface <i:if>) [overload]', (c, a) => {
  const { nat } = c.dev
  const old = nat.rules.find((r) => r.acl === a.acl && (!c.no || ((a.p === undefined || r.pool === a.p) && (a.i === undefined || r.ifc === a.i))))
  if (c.no && !old) return c.err('%Dynamic mapping not found')
  nat.rules = nat.rules.filter((r) => r !== old)
  if (old) dropRule(c, old)
  // PAT on an interface address is always overloaded.
  if (!c.no) nat.rules.push({ acl: a.acl, pool: a.p ?? null, ifc: a.i ?? null, overload: !!a.overload || a.i !== undefined })
}, RM)
cmd('config', 'ip nat inside source static (<il:ip> <ig:ip>|proto=(tcp|udp) <il:ip> <ilp:port> (<ig:ip>|interface <i:if>) <igp:port>) [extendable]', (c, a) => {
  const { nat } = c.dev
  const s = { proto: a.proto || null, il: a.il, ilp: a.ilp, ig: a.ig ?? null, igp: a.igp, ifc: a.i ?? null }
  const same = (x) => ['proto', 'il', 'ilp', 'ig', 'igp', 'ifc'].every((k) => x[k] === s[k])
  if (c.no) {
    if (!nat.statics.some(same)) return c.err('%Translation not found')
    nat.statics = nat.statics.filter((x) => !same(x))
    return
  }
  if (nat.statics.some(same)) return
  if (nat.statics.some((x) => x.proto === s.proto && ((x.il === s.il && x.ilp === s.ilp) || (x.ig === s.ig && x.igp === s.igp && x.ifc === s.ifc)))) return c.err(`% similar static entry (${ipStr(a.il)} -> ${a.ig === undefined ? a.i : ipStr(a.ig)}) already exists`)
  nat.statics.push(s)
}, RM)
store('config', 'ip nat (inside source (route-map <r:word> <x:line>|static network <x:line>)|outside source <x:line>|translation <x:line>|service <x:line>|log <x:line>)', RM)
