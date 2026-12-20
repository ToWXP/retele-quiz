// "show" commands. The output follows the layout of real IOS so that learners can read it the same way.
import { cmd, shortIf } from './grammar.js'
import { ipStr, ip6Str, addrStr, lenMask, vlanStr, pfx, netOf, classLen } from './ip.js'
import { isHost, isSwitch, bwOf, delayOf, llOf } from './device.js'
import { addrsOf, hasV6, lookup } from './forward.js'
import { aceText } from './acl.js'
import { renderConfig, sections, sortIfs, ifLines } from './render.js'
import { portfastOn, bpduguardOn } from './l2.js'

const table = (widths, rows) => rows.map((r) => r.map((c, i) => (i === r.length - 1 ? String(c) : String(c).padEnd(widths[i]) + (String(c).length >= widths[i] ? ' ' : ''))).join('').trimEnd()).join('\n') + '\n'
const show = (pattern, fn, opts) => cmd('user priv', 'show ' + pattern, (c, a) => fn(c, a, c.dev, c.net.calc), opts)
const only = (modes, pattern, fn, opts) => cmd(modes, 'show ' + pattern, (c, a) => fn(c, a, c.dev, c.net.calc), opts)
const R = { on: 'rm' }
const SW = { on: 'sm' }
const ifsOf = (dev) => sortIfs(dev)
const pickIf = (c, name) => c.dev.ifs.get(name) ?? (c.err('%Invalid interface type and number'), null)
const rid = (n) => ipStr(n)

/* ── configuration ── */
only('priv', 'running-config', (c, a, dev) => {
  const text = renderConfig(dev)
  return `Building configuration...\n\nCurrent configuration : ${text.length} bytes\n${text}\n`
})
only('priv', 'running-config interface <i:if>', (c, a) => {
  const i = pickIf(c, a.i)
  if (i) return `Building configuration...\n\nCurrent configuration : ${ifLines(i).join('\n').length} bytes\n!\ninterface ${i.name}\n${ifLines(i).map((l) => ' ' + l + '\n').join('')}end\n`
})
only('priv', 'running-config (vlan|partition) ~ [<x:line>]', (c, a, dev) => sections(dev, true).filter((s) => s.h?.startsWith('vlan ')).map((s) => [s.h, ...s.body.map((l) => ' ' + l), '!'].join('\n')).join('\n') + '\nend\n')
only('priv', 'startup-config', (c, a, dev) => (dev.startup === null ? 'startup-config is not present\n' : `Using ${dev.startup.length} bytes\n${dev.startup}\n`))

/* ── interfaces ── */
const stateOf = (i, calc) => {
  const { up, fault } = calc.l2
  if (i.shutdown) return ['administratively down', 'down']
  if (i.kind === 'phys') {
    const f = fault.get(i)
    if (['encapsulation', 'ppp', 'channel-misconfig'].includes(f)) return ['up', 'down']
    const flag = calc.l2.flags.get(i)
    if (!f && (flag === 's' || flag === 'D')) return ['up', 'down']
  }
  if ((i.kind === 'svi' || i.kind === 'tun') && !up.get(i)) return ['up', 'down']
  return up.get(i) ? ['up', 'up'] : ['down', 'down']
}
show('ip interface brief [<i:if>]', (c, a, dev, calc) => table([23, 16, 4, 7, 22, 9], [['Interface', 'IP-Address', 'OK?', 'Method', 'Status', 'Protocol'],
  ...ifsOf(dev).filter((i) => !a.i || i.name === a.i).map((i) => {
    const ip = addrsOf(calc, i, false)[0]
    const [s, p] = stateOf(i, calc)
    return [i.name, ip ? ipStr(ip.ip) : i.ip ? ipStr(i.ip.ip) : 'unassigned', 'YES', i.dhcp ? 'DHCP' : i.ip ? 'manual' : 'unset', s, p]
  })]))
show('ipv6 interface brief', (c, a, dev, calc) => ifsOf(dev).filter((i) => !i.l2).map((i) => {
  const [s, p] = stateOf(i, calc)
  const list = hasV6(i) ? [llOf(i), ...addrsOf(calc, i, true).map((x) => x.ip)].map((x) => '    ' + ip6Str(x)) : ['    unassigned']
  return `${i.name.padEnd(27)}[${s}/${p}]\n${list.join('\n')}\n`
}).join(''))

function ifText(i, calc) {
  const [s, p] = stateOf(i, calc)
  const down = { notconnect: 'notconnect', speed: 'notconnect' }[calc.l2.fault.get(i)]
  const note = i.err ? ' (err-disabled)' : s === 'up' ? (p === 'up' ? (isSwitch(i.dev) && i.l2 ? ' (connected)' : '') : '') : s === 'down' && down && isSwitch(i.dev) ? ` (${down})` : ''
  const a = addrsOf(calc, i, false)[0] ?? i.ip
  const bia = i.mac
  const eth = i.type !== 'Serial' && i.kind !== 'lo' && i.kind !== 'tun'
  const out = [`${i.name} is ${s}, line protocol is ${p}${note}`]
  if (eth) out.push(`  Hardware is ${i.kind === 'svi' ? 'CPU Interface' : i.kind === 'po' ? 'EtherChannel' : 'Lance'}, address is ${bia} (bia ${bia})`)
  else out.push(`  Hardware is ${i.type === 'Serial' ? 'HD64570' : i.type}`)
  if (i.desc) out.push(`  Description: ${i.desc}`)
  if (a) out.push(`  Internet address is ${ipStr(a.ip)}/${a.len}`)
  out.push(`  MTU ${i.mtu ?? (i.kind === 'tun' ? 17916 : 1500)} bytes, BW ${bwOf(i)} Kbit, DLY ${delayOf(i)} usec,`, '     reliability 255/255, txload 1/255, rxload 1/255')
  const enc = { hdlc: 'HDLC', ppp: 'PPP', 'frame-relay': 'FRAME-RELAY' }
  out.push(`  Encapsulation ${i.type === 'Serial' ? enc[i.encap ?? 'hdlc'] ?? i.encap : i.kind === 'sub' ? (i.vid !== null ? `802.1Q Virtual LAN, Vlan ID  ${i.vid}` : 'ARPA') : i.kind === 'lo' ? 'LOOPBACK' : i.kind === 'tun' ? 'TUNNEL' : 'ARPA'}, loopback not set`)
  if (i.encap === 'ppp') out.push(`  LCP ${p === 'up' ? 'Open\n  Open: IPCP, CDPCP' : 'Closed'}`)
  if (i.kind === 'tun') out.push(`  Tunnel source ${i.tun.src === null ? 'not set' : typeof i.tun.src === 'number' ? ipStr(i.tun.src) : `${ipStr(addrsOf(calc, i.dev.ifs.get(i.tun.src) ?? {}, false)[0]?.ip ?? 0)} (${i.tun.src})`}, destination ${i.tun.dst === null ? 'not set' : ipStr(i.tun.dst)}`, '  Tunnel protocol/transport GRE/IP')
  if (eth && i.kind === 'phys') out.push(`  ${i.duplex === 'half' ? 'Half' : 'Full'}-duplex, ${i.speed ?? (i.type === 'FastEthernet' ? 100 : 1000)}Mb/s`)
  if (i.kind === 'po') out.push(`  Members in this channel: ${(calc.l2.lpOf.get(i)?.members ?? []).map((m) => shortIf(m.name)).join(' ')}`)
  if (i.kind !== 'sub') out.push('  Last input never, output never, output hang never', '  5 minute input rate 0 bits/sec, 0 packets/sec', '  5 minute output rate 0 bits/sec, 0 packets/sec', '     0 packets input, 0 bytes, 0 no buffer', '     0 input errors, 0 CRC, 0 frame, 0 overrun, 0 ignored, 0 abort', '     0 packets output, 0 bytes, 0 underruns', '     0 output errors, 0 collisions, 0 interface resets')
  return out.join('\n') + '\n'
}
show('interfaces [<i:if>]', (c, a, dev, calc) => {
  if (!a.i) return ifsOf(dev).map((i) => ifText(i, calc)).join('')
  const i = pickIf(c, a.i)
  return i ? ifText(i, calc) : undefined
})
show('interfaces description', (c, a, dev, calc) => table([31, 15, 9], [['Interface', 'Status', 'Protocol', 'Description'], ...ifsOf(dev).map((i) => {
  const [s, p] = stateOf(i, calc)
  return [shortIf(i.name), s === 'administratively down' ? 'admin down' : s, p, i.desc]
})]))
show('interfaces status [err-disabled]', (c, a, dev, calc) => table([10, 19, 13, 11, 8, 7], [['Port', 'Name', 'Status', 'Vlan', 'Duplex', 'Speed', 'Type'], ...ifsOf(dev).filter((i) => (i.kind === 'phys' || i.kind === 'po') && (!a['err-disabled'] || i.err)).map((i) => {
  const lp = calc.l2.lpOf.get(i)
  const ok = calc.l2.up.get(i)
  return [shortIf(i.name), i.desc.slice(0, 18), i.err ? 'err-disabled' : i.shutdown ? 'disabled' : ok ? 'connected' : 'notconnect', !i.l2 ? 'routed' : lp?.mode === 'trunk' ? 'trunk' : i.sw.access, i.duplex ?? (ok ? 'a-full' : 'auto'), i.speed ?? (ok ? (i.type === 'FastEthernet' ? 'a-100' : 'a-1000') : 'auto'), i.type === 'FastEthernet' ? '10/100BaseTX' : '10/100/1000BaseTX']
})]), SW)
show('ip interface [<i:if>]', (c, a, dev, calc) => {
  const list = a.i ? [pickIf(c, a.i)] : ifsOf(dev).filter((i) => !i.l2)
  if (!list[0]) return
  return list.map((i) => {
    const [s, p] = stateOf(i, calc)
    const ip = addrsOf(calc, i, false)[0]
    if (!ip) return `${i.name} is ${s}, line protocol is ${p}\n  Internet protocol processing disabled\n`
    const acl = (x) => x ?? 'not set'
    return `${i.name} is ${s}, line protocol is ${p}\n  Internet address is ${ipStr(ip.ip)}/${ip.len}\n  Broadcast address is 255.255.255.255\n  Address determined by ${i.dhcp ? 'DHCP' : 'setup command'}\n  MTU is ${i.mtu ?? 1500} bytes\n  Helper address${i.helper.length > 1 ? 'es are' : ' is'} ${i.helper.length ? i.helper.map(ipStr).join(', ') : 'not set'}\n  Directed broadcast forwarding is disabled\n  Outgoing access list is ${acl(i.acl.out)}\n  Inbound  access list is ${acl(i.acl.in)}\n  Proxy ARP is enabled\n  Split horizon is enabled\n`
  }).join('')
})
show('ipv6 interface [<i:if>]', (c, a, dev, calc) => {
  const list = a.i ? [pickIf(c, a.i)] : ifsOf(dev)
  if (!list[0]) return
  return list.filter(hasV6).map((i) => {
    const [s, p] = stateOf(i, calc)
    const g = addrsOf(calc, i, true)
    return `${i.name} is ${s}, line protocol is ${p}\n  IPv6 is enabled, link-local address is ${ip6Str(llOf(i))}\n${g.length ? `  Global unicast address(es):\n${g.map((x) => `    ${ip6Str(x.ip)}, subnet is ${pfx(netOf(x.ip, x.len), x.len)}\n`).join('')}` : '  No global unicast address is configured\n'}  Joined group address(es):\n    FF02::1\n${dev.ip6Routing ? '    FF02::2\n' : ''}  MTU is ${i.mtu ?? 1500} bytes\n${i.ip6.managed ? '  Hosts use DHCP to obtain routable addresses.\n' : '  Hosts use stateless autoconfig for addresses.\n'}${i.ip6.other ? '  Hosts use DHCP to obtain other configuration.\n' : ''}`
  }).join('')
})
show('controllers <i:if>', (c, a) => {
  const i = pickIf(c, a.i)
  if (!i) return
  if (i.type !== 'Serial') return `Interface ${i.name}\nHardware is PQ3_TSEC\n`
  // The cable end that has the clock rate set, or the first device of the link, is the DCE.
  const dce = i.clock || (i.link && !i.link.clock && i.dev.index < i.link.dev.index)
  return `Interface ${i.name}\nHardware is PowerQUICC MPC860\n${i.link ? `${dce ? 'DCE V.35, clock rate ' + (i.clock ?? 2000000) : 'DTE V.35 TX and RX clocks detected'}` : 'No serial cable attached'}\n`
}, R)

/* ── routing tables ── */
const CODES = `Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP
       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area
       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2
       E1 - OSPF external type 1, E2 - OSPF external type 2, E - EGP
       i - IS-IS, L1 - IS-IS level-1, L2 - IS-IS level-2, ia - IS-IS inter area
       * - candidate default, U - per-user static route, o - ODR
       P - periodic downloaded static route\n`
const code = (src) => {
  const star = src.includes('*')
  const [main, sub = ''] = src.replace('*', ' ').split(/\s+/)
  return (main + (star ? '*' : ' ') + sub).padEnd(5)
}
const PROTO = { connected: /^[CL]$/, static: /^S/, ospf: /^O/, eigrp: /^D/, rip: /^R/ }
function ipRoutes(calc, dev, keep) {
  const all = (calc.rib4.get(dev) ?? []).filter((r) => r.src !== 'GW')
  const rs = all.filter(keep)
  const def = all.find((r) => r.len === 0)
  let out = CODES + `\nGateway of last resort is ${def ? `${ipStr(def.nhs[0].ip ?? 0)} to network 0.0.0.0` : 'not set'}\n\n`
  const majors = new Map()
  for (const r of rs) {
    const k = r.len === 0 || r.len < classLen(r.net) ? `x${pfx(r.net, r.len)}` : pfx(netOf(r.net, classLen(r.net)), classLen(r.net))
    majors.set(k, [...(majors.get(k) ?? []), r])
  }
  const line = (r, pad) => {
    const head = `${code(r.src)}${pad}${pfx(r.net, r.len)}`
    if (r.ad === 0 || r.nhs.every((n) => n.ip === null)) return `${head} is ${r.src === 'S' || r.src === 'S*' || r.ad === 0 ? 'directly connected' : 'a summary'}, ${r.nhs.map((n) => n.ifc.name).join(', ')}\n`
    const dyn = !/^S/.test(r.src)
    return r.nhs.map((n, i) => `${i ? ' '.repeat(head.length) : head} [${r.ad}/${r.metric}] via ${ipStr(n.ip ?? 0)}${dyn ? `, 00:10:00, ${n.ifc.name}` : ''}\n`).join('')
  }
  for (const [k, list] of [...majors].sort((a, b) => a[1][0].net - b[1][0].net)) {
    list.sort((a, b) => a.net - b.net || a.len - b.len)
    const single = list.length === 1 && (k[0] === 'x' || list[0].len === classLen(list[0].net))
    if (k[0] === 'x' || single) { out += list.map((r) => line(r, '')).join(''); continue }
    const masks = new Set(list.map((r) => r.len))
    out += `     ${masks.size > 1 ? k : `${k.split('/')[0]}/${[...masks][0]}`} is ${masks.size > 1 ? 'variably ' : ''}subnetted, ${list.length} subnet${list.length > 1 ? 's' : ''}${masks.size > 1 ? `, ${masks.size} masks` : ''}\n`
    out += list.map((r) => line(r, '   ')).join('')
  }
  return out
}
show('ip route', (c, a, dev, calc) => {
  if (dev.ipRouting) return ipRoutes(calc, dev, () => true)
  return dev.defaultGw !== null ? `Default gateway is ${ipStr(dev.defaultGw)}\n\nHost               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty\n` : 'Default gateway is not set\n'
})
show('ip route p=(connected|static|ospf|eigrp|rip) [<n:1-65535>]', (c, a, dev, calc) => ipRoutes(calc, dev, (r) => PROTO[a.p].test(r.src)).replace(CODES, ''))
show('ip route <ip:ip> [<m:mask>]', (c, a, dev, calc) => {
  const r = lookup(calc.rib4.get(dev) ?? [], a.ip, (x) => x.src === 'L' || x.src === 'GW')
  if (!r || r.len === 0) return '% Network not in table\n'
  const via = { C: 'connected', S: 'static', O: 'ospf ' + r.pid, D: 'eigrp ' + r.pid, R: 'rip' }[r.src[0]]
  return `Routing entry for ${pfx(r.net, r.len)}\nKnown via "${via}", distance ${r.ad}, metric ${r.metric}\n  Routing Descriptor Blocks:\n${r.nhs.map((n) => `  * ${n.ip === null ? 'directly connected' : ipStr(n.ip)}, via ${n.ifc.name}\n      Route metric is ${r.metric}, traffic share count is 1\n`).join('')}`
})
show('ip route summary', (c, a, dev, calc) => {
  const n = (re) => calc.rib4.get(dev).filter((r) => re.test(r.src)).length
  return table([16, 10], [['Route Source', 'Networks'], ['connected', n(/^[CL]/)], ['static', n(/^S/)], ['ospf', n(/^O/)], ['eigrp', n(/^D/)], ['rip', n(/^R/)], ['Total', calc.rib4.get(dev).length]])
})
show('ipv6 route [p=(connected|static|ospf|eigrp|rip|local)]', (c, a, dev, calc) => {
  const rs = [...(calc.rib6.get(dev) ?? [])].filter((r) => r.src !== 'GW' && (!a.p || (a.p === 'local' ? r.src === 'L' : PROTO[a.p].test(r.src) && (a.p !== 'connected' || r.src === 'C')))).sort((x, y) => (x.net < y.net ? -1 : x.net > y.net ? 1 : x.len - y.len))
  return `IPv6 Routing Table - ${rs.length + 1} entries\nCodes: C - Connected, L - Local, S - Static, R - RIP, B - BGP\n       U - Per-user Static route, M - MIPv6\n       O - OSPF intra, OI - OSPF inter, OE1 - OSPF ext 1, OE2 - OSPF ext 2\n       ON1 - OSPF NSSA ext 1, ON2 - OSPF NSSA ext 2\n       D - EIGRP, EX - EIGRP external\n${rs.map((r) => `${r.src.replace(/^D EX$/, 'EX').replace('*', '').padEnd(4)}${pfx(r.net, r.len)} [${r.ad}/${r.metric}]\n${r.nhs.map((n) => `     via ${n.ip === null ? (r.src === 'L' ? '::' : n.ifc.name + (r.ad === 0 ? ', directly connected' : '')) : ip6Str(n.ip)}${n.ip === null ? (r.src === 'L' ? ', ' + n.ifc.name : '') : ', ' + n.ifc.name}\n`).join('')}`).join('')}L   FF00::/8 [0/0]\n     via Null0, receive\n`
})

/* ── VLANs and switch ports ── */
const VLAN_FIXED = [[1002, 'fddi-default'], [1003, 'token-ring-default'], [1004, 'fddinet-default'], [1005, 'trnet-default']]
const membersOf = (dev, calc, v) => ifsOf(dev).filter((i) => i.l2 && (i.kind === 'phys' ? calc.l2.flags.get(i) !== 'P' : calc.l2.up.get(i)) && calc.l2.lpOf.get(i)?.mode !== 'trunk' && i.sw.access === v).map((i) => shortIf(i.name))
const wrap = (list, n = 4) => {
  const out = []
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n).join(', '))
  return out.length ? out : ['']
}
const vlanRow = (id, name, status, ports) => wrap(ports).map((p, i) => (i ? ' '.repeat(48) + p : `${String(id).padEnd(5)}${name.padEnd(33)}${status.padEnd(10)}${p}`).trimEnd()).join('\n')
const VLAN_HEAD = 'VLAN Name                             Status    Ports\n---- -------------------------------- --------- -------------------------------\n'
const vlanTable = (dev, calc, ids) => VLAN_HEAD + ids.map((v) => vlanRow(v, dev.vlans.get(v).name, dev.vlans.get(v).shutdown ? 'act/lshut' : 'active', membersOf(dev, calc, v))).join('\n') + '\n'
const vlanIds = (dev) => [...dev.vlans.keys()].sort((a, b) => a - b)
const fixedRows = (dev) => VLAN_FIXED.filter(([v]) => !dev.vlans.has(v)).map(([v, n]) => vlanRow(v, n, 'active', [])).join('\n') + '\n'
show('vlan brief', (c, a, dev, calc) => '\n' + vlanTable(dev, calc, vlanIds(dev)) + fixedRows(dev), SW)
show('vlan', (c, a, dev, calc) => '\n' + vlanTable(dev, calc, vlanIds(dev)) + fixedRows(dev) + '\nVLAN Type  SAID       MTU   Parent RingNo BridgeNo Stp  BrdgMode Trans1 Trans2\n---- ----- ---------- ----- ------ ------ -------- ---- -------- ------ ------\n' + vlanIds(dev).map((v) => `${String(v).padEnd(5)}enet  ${100000 + v}     1500  -      -      -        -    -        0      0`).join('\n') + '\n', SW)
show('vlan (id <v:1-4094>|name <n:word>)', (c, a, dev, calc) => {
  const v = a.v ?? vlanIds(dev).find((x) => dev.vlans.get(x).name === a.n)
  return dev.vlans.has(v) ? '\n' + vlanTable(dev, calc, [v]) : `VLAN ${a.n ? 'name ' + a.n : 'id ' + a.v} not found in current VLAN database\n`
}, SW)
show('vlan summary', (c, a, dev) => `Number of existing VLANs              : ${dev.vlans.size + 4}\n Number of existing VTP VLANs         : ${dev.vlans.size + 4}\n Number of existing extended VLANs    : 0\n`, SW)

const trunks = (dev, calc) => (calc.l2.lports.get(dev) ?? []).filter((lp) => lp.mode === 'trunk')
show('interfaces trunk', (c, a, dev, calc) => {
  const list = trunks(dev, calc)
  if (!list.length) return ''
  const n = (lp) => shortIf(lp.ifc.name)
  const v = vlanIds(dev)
  const allowed = (lp) => (lp.ifc.sw.allowed ? vlanStr(lp.ifc.sw.allowed) || 'none' : '1-1005')
  const part = (title, f) => '\n' + table([12], [['Port', title], ...list.map((lp) => [n(lp), f(lp)])])
  const mode = (i) => ({ trunk: 'on', 'dynamic desirable': 'desirable' })[i.sw.mode] ?? 'auto'
  return table([12, 13, 15, 14], [['Port', 'Mode', 'Encapsulation', 'Status', 'Native vlan'], ...list.map((lp) => [n(lp), mode(lp.ifc), lp.ifc.sw.mode === 'trunk' ? '802.1q' : 'n-802.1q', 'trunking', lp.ifc.sw.native])]) +
    part('Vlans allowed on trunk', allowed) + part('Vlans allowed and active in management domain', (lp) => vlanStr(v.filter((x) => calc.l2.carries(lp, x))) || 'none') +
    part('Vlans in spanning tree forwarding state and not pruned', (lp) => vlanStr(v.filter((x) => calc.l2.passes(lp, x))) || 'none')
}, SW)
const vname = (dev, v) => (dev.vlans.has(v) ? dev.vlans.get(v).name : 'Inactive')
function switchportText(i, calc) {
  const lp = calc.l2.lpOf.get(i)
  const { sw } = i
  if (!i.l2) return `Name: ${shortIf(i.name)}\nSwitchport: Disabled\n`
  const mode = { access: 'static access', trunk: 'trunk' }[sw.mode] ?? sw.mode ?? 'dynamic auto'
  const oper = !calc.l2.up.get(i) ? 'down' : lp?.ifc !== i ? `${lp?.mode ?? 'down'} (member of bundle ${shortIf(lp?.ifc.name ?? '')})` : lp.mode === 'trunk' ? 'trunk' : 'static access'
  return `Name: ${shortIf(i.name)}\nSwitchport: Enabled\nAdministrative Mode: ${mode}\nOperational Mode: ${oper}\nAdministrative Trunking Encapsulation: dot1q\nOperational Trunking Encapsulation: ${lp?.mode === 'trunk' ? 'dot1q' : 'native'}\nNegotiation of Trunking: ${sw.nonegotiate || sw.mode === 'access' ? 'Off' : 'On'}\nAccess Mode VLAN: ${sw.access} (${vname(i.dev, sw.access)})\nTrunking Native Mode VLAN: ${sw.native} (${vname(i.dev, sw.native)})\nVoice VLAN: ${sw.voice ?? 'none'}\nTrunking VLANs Enabled: ${sw.allowed ? vlanStr(sw.allowed) || 'NONE' : 'All'}\nPruning VLANs Enabled: 2-1001\nCapture Mode Disabled\nProtected: false\nAppliance trust: none\n`
}
show('interfaces switchport', (c, a, dev, calc) => ifsOf(dev).filter((i) => i.kind === 'phys' || i.kind === 'po').map((i) => switchportText(i, calc)).join('\n'), SW)
show('interfaces <i:if> what=(switchport|trunk|status|description)', (c, a, dev, calc) => {
  const i = pickIf(c, a.i)
  if (!i) return
  if (a.what === 'switchport') return switchportText(i, calc)
  if (a.what === 'status' || a.what === 'description') return ifText(i, calc).split('\n')[0] + '\n'
  const lp = calc.l2.lpOf.get(i)
  return table([12, 13, 15, 14], [['Port', 'Mode', 'Encapsulation', 'Status', 'Native vlan'], [shortIf(i.name), i.sw.mode === 'trunk' ? 'on' : i.sw.mode === 'access' ? 'off' : 'auto', '802.1q', lp?.mode === 'trunk' ? 'trunking' : 'not-trunking', i.sw.native]])
}, SW)
show('mac address-table [(dynamic|static|count|interface <i:if>|vlan <v:1-4094>|address <m:mac>)]*', (c, a, dev) => {
  const rows = []
  for (const i of ifsOf(dev)) for (const m of i.ps.on ? i.ps.macs : []) rows.push([i.sw.access, m.mac, 'STATIC', i.name])
  for (const e of dev.macTable.values()) {
    const p = dev.ifs.get(e.port)
    if (p && !rows.some((r) => r[0] === e.vlan && r[1] === e.mac)) rows.push([e.vlan, e.mac, p.ps.on ? 'STATIC' : 'DYNAMIC', e.port])
  }
  const keep = rows.filter((r) => (!a.dynamic || r[2] === 'DYNAMIC') && (!a.static || r[2] === 'STATIC') && (!a.i || r[3] === a.i) && (!a.v || r[0] === a.v) && (!a.m || r[1] === a.m)).sort((x, y) => x[0] - y[0])
  if (a.count) return `Total Mac Addresses in use : ${rows.length}\n`
  return `          Mac Address Table\n-------------------------------------------\n\nVlan    Mac Address       Type        Ports\n----    -----------       --------    -----\n\n${keep.map((r) => `${String(r[0]).padStart(4)}    ${r[1]}    ${r[2].padEnd(12)}${shortIf(r[3])}\n`).join('')}`
}, SW)
show('etherchannel [<g:1-48>] (summary|port-channel|detail)', (c, a, dev, calc) => {
  const groups = new Map()
  for (const i of ifsOf(dev)) if (i.ch && (!a.g || i.ch.group === a.g)) groups.set(i.ch.group, [...(groups.get(i.ch.group) ?? []), i])
  const rows = [...groups].sort((x, y) => x[0] - y[0]).map(([g, ms]) => {
    const po = dev.ifs.get('Port-channel' + g)
    const { mode } = ms[0].ch
    return `${String(g).padEnd(7)}${`Po${g}(${po?.l2 === false ? 'R' : 'S'}${po && calc.l2.up.get(po) ? 'U' : 'D'})`.padEnd(15)}${({ active: 'LACP', passive: 'LACP', auto: 'PAgP', desirable: 'PAgP' }[mode] ?? '-').padEnd(12)}${ms.map((m) => `${shortIf(m.name)}(${calc.l2.flags.get(m) ?? 'D'})`).join(' ')}\n`
  })
  return `Flags:  D - down        P - in port-channel\n        I - stand-alone s - suspended\n        H - Hot-standby (LACP only)\n        R - Layer3      S - Layer2\n        U - in use      f - failed to allocate aggregator\n        u - unsuitable for bundling\n        w - waiting to be aggregated\n        d - default port\n\n\nNumber of channel-groups in use: ${groups.size}\nNumber of aggregators:           ${groups.size}\n\nGroup  Port-channel  Protocol    Ports\n------+-------------+-----------+----------------------------------------------\n\n${rows.join('')}`
}, SW)

/* ── spanning tree ── */
const macOf = (bid) => bid.slice(5)
function stpText(n, calc) {
  const root = n.root
  const own = root === n
  const pr = (x) => `Priority    ${x.prio}\n`
  let out = `VLAN${String(n.v).padStart(4, '0')}\n  Spanning tree enabled protocol ${n.dev.stp.mode === 'rapid-pvst' ? 'rstp' : 'ieee'}\n  Root ID    ${pr(root)}             Address     ${macOf(root.bid)}\n`
  if (own) out += '             This bridge is the root\n'
  else out += `             Cost        ${n.best[0]}\n             Port        ${n.rootEdge.lp.ifc.index}(${n.rootEdge.lp.ifc.name})\n`
  out += `             Hello Time  2 sec  Max Age 20 sec  Forward Delay 15 sec\n\n  Bridge ID  Priority    ${n.prio}  (priority ${n.prio - n.v} sys-id-ext ${n.v})\n             Address     ${macOf(n.bid)}\n             Hello Time  2 sec  Max Age 20 sec  Forward Delay 15 sec\n             Aging Time  20\n\nInterface        Role Sts Cost      Prio.Nbr Type\n---------------- ---- --- --------- -------- --------------------------------\n`
  for (const lp of calc.l2.lports.get(n.dev) ?? []) {
    if (!calc.l2.carries(lp, n.v)) continue
    const s = lp.stp.get(n.v) ?? { role: 'Desg', state: 'BKN', cost: 19 }
    out += `${shortIf(lp.ifc.name).padEnd(17)}${s.role} ${s.state} ${String(s.cost).padEnd(10)}${`${lp.ifc.stp.vlanPrio[n.v] ?? lp.ifc.stp.prio ?? 128}.${lp.id & 65535}`.padEnd(9)}P2p${portfastOn(lp.ifc) ? ' Edge' : ''}${lp.blocked.has(n.v) && s.state === 'BKN' ? ' *PVID_Inc' : ''}\n`
  }
  return out + '\n'
}
const nodesOf = (dev, calc) => [...calc.l2.nodes.values()].filter((n) => n.dev === dev && n.on).sort((a, b) => a.v - b.v)
show('spanning-tree', (c, a, dev, calc) => nodesOf(dev, calc).filter((n) => n.hasPort).map((n) => stpText(n, calc)).join('') || 'No spanning tree instance exists.\n', SW)
show('spanning-tree active', (c, a, dev, calc) => nodesOf(dev, calc).filter((n) => n.hasPort).map((n) => stpText(n, calc)).join(''), SW)
show('spanning-tree vlan <v:vlans>', (c, a, dev, calc) => nodesOf(dev, calc).filter((n) => a.v.includes(n.v)).map((n) => stpText(n, calc)).join('') || 'Spanning tree instance(s) for vlan does not exist.\n', SW)
show('spanning-tree summary', (c, a, dev, calc) => {
  const on = (b) => (b ? 'enabled' : 'disabled')
  const ns = nodesOf(dev, calc)
  return `Switch is in ${dev.stp.mode} mode\nRoot bridge for: ${ns.filter((n) => n.root === n && n.hasPort).map((n) => dev.vlans.get(n.v).name).join(' ') || 'none'}\nExtended system ID           is enabled\nPortfast Default             is ${on(dev.stp.portfast)}\nPortFast BPDU Guard Default  is ${on(dev.stp.bpduguard)}\nPortfast BPDU Filter Default is disabled\nLoopguard Default            is disabled\nEtherChannel misconfig guard is enabled\nUplinkFast                   is disabled\nBackboneFast                 is disabled\n`
}, SW)
show('spanning-tree interface <i:if> ~ [(portfast|detail)]', (c, a, dev, calc) => {
  const i = pickIf(c, a.i)
  if (!i) return
  const lp = calc.l2.lpOf.get(i)
  const rows = nodesOf(dev, calc).filter((n) => lp?.stp.has(n.v)).map((n) => [`VLAN${String(n.v).padStart(4, '0')}`, lp.stp.get(n.v).role, lp.stp.get(n.v).state, lp.stp.get(n.v).cost, `128.${i.index}`, `P2p${portfastOn(i) ? ' Edge' : ''}`])
  return rows.length ? table([17, 5, 4, 10, 9], [['Vlan', 'Role', 'Sts', 'Cost', 'Prio.Nbr', 'Type'], ...rows]) + (a.detail ? `   Bpdu guard is ${bpduguardOn(i) ? 'enabled' : 'disabled'}\n` : '') : `no spanning tree info available for ${i.name}\n`
}, SW)

/* ── port security, snooping, VTP ── */
const VIOL = { shutdown: 'Shutdown', restrict: 'Restrict', protect: 'Protect' }
show('port-security', (c, a, dev) => {
  const rows = ifsOf(dev).filter((i) => i.ps.on)
  return `Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action\n               (Count)       (Count)        (Count)\n--------------------------------------------------------------------\n${rows.map((i) => `${shortIf(i.name).padStart(11)}${String(i.ps.max).padStart(13)}${String(i.ps.macs.length + i.ps.learned.length).padStart(13)}${String(i.ps.count).padStart(17)}${VIOL[i.ps.violation].padStart(20)}\n`).join('')}----------------------------------------------------------------------\n`
}, SW)
show('port-security interface <i:if>', (c, a, dev, calc) => {
  const i = pickIf(c, a.i)
  if (!i) return
  const { ps } = i
  const rows = [['Port Security', ps.on ? 'Enabled' : 'Disabled'], ['Port Status', !ps.on ? 'Secure-down' : i.err ? 'Secure-shutdown' : calc.l2.up.get(i) ? 'Secure-up' : 'Secure-down'], ['Violation Mode', VIOL[ps.violation]], ['Aging Time', `${ps.aging} mins`], ['Aging Type', ps.agingType === 'inactivity' ? 'Inactivity' : 'Absolute'], ['SecureStatic Address Aging', ps.agingStatic ? 'Enabled' : 'Disabled'], ['Maximum MAC Addresses', ps.max], ['Total MAC Addresses', ps.macs.length + ps.learned.length], ['Configured MAC Addresses', ps.macs.filter((m) => !m.sticky).length], ['Sticky MAC Addresses', ps.macs.filter((m) => m.sticky).length], ['Last Source Address:Vlan', `${ps.last ?? '0000.0000.0000'}:${ps.last ? i.sw.access : 0}`], ['Security Violation Count', ps.count]]
  return rows.map(([k, v]) => `${k.padEnd(27)}: ${v}\n`).join('')
}, SW)
show('port-security address', (c, a, dev) => `               Secure Mac Address Table\n-----------------------------------------------------------------------------\nVlan    Mac Address       Type                          Ports   Remaining Age\n                                                                   (mins)\n----    -----------       ----                          -----   -------------\n${ifsOf(dev).filter((i) => i.ps.on).flatMap((i) => [...i.ps.macs.map((m) => [m.mac, m.sticky ? 'SecureSticky' : 'SecureConfigured']), ...i.ps.learned.map((m) => [m, 'DynamicConfigured'])].map(([m, t]) => `${String(i.sw.access).padStart(4)}    ${m}    ${t.padEnd(30)}${shortIf(i.name).padEnd(8)}     -\n`)).join('')}-----------------------------------------------------------------------------\n`, SW)
show('vtp status', (c, a, dev) => {
  const v = dev.vtp
  return [['VTP Version capable', '1 to 2'], ['VTP version running', v.version], ['VTP Domain Name', v.domain ?? ''], ['VTP Pruning Mode', 'Disabled'], ['VTP Traps Generation', 'Disabled'], ['Device ID', dev.mac]].map(([k, x]) => `${k.padEnd(32)}: ${x}\n`).join('') + `Configuration last modified by 0.0.0.0 at 0-0-00 00:00:00\n\nFeature VLAN : \n--------------\n` + [['VTP Operating Mode', v.mode[0].toUpperCase() + v.mode.slice(1)], ['Maximum VLANs supported locally', 255], ['Number of existing VLANs', dev.vlans.size + 4], ['Configuration Revision', v.mode === 'transparent' ? 0 : v.rev]].map(([k, x]) => `${k.padEnd(32)}: ${x}\n`).join('')
}, SW)
show('vtp password', (c, a, dev) => (dev.vtp.password ? `VTP Password: ${dev.vtp.password}\n` : 'The VTP password is not configured.\n'), SW)
show('ip dhcp snooping', (c, a, dev) => `Switch DHCP snooping is ${dev.snoop.on ? 'enabled' : 'disabled'}\nDHCP snooping is configured on following VLANs:\n${vlanStr(dev.snoop.vlans) || 'none'}\nInsertion of option 82 is ${dev.snoop.option82 ? 'enabled' : 'disabled'}\nInterface                  Trusted    Rate limit (pps)\n-----------------------    -------    ----------------\n${ifsOf(dev).filter((i) => i.snoopTrust || i.extra.some((l) => l.startsWith('ip dhcp snooping limit'))).map((i) => `${i.name.padEnd(27)}${(i.snoopTrust ? 'yes' : 'no').padEnd(11)}${i.extra.map((l) => /limit rate (\d+)/.exec(l)?.[1]).find(Boolean) ?? 'unlimited'}\n`).join('')}`, SW)
show('ip dhcp snooping binding', (c, a, dev, calc) => {
  const rows = [...calc.leases].flatMap(([i, l]) => {
    const hop = calc.l2.segment([...i.dev.ifs.values()].find((x) => x === i)).flatMap((s) => s.hops).find((h) => h.lp.dev === dev)
    return hop && dev.snoop.on && dev.snoop.vlans.has(hop.vlan) ? [[i.mac.replace(/\./g, '').toUpperCase().match(/../g).join(':'), ipStr(l.ip), 86400, 'dhcp-snooping', hop.vlan, hop.lp.ifc.name]] : []
  })
  return table([20, 17, 12, 15, 6], [['MacAddress', 'IpAddress', 'Lease(sec)', 'Type', 'VLAN', 'Interface'], ...rows]) + `Total number of bindings: ${rows.length}\n`
}, SW)
show('ip arp inspection [vlan <v:vlans>]', (c, a, dev) => {
  const v = dev.extra.map((l) => /^ip arp inspection vlan (.+)$/.exec(l)?.[1]).filter(Boolean).join(',')
  return `Source Mac Validation      : Disabled\nDestination Mac Validation : Disabled\nIP Address Validation      : Disabled\n\n Vlan     Configuration    Operation   ACL Match          Static ACL\n ----     -------------    ---------   ---------          ----------\n${v ? v.split(',').map((x) => ` ${x.padStart(4)}     Enabled          Active\n`).join('') : ''}`
}, SW)

/* ── OSPF ── */
const ospfOf = (dev, calc, six) => (six ? calc.ospf6 : calc.ospf).filter((i) => i.dev === dev)
const STATE = (p) => `${p.state}/${p.role}`
for (const six of [false, true]) {
  const v = six ? 'ipv6' : 'ip'
  show(`${v} ospf neighbor [(detail|<i:if>)]`, (c, a, dev, calc) => {
    const rows = ospfOf(dev, calc, six).flatMap((inst) => inst.ifs.filter((x) => !a.i || x.ifc.name === a.i).flatMap((x) => x.peers.filter((p) => !p.why).map((p) => [x, p])))
    if (a.detail) return rows.map(([x, p]) => ` Neighbor ${rid(p.inst.rid)}, interface address ${six ? ip6Str(llOf(p.x.ifc)) : ipStr(p.x.me.ip)}\n    In the area ${x.area} via interface ${x.ifc.name}\n    Neighbor priority is ${p.x.prio}, State is ${p.state}, 6 state changes\n`).join('')
    if (!rows.length) return ''
    return '\n' + table([16, 6, 16, 12, 16], [['Neighbor ID', 'Pri', 'State', 'Dead Time', six ? 'Interface ID' : 'Address', 'Interface'], ...rows.map(([x, p]) => [rid(p.inst.rid), x.type === 'broadcast' ? p.x.prio : 0, STATE(p).replace('/-', '/  -'), '00:00:3' + (p.x.ifc.index % 10), six ? p.x.ifc.index : ipStr(p.x.me.ip), x.ifc.name])])
  }, R)
  show(`${v} ospf interface [(brief|<i:if>)]`, (c, a, dev, calc) => {
    const list = ospfOf(dev, calc, six).flatMap((inst) => inst.ifs.filter((x) => !a.i || x.ifc.name === a.i).map((x) => [inst, x]))
    const st = (inst, x) => (x.type === 'broadcast' ? (x.dr === inst ? 'DR' : x.bdr === inst ? 'BDR' : x.peers.length || x.dr ? 'DROTHER' : 'WAITING') : x.type === 'loopback' ? 'LOOP' : 'P2P')
    const near = (x) => x.peers.filter((p) => !p.why)
    if (a.brief) return table([13, 6, 16, 19, 6, 6], [['Interface', 'PID', 'Area', six ? 'Intf ID' : 'IP Address/Mask', 'Cost', 'State', 'Nbrs F/C'], ...list.map(([i, x]) => [shortIf(x.ifc.name), i.proc.id, x.area, six ? x.ifc.index : `${ipStr(x.me.ip)}/${x.me.len}`, x.cost, st(i, x), `${near(x).filter((p) => p.state === 'FULL').length}/${near(x).length}`])])
    if (a.i && !list.length) return `%OSPF: OSPF not enabled on ${a.i}\n`
    const who = (label, inst, x, me) => {
      if (!me) return `  No ${label.toLowerCase()} on this network\n`
      const y = me === inst ? x : near(x).find((p) => p.inst === me)?.x
      return `  ${label} (ID) ${rid(me.rid)}, Interface address ${y ? (six ? ip6Str(llOf(y.ifc)) : ipStr(y.me.ip)) : '0.0.0.0'}\n`
    }
    return list.map(([inst, x]) => `${x.ifc.name} is up, line protocol is up\n  ${six ? `Link Local Address ${ip6Str(llOf(x.ifc))}, Interface ID ${x.ifc.index}\n  Area ${x.area}, Process ID ${inst.proc.id}` : `Internet address is ${ipStr(x.me.ip)}/${x.me.len}, Area ${x.area}\n  Process ID ${inst.proc.id}`}, Router ID ${rid(inst.rid)}, Network Type ${x.type.toUpperCase()}, Cost: ${x.cost}\n${x.type === 'loopback' ? '  Loopback interface is treated as a stub Host\n' : `  Transmit Delay is 1 sec, State ${st(inst, x)}, Priority ${x.prio}\n${x.type === 'broadcast' ? who('Designated Router', inst, x, x.dr) + who('Backup Designated Router', inst, x, x.bdr) : ''}  Timer intervals configured, Hello ${x.hello}, Dead ${x.dead}, Wait ${x.dead}, Retransmit 5\n    ${x.passive ? 'No Hellos (Passive interface)' : 'Hello due in 00:00:05'}\n  Neighbor Count is ${near(x).length}, Adjacent neighbor count is ${near(x).filter((p) => p.state === 'FULL').length}\n${near(x).map((p) => `    Adjacent with neighbor ${rid(p.inst.rid)}${p.role === 'DR' ? '  (Designated Router)' : p.role === 'BDR' ? '  (Backup Designated Router)' : ''}\n`).join('')}  Suppress hello for 0 neighbor(s)\n${x.auth === 'message-digest' ? `  Message digest authentication enabled\n    Youngest key id is ${Object.keys(x.ifc.ospf.md5).pop() ?? 0}\n` : x.auth ? '  Simple password authentication enabled\n' : ''}`}`).join('')
  }, R)
  show(`${v} ospf [<p:1-65535>]`, (c, a, dev, calc) => ospfOf(dev, calc, six).filter((i) => !a.p || String(i.proc.id) === String(a.p)).map((i) => ` Routing Process "${six ? 'ospfv3' : 'ospf'} ${i.proc.id}" with ID ${rid(i.rid)}\n Supports only single TOS(TOS0) routes\n${i.abr ? ` It is an area border router\n` : ''}${i.ext.length ? ' It is an autonomous system boundary router\n' : ''} Reference bandwidth unit is ${i.proc.refBw} mbps\n Number of areas in this router is ${i.areas.size}\n${[...i.areas].sort((x, y) => x - y).map((n) => `    Area ${n === 0 ? 'BACKBONE(0)' : n}\n        Number of interfaces in this area is ${i.ifs.filter((x) => x.area === n).length}\n        ${i.proc.areas.get(n)?.type ? `It is a ${i.proc.areas.get(n).type} area` : 'Area is a normal area'}\n        Area has ${i.proc.areas.get(n)?.auth ? (i.proc.areas.get(n).auth === 'simple' ? 'simple password' : 'message digest') : 'no'} authentication\n`).join('')}`).join('\n'), R)
  show(`${v} ospf database`, (c, a, dev, calc) => ospfOf(dev, calc, six).map((i) => `            OSPF Router with ID (${rid(i.rid)}) (Process ID ${i.proc.id})\n${[...i.areas].sort((x, y) => x - y).map((n) => {
    const rs = [...(i.spf?.get(n)?.keys() ?? [])].sort((x, y) => x.rid - y.rid)
    const nets = rs.flatMap((r) => r.ifs.filter((x) => x.area === n && x.type === 'broadcast' && x.dr === r && x.peers.some((p) => !p.why)).map((x) => [six ? x.ifc.index : ipStr(x.me.ip), rid(r.rid)]))
    return `\n                Router Link States (Area ${n})\n\n${table([16, 16, 12, 11, 9], [['Link ID', 'ADV Router', 'Age', 'Seq#', 'Checksum', 'Link count'], ...rs.map((r) => [rid(r.rid), rid(r.rid), 100, '0x80000003', '0x00abcd', r.ifs.filter((x) => x.area === n).length])])}${nets.length ? `\n                Net Link States (Area ${n})\n\n${table([16, 16, 12, 11], [['Link ID', 'ADV Router', 'Age', 'Seq#', 'Checksum'], ...nets.map((x) => [...x, 100, '0x80000002', '0x00bcde'])])}` : ''}`
  }).join('')}`).join('\n'), R)
}

/* ── EIGRP ── */
for (const six of [false, true]) {
  const v = six ? 'ipv6' : 'ip'
  const insts = (dev, calc) => (six ? calc.eigrp6 : calc.eigrp).filter((i) => i.dev === dev)
  const addr = (y) => (six ? ip6Str(llOf(y.ifc)) : ipStr(y.me.ip))
  show(`${v} eigrp neighbors [detail]`, (c, a, dev, calc) => insts(dev, calc).map((i) => `IP${six ? 'v6' : ''}-EIGRP neighbors for process ${i.proc.id}\n${table([4, 16, 16, 6, 10, 8, 7, 5], [['H', 'Address', 'Interface', 'Hold', 'Uptime', 'SRTT', 'RTO', 'Q', 'Seq'], ...i.nbrs.map((n, k) => [k, addr(n.y), shortIf(n.x.ifc.name), 12, '00:10:00', 40, 1000, 0, 7])])}`).join('\n'), R)
  show(`${v} eigrp interfaces [detail]`, (c, a, dev, calc) => insts(dev, calc).map((i) => `IP${six ? 'v6' : ''}-EIGRP interfaces for process ${i.proc.id}\n\n${table([16, 8, 14, 8, 14], [['Interface', 'Peers', 'Xmit Queue', 'SRTT', 'Pacing Time', 'Pending Routes'], ...i.ifs.filter((x) => !x.passive).map((x) => [shortIf(x.ifc.name), i.nbrs.filter((n) => n.x === x).length, '0/0', 1236, '0/10', 0])])}`).join('\n'), R)
  show(`${v} eigrp topology [all-links]`, (c, a, dev, calc) => insts(dev, calc).map((i) => `IP${six ? 'v6' : ''}-EIGRP Topology Table for AS ${i.proc.id}/ID(${rid(i.rid)})\n\nCodes: P - Passive, A - Active, U - Update, Q - Query, R - Reply,\n       r - Reply status\n\n${[...i.table.values()].map((r) => {
    const paths = r.cands.filter((x) => a['all-links'] || x.metric === r.metric || x.rd < r.metric)
    return `P ${pfx(r.net, r.len)}, ${r.best.length} successors, FD is ${r.metric}\n${paths.map((x) => `         via ${x.nbr ? `${addrStr(x.ip)} (${x.metric}/${x.rd}), ${x.ifc.name}` : x.ext ? `Redistributed (${x.metric}/0)` : `Connected, ${x.ifc?.name ?? 'Null0'}`}\n`).join('')}`
  }).join('')}`).join('\n'), R)
}

show('ip protocols', (c, a, dev, calc) => {
  const passive = (i) => { const p = i.ifs.filter((x) => x.passive && x.ifc.kind !== 'lo').map((x) => `    ${x.ifc.name}\n`); return p.length ? `  Passive Interface(s):\n${p.join('')}` : '' }
  const src = (peers) => `  Routing Information Sources:\n    Gateway         Distance      Last Update\n${peers.join('')}`
  const redist = (p) => p.redist.map((r) => `${r.proto}${r.id ? ' ' + r.id : ''}`).join(', ')
  const part = []
  for (const i of calc.ospf.filter((x) => x.dev === dev)) part.push(`Routing Protocol is "ospf ${i.proc.id}"\n  Outgoing update filter list for all interfaces is not set\n  Incoming update filter list for all interfaces is not set\n  Router ID ${rid(i.rid)}\n${i.ext.length ? '  It is an autonomous system boundary router\n' : ''}${i.proc.redist.length ? `  Redistributing External Routes from,\n    ${redist(i.proc)}\n` : ''}  Number of areas in this router is ${i.areas.size}. ${i.areas.size - [...i.areas].filter((n) => i.proc.areas.get(n)?.type).length} normal ${[...i.areas].filter((n) => i.proc.areas.get(n)?.type === 'stub').length} stub ${[...i.areas].filter((n) => i.proc.areas.get(n)?.type === 'nssa').length} nssa\n  Maximum path: 4\n  Routing for Networks:\n${i.proc.nets.map((n) => `    ${ipStr(n.ip)} ${ipStr(n.wild)} area ${n.area}\n`).join('')}${passive(i)}${src([...new Set(i.nbrs.map((n) => n.inst.rid))].map((r) => `    ${rid(r).padEnd(16)}${i.proc.distance ?? 110}      00:10:00\n`))}  Distance: (default is ${i.proc.distance ?? 110})\n`)
  for (const i of calc.eigrp.filter((x) => x.dev === dev)) part.push(`Routing Protocol is "eigrp  ${i.proc.id} "\n  Outgoing update filter list for all interfaces is not set\n  Incoming update filter list for all interfaces is not set\n  Default networks flagged in outgoing updates\n  Default networks accepted from incoming updates\n  EIGRP metric weight K1=1, K2=0, K3=1, K4=0, K5=0\n  EIGRP maximum hopcount 100\n  EIGRP maximum metric variance ${i.proc.variance ?? 1}\n  Redistributing: eigrp ${i.proc.id}${i.proc.redist.length ? ', ' + redist(i.proc) : ''}\n  Automatic network summarization is ${i.proc.autoSummary ? '' : 'not '}in effect\n  Maximum path: 4\n  Routing for Networks:\n${i.proc.nets.map((n) => `     ${ipStr(n.ip)}${n.wild === null ? '' : '/' + (32 - Math.round(Math.log2(n.wild + 1)))}\n`).join('')}${passive(i)}${src(i.nbrs.map((n) => `    ${ipStr(n.y.me.ip).padEnd(16)}90            00:10:00\n`))}  Distance: internal 90 external 170\n`)
  for (const i of calc.rip.filter((x) => x.dev === dev)) part.push(`Routing Protocol is "rip"\nSending updates every 30 seconds, next due in 12 seconds\nInvalid after 180 seconds, hold down 180, flushed after 240\nOutgoing update filter list for all interfaces is not set\nIncoming update filter list for all interfaces is not set\nRedistributing: rip${i.proc.redist.length ? ', ' + redist(i.proc) : ''}\nDefault version control: send version ${i.proc.version ?? 1}, receive ${i.proc.version ? 'version ' + i.proc.version : 'any version'}\n${table([22, 6, 6], [['  Interface', 'Send', 'Recv', 'Triggered RIP  Key-chain'], ...i.ifs.map((x) => ['  ' + x.ifc.name, x.send, x.recv || '1 2', ''])])}Automatic network summarization is ${i.proc.autoSummary === false ? 'not ' : ''}in effect\nMaximum path: 4\nRouting for Networks:\n${i.proc.nets.map((n) => `    ${ipStr(n)}\n`).join('')}${passive(i)}${src(i.nbrs.map((n) => `    ${ipStr(n.y.me.ip).padEnd(16)}120           00:00:12\n`))}Distance: (default is ${i.proc.distance ?? 120})\n`)
  return part.join('\n')
}, R)
show('ipv6 protocols', (c, a, dev, calc) => `IPv6 Routing Protocol is "connected"\nIPv6 Routing Protocol is "ND"\nIPv6 Routing Protocol is "static"\n${[['ospf6', 'ospf'], ['eigrp6', 'eigrp'], ['rip6', 'rip']].flatMap(([k, n]) => calc[k].filter((i) => i.dev === dev).map((i) => `IPv6 Routing Protocol is "${n} ${i.proc.id}"\n  Interfaces:\n${i.ifs.map((x) => `    ${x.ifc.name}\n`).join('')}`)).join('')}`, R)
show('ip rip database', (c, a, dev, calc) => calc.rip.filter((i) => i.dev === dev).flatMap((i) => [...i.table.values()]).map((r) => `${pfx(r.net, r.len)}\n${r.best.map((b) => (b.nbr ? `    [${r.metric}] via ${ipStr(b.ip)}, 00:00:12, ${b.ifc.name}\n` : `    directly connected, ${b.ifc?.name ?? 'Null0'}\n`)).join('')}`).join(''), R)

/* ── access lists, NAT, DHCP, HSRP ── */
const aclText = (a) => `${a.type === '6' ? 'IPv6' : a.type === 'std' ? 'Standard IP' : 'Extended IP'} access list ${a.name}\n${a.entries.filter((e) => e.remark === undefined).map((e) => (a.type === '6' ? `    ${aceText(e)} sequence ${e.seq}\n` : `    ${e.seq} ${a.type === 'std' && e.src.wild === 0 ? `${e.act} host ${ipStr(e.src.ip)}${e.log ? ' log' : ''}` : aceText(e)}\n`)).join('')}`
const listAcls = (c, name, maps) => maps.flatMap((m) => [...m.values()]).filter((x) => !name || x.name === name).map(aclText).join('')
show('access-lists [<n:acl>]', (c, a, dev) => listAcls(c, a.n, [dev.acls, dev.acls6]))
show('ip access-lists [<n:acl>]', (c, a, dev) => listAcls(c, a.n, [dev.acls]))
show('ipv6 access-list [<n:word>]', (c, a, dev) => listAcls(c, a.n, [dev.acls6]))

const natRows = (dev, calc) => {
  const at = (ip, p) => `${ipStr(ip)}${p === undefined ? '' : ':' + p}`
  const rows = []
  for (const e of dev.natTable) rows.push([e.proto, at(e.ig, e.igp), at(e.il, e.ilp), at(e.ol, e.proto === 'icmp' ? e.ilp : e.olp), at(e.ol, e.proto === 'icmp' ? e.ilp : e.olp)])
  for (const s of dev.nat.statics) {
    const ig = s.ifc ? addrsOf(calc, dev.ifs.get(s.ifc) ?? {}, false)[0]?.ip ?? 0 : s.ig
    rows.push([s.proto ?? '---', at(ig, s.proto ? s.igp : undefined), at(s.il, s.proto ? s.ilp : undefined), '---', '---'])
  }
  return rows
}
show('ip nat translations [verbose]', (c, a, dev, calc) => {
  const rows = natRows(dev, calc)
  return rows.length ? table([4, 19, 19, 19], [['Pro', 'Inside global', 'Inside local', 'Outside local', 'Outside global'], ...rows]) : ''
}, R)
show('ip nat statistics', (c, a, dev, calc) => {
  const side = (s) => ifsOf(dev).filter((i) => i.nat === s).map((i) => i.name).join(', ')
  const n = natRows(dev, calc).length
  return `Total translations: ${n} (${dev.nat.statics.length} static, ${n - dev.nat.statics.length} dynamic, ${dev.natTable.filter((e) => e.pat).length} extended)\nOutside Interfaces: ${side('outside')}\nInside Interfaces: ${side('inside')}\nHits: ${dev.natTable.length}  Misses: ${dev.natTable.length}\nExpired translations: 0\nDynamic mappings:\n${dev.nat.rules.map((r) => `-- Inside Source\naccess-list ${r.acl} ${r.pool ? `pool ${r.pool}` : `interface ${r.ifc}`} refCount ${dev.natTable.filter((e) => e.rule === r).length}\n${dev.nat.pools.has(r.pool) ? (({ name, start, end, len }) => ` pool ${name}: netmask ${ipStr(lenMask(len))}\n       start ${ipStr(start)} end ${ipStr(end)}\n       type generic, total addresses ${end - start + 1}\n`)(dev.nat.pools.get(r.pool)) : ''}`).join('')}`
}, R)
const leasesOf = (dev, calc) => [...calc.leases].filter(([, l]) => l.dev === dev)
show('ip dhcp binding', (c, a, dev, calc) => table([17, 24, 24], [['IP address', 'Client-ID/', 'Lease expiration', 'Type'], ['', 'Hardware address'], ...leasesOf(dev, calc).map(([i, l]) => [ipStr(l.ip), i.mac.toUpperCase(), '--', l.pool.mac ? 'Manual' : 'Automatic'])]), R)
show('ip dhcp pool [<n:word>]', (c, a, dev, calc) => [...dev.dhcp.pools.values()].filter((p) => p.net !== null && (!a.n || p.name === a.n)).map((p) => {
  const size = 2 ** (32 - p.len) - 2
  const n = leasesOf(dev, calc).filter(([, l]) => l.pool === p).length
  const last = p.net + size
  return `\nPool ${p.name} :\n Utilization mark (high/low)    : 100 / 0\n Subnet size (first/next)       : 0 / 0\n Total addresses                : ${size}\n Leased addresses               : ${n}\n Excluded addresses             : ${dev.dhcp.excluded.length}\n Pending event                  : none\n\n 1 subnet is currently in the pool\n Current index        IP address range                    Leased/Excluded/Total\n ${ipStr(p.net + 1).padEnd(21)}${`${ipStr(p.net + 1)} - ${ipStr(last)}`.padEnd(36)}${n} / ${dev.dhcp.excluded.length} / ${size}\n`
}).join(''), R)
show('ip dhcp (conflict|server statistics)', () => '', R)
show('ipv6 dhcp pool', (c, a, dev, calc) => [...dev.dhcp6.values()].map((p) => `DHCPv6 pool: ${p.name}\n${p.prefix ? `  Address allocation prefix: ${pfx(p.prefix.ip, p.prefix.len)}\n` : ''}${p.dnss.map((d) => `  DNS server: ${ip6Str(d)}\n`).join('')}${p.domain ? `  Domain name: ${p.domain}\n` : ''}  Active clients: ${[...calc.auto6.values()].filter((x) => x.router.ip6.pool === p.name && x.router.dev === dev).length}\n`).join(''), R)
show('ipv6 dhcp (binding|interface)', () => '', R)
const groupsOf = (dev, calc) => ifsOf(dev).flatMap((i) => (calc.hsrp.get(i) ?? []).map((g) => [i, g]))
const peerIp = (calc, p, g) => (!p ? 'unknown' : p === g ? 'local' : ipStr(addrsOf(calc, p.ifc, false)[0].ip))
show('standby brief', (c, a, dev, calc) => `                     P indicates configured to preempt.\n                     |\n${table([12, 5, 4, 2, 9, 16, 16], [['Interface', 'Grp', 'Pri', 'P', 'State', 'Active', 'Standby', 'Virtual IP'], ...groupsOf(dev, calc).map(([i, g]) => [shortIf(i.name), g.id, g.prio, g.cfg.preempt ? 'P' : '', g.state, peerIp(calc, g.activePeer, g), peerIp(calc, g.standbyPeer, g), g.vip === null ? 'unknown' : ipStr(g.vip)])])}`)
show('standby [<i:if>]', (c, a, dev, calc) => groupsOf(dev, calc).filter(([i]) => !a.i || i.name === a.i).map(([i, g]) => `${i.name} - Group ${g.id}${i.hsrpVersion === 2 ? ' (version 2)' : ''}\n  State is ${g.state}\n  Virtual IP address is ${g.vip === null ? 'unknown' : ipStr(g.vip)}\n  Active virtual MAC address is ${i.hsrpVersion === 2 ? '0000.0c9f.f' + g.id.toString(16).padStart(3, '0') : '0000.0c07.ac' + g.id.toString(16).padStart(2, '0')}\n  Hello time 3 sec, hold time 10 sec\n  Preemption ${g.cfg.preempt ? 'enabled' : 'disabled'}\n  Active router is ${peerIp(calc, g.activePeer, g)}\n  Standby router is ${peerIp(calc, g.standbyPeer, g)}\n  Priority ${g.prio} (configured ${g.cfg.prio ?? 100})\n${g.cfg.track.map((t) => `    Track ${t.obj ? 'object ' + t.obj : 'interface ' + t.ifc} decrement ${t.dec ?? 10}\n`).join('')}  Group name is hsrp-${shortIf(i.name)}-${g.id} (default)\n`).join(''))
show('track [<n:1-1000>]', (c, a, dev, calc) => [...dev.tracks].filter(([n]) => !a.n || +n === a.n).map(([n, t]) => `Track ${n}\n  Interface ${t.ifc} ${t.what}\n  ${t.what} is ${calc.l2.up.get(dev.ifs.get(t.ifc)) ? 'Up' : 'Down'}\n`).join(''))

/* ── neighbours ── */
const PLATFORM = { router: ['ISR4300', 'R', 'R', 'Router'], switch: ['2960', 'S I', 'B', 'Switch'], l3switch: ['3650', 'S I', 'B,R', 'Router, Switch'] }
const discover = (dev, cdp) => ifsOf(dev).filter((i) => i.kind === 'phys' && i.link && !i.shutdown && !i.link.shutdown && !i.err && !i.link.err && !isHost(i.link.dev) && (cdp ? i.cdp && i.link.cdp && i.link.dev.cdp : i.lldpRx !== false && i.link.lldpTx !== false && i.link.dev.lldp))
const cdpIf = (name) => name.replace(/^([A-Z][a-z]{2})[A-Za-z-]*/, '$1 ')
const peerName = (d) => d.hostname
const ipOf = (calc, i) => addrsOf(calc, i, false)[0]?.ip ?? addrsOf(calc, i.dev.ifs.get('Vlan1') ?? {}, false)[0]?.ip
show('cdp neighbors', (c, a, dev) => (dev.cdp ? `Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge\n                  S - Switch, H - Host, I - IGMP, r - Repeater, P - Phone\n${table([13, 17, 11, 12, 10], [['Device ID', 'Local Intrfce', 'Holdtme', 'Capability', 'Platform', 'Port ID'], ...discover(dev, true).map((i) => [peerName(i.link.dev), cdpIf(i.name), 150, PLATFORM[i.link.dev.kind][1], PLATFORM[i.link.dev.kind][0], cdpIf(i.link.name)])])}` : '% CDP is not enabled\n'))
show('cdp (neighbors detail|entry <e:word>)', (c, a, dev, calc) => (dev.cdp ? discover(dev, true).filter((i) => !a.e || a.e === '*' || a.e === i.link.dev.hostname).map((i) => `\nDevice ID: ${peerName(i.link.dev)}\nEntry address(es): \n${ipOf(calc, i.link) !== undefined ? `  IP address : ${ipStr(ipOf(calc, i.link))}\n` : ''}Platform: cisco ${PLATFORM[i.link.dev.kind][0]}, Capabilities: ${PLATFORM[i.link.dev.kind][3]}\nInterface: ${i.name}, Port ID (outgoing port): ${i.link.name}\nHoldtime: 150\n\nVersion :\nCisco IOS Software, Version 15.4\n\nadvertisement version: 2\nDuplex: full\n---------------------------\n`).join('') : '% CDP is not enabled\n'))
show('cdp [interface [<i:if>]]', (c, a, dev) => (!dev.cdp ? '% CDP is not enabled\n' : a.interface ? ifsOf(dev).filter((i) => i.kind === 'phys' && i.cdp && (!a.i || i.name === a.i)).map((i) => `${i.name} is ${i.shutdown ? 'administratively down' : 'up'}\n  Sending CDP packets every 60 seconds\n  Holdtime is 180 seconds\n`).join('') : 'Global CDP information:\n    Sending CDP packets every 60 seconds\n    Sending a holdtime value of 180 seconds\n    Sending CDPv2 advertisements is enabled\n'))
show('lldp neighbors', (c, a, dev) => {
  if (!dev.lldp) return '% LLDP is not enabled\n'
  const list = discover(dev, false)
  return `Capability codes:\n    (R) Router, (B) Bridge, (T) Telephone, (C) DOCSIS Cable Device\n    (W) WLAN Access Point, (P) Repeater, (S) Station, (O) Other\n${table([20, 15, 11, 16], [['Device ID', 'Local Intf', 'Hold-time', 'Capability', 'Port ID'], ...list.map((i) => [peerName(i.link.dev), shortIf(i.name), 120, PLATFORM[i.link.dev.kind][2], shortIf(i.link.name)])])}\nTotal entries displayed: ${list.length}\n`
})
show('lldp neighbors detail', (c, a, dev, calc) => (dev.lldp ? discover(dev, false).map((i) => `------------------------------------------------\nChassis id: ${i.link.mac}\nPort id: ${shortIf(i.link.name)}\nPort Description: ${i.link.desc || i.link.name}\nSystem Name: ${peerName(i.link.dev)}\n\nSystem Description:\nCisco IOS Software, Version 15.4\nTime remaining: 90 seconds\nSystem Capabilities: ${PLATFORM[i.link.dev.kind][2]}\nEnabled Capabilities: ${PLATFORM[i.link.dev.kind][2]}\nManagement Addresses${ipOf(calc, i.link) !== undefined ? `:\n    IP: ${ipStr(ipOf(calc, i.link))}` : ' - not advertised'}\n`).join('') + `\nTotal entries displayed: ${discover(dev, false).length}\n` : '% LLDP is not enabled\n'))
show('lldp', (c, a, dev) => (dev.lldp ? 'Global LLDP Information:\n    Status: ACTIVE\n    LLDP advertisements are sent every 30 seconds\n    LLDP hold time advertised is 120 seconds\n    LLDP interface reinitialisation delay is 2 seconds\n' : '% LLDP is not enabled\n'))
show('(arp|ip arp) [<x:word>]', (c, a, dev, calc) => {
  const own = ifsOf(dev).filter((i) => calc.l2.up.get(i) && i.type !== 'Serial' && !['lo', 'tun'].includes(i.kind)).flatMap((i) => addrsOf(calc, i, false).map((x) => ['Internet', ipStr(x.ip), '-', i.mac.toUpperCase(), 'ARPA', i.name]))
  const rest = [...dev.arp].map(([ip, e]) => ['Internet', ipStr(ip), 1, e.mac.toUpperCase(), 'ARPA', e.ifc])
  return table([10, 17, 10, 17, 7], [['Protocol', 'Address', 'Age (min)', 'Hardware Addr', 'Type', 'Interface'], ...own, ...rest].filter((r, k) => !k || !a.x || r.includes(a.x)))
})

/* ── system ── */
show('version', (c, a, dev) => {
  const n = (t) => [...dev.ifs.values()].filter((i) => i.kind === 'phys' && i.type === t).length
  const boot = dev.bootConfreg === dev.confreg ? dev.confreg : `${dev.bootConfreg} (will be ${dev.confreg} at next reload)`
  return `Cisco IOS Software, ${PLATFORM[dev.kind][0]} Software, Version 15.4, RELEASE SOFTWARE (fc1)\nTechnical Support: http://www.cisco.com/techsupport\n\nROM: Bootstrap program is ${PLATFORM[dev.kind][0]} boot loader\n\n${dev.hostname} uptime is 10 minutes\nSystem returned to ROM by ${dev.boots ? 'reload' : 'power-on'}\n\ncisco ${PLATFORM[dev.kind][0]} processor\nProcessor board ID FDO${String(1000 + dev.index)}\n${['FastEthernet', 'GigabitEthernet', 'TenGigabitEthernet', 'Serial'].filter(n).map((t) => `${n(t)} ${t} interface${n(t) > 1 ? 's' : ''}\n`).join('')}\nConfiguration register is ${boot}\n`
})
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
show('clock [detail]', (c, a, dev) => {
  // The clock advances one second per command: the simulator has no real time, so replays are identical.
  const t = new Date((dev.clock?.ms ?? Date.UTC(1993, 2, 1)) + (c.net.history.length - (dev.clock?.at ?? 0)) * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${dev.clock ? '' : '*'}${t.getUTCHours()}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}.0 UTC ${DAYS[t.getUTCDay()]} ${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()} ${t.getUTCFullYear()}\n`
})
show('users', (c) => {
  const rows = []
  for (const con of c.net.consoles.values()) for (const s of con.stack) if (s.dev === c.dev && !isHost(s.dev)) rows.push([s === c.s ? '*' : '', s.via === 'vty' ? `${rows.length} vty 0` : '0 con 0', s.user ?? '', 'idle', '00:00:00'])
  return table([2, 12, 11, 21, 9], [['', '  Line', 'User', 'Host(s)', 'Idle', 'Location'], ...rows])
})
show('history', (c) => c.s.hist.map((l) => `  ${l}\n`).join(''))
show('privilege', (c) => `Current privilege level is ${c.s.mode === 'priv' ? 15 : 1}\n`)
show('ip ssh', (c, a, dev) => `SSH ${dev.rsa ? 'Enabled' : 'Disabled'} - version ${dev.sshVersion ?? '1.99'}\n${dev.rsa ? '' : '%Please create RSA keys (of at least 768 bits size) to enable SSH v2.\n'}Authentication timeout: ${dev.sshExtra.map((l) => /time-?out (\d+)/.exec(l)?.[1]).find(Boolean) ?? 120} secs; Authentication retries: ${dev.sshExtra.map((l) => /retries (\d+)/.exec(l)?.[1]).find(Boolean) ?? 3}\n`)
show('ssh', () => '%No SSHv2 server connections running.\n%No SSHv1 server connections running.\n')
show('sessions', () => '% No connections open\n')
only('priv', 'crypto key mypubkey rsa', (c, a, dev) => (dev.rsa ? `% Key pair was generated at: 0:0:0 UTC Mar 1 1993\nKey name: ${dev.hostname}.${dev.domainName ?? ''}\n Storage Device: not specified\n Usage: General Purpose Key\n Key is not exportable.\n` : ''))
only('priv', 'crypto (isakmp (sa|policy|key)|ipsec (sa|transform-set|security-association)|map|session) ~ [<x:line>]', () => '')
show('hosts', (c, a, dev) => `Default Domain is ${dev.domainName ?? 'not set'}\nName/address lookup uses domain service\nName servers are ${dev.extra.map((l) => /^ip name-server (.+)/.exec(l)?.[1]).find(Boolean) ?? '255.255.255.255'}\n\nHost                      Port  Flags      Age Type   Address(es)\n${dev.extra.map((l) => /^ip host (\S+) (.+)/.exec(l)).filter(Boolean).map((m) => `${m[1].padEnd(26)}None  (perm, OK)  0   IP      ${m[2]}\n`).join('')}`)
const stored = (pattern, title, re) => show(pattern, (c, a, dev) => {
  const list = dev.extra.filter((l) => re.test(l))
  return `${title}\n${list.map((l) => `  ${l}\n`).join('')}`
})
stored('ntp (status|associations)', 'Clock is unsynchronized, stratum 16, no reference clock', /^ntp /)
stored('logging', 'Syslog logging: enabled (0 messages dropped, 0 messages rate-limited, 0 flushes, 0 overruns)', /^logging /)
stored('snmp', 'SNMP agent', /^snmp-server /)
stored('aaa (servers|sessions|local user lockout)', 'AAA', /^(aaa|radius|tacacs)/)
const blocks = (pattern, re) => show(pattern, (c, a, dev) => [...dev.blocks.values()].filter((b) => re.test(b.h)).map((b) => [b.h, ...b.body.map((l) => '  ' + l.trim())].join('\n') + '\n').join(''))
blocks('route-map', /^route-map/)
blocks('policy-map', /^policy-map/)
blocks('class-map', /^class-map/)
blocks('key chain', /^key chain/)
blocks('ip sla (configuration|statistics|summary)', /^ip sla/)
show('(flash:|processes|memory|inventory|environment|platform|license|diag|boot|sdm prefer|protocols|line|terminal|buffers|tcp brief|udp|errdisable recovery|storm-control|monitor|power inline|dtp|bgp|ip bgp|ip traffic|ip cef|debugging|tech-support|archive|redundancy|zone security|zone-pair security|parser view|login|control-plane host open-ports) ~ [<x:line>]', () => '% This show command is not simulated.\n')
