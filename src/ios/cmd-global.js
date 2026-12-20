// Global configuration mode, VLAN, line and the security blocks.
import { cmd, TYPES } from './grammar.js'

import { md5crypt, untype7 } from './crypt.js'
import { store, block, addVlan, bumpVtp, put } from './cmd-base.js'
import { defaultVlanName } from './render.js'

const SUB = 'if vlan line ospf eigrp rip ospf6 eigrp6 rip6 dhcp dhcp6 sacl eacl acl6'
const BLOCKS = 'b:isakmp b:transform b:cmap b:route-map b:keychain b:key b:class-map b:policy b:pclass b:sla b:view b:zone b:zonepair b:any'
export const ALL_SUB = SUB + ' ' + BLOCKS
const CONFIG_I = '%SYS-5-CONFIG_I: Configured from console by console'

cmd(ALL_SUB, 'exit', (c) => {
  if (c.ctx.nest) {
    const { mode, prompt } = c.ctx.parent
    c.go(mode, { block: c.ctx.block, prompt })
  } else c.go('config')
}, { no: false })
cmd('config', 'exit', (c) => { c.go('priv'); c.say(CONFIG_I) }, { no: false })
cmd('config ' + ALL_SUB, 'end', (c) => { c.go('priv'); c.say(CONFIG_I) }, { no: false })

/* ── identity, passwords, banners ── */
cmd('config', 'hostname ~ <name:word>', (c, a) => {
  if (!c.no && !/^[A-Za-z][\w.-]{0,62}$/.test(a.name)) return c.err("% Hostname contains one or more illegal characters.")
  c.dev.hostname = c.no ? (c.dev.kind === 'router' ? 'Router' : 'Switch') : a.name
})
cmd('config', 'banner kind=(motd|login|exec) ~ <text:line>', (c, a) => {
  if (c.no) return void delete c.dev.banners[a.kind]
  const delim = a.text.startsWith('^C') ? '^C' : a.text[0]
  const body = a.text.slice(delim.length)
  const end = body.indexOf(delim)
  const set = (t) => { c.dev.banners[a.kind] = t }
  if (end >= 0) return set(body.slice(0, end))
  const rows = body ? [body] : []
  const more = () => c.ask('', (l) => {
    const e = l.indexOf(delim)
    if (e < 0) {
      rows.push(l)
      return more()
    }
    if (e > 0) rows.push(l.slice(0, e))
    set(rows.join('\n'))
    c.net.touch()
    return ''
  })
  if (!c.boot) c.say(`Enter TEXT message.  End with the character '${delim}'.`)
  return more()
})
// -> { v, enc } or null when the type 7 text is invalid
const readPw = (c, a) => {
  const v = a['7'] ? untype7(a.pw) : a.pw
  return v === null ? null : { v, enc: !!a['7'] || c.dev.encrypt }
}
cmd('config', 'enable secret ~ [(0|5|9)] <pw:line>', (c, a) => { c.dev.enableSecret = c.no ? null : a['5'] || a['9'] ? a.pw : md5crypt(a.pw) })
cmd('config', 'enable password ~ [(0|7)] <pw:line>', (c, a) => {
  const p = c.no ? null : readPw(c, a)
  if (!c.no && !p) return c.err('Invalid encrypted password: ' + a.pw)
  c.dev.enablePw = p
})
cmd('config', 'username <u:word> ~ [privilege <p:0-15>] [(how=(password|secret) [(0|5|7|9)] <pw:line>|nopassword)]', (c, a) => {
  if (c.no) return void (c.dev.users.delete(a.u) || c.err(`% Username ${a.u} does not exist`))
  const u = c.dev.users.get(a.u) ?? { name: a.u, priv: null, pw: null, hash: null, enc: false }
  if (a.p !== undefined) u.priv = a.p === 1 ? null : a.p
  if (a.how === 'secret') Object.assign(u, { hash: a['5'] || a['9'] ? a.pw : md5crypt(a.pw), pw: null })
  else if (a.how) {
    const p = readPw(c, a)
    if (!p) return c.err('Invalid encrypted password: ' + a.pw)
    Object.assign(u, { pw: p.v, enc: p.enc, hash: null })
  }
  c.dev.users.set(a.u, u)
})
cmd('config', 'service password-encryption', (c) => {
  const { dev } = c
  dev.encrypt = !c.no
  if (c.no) return
  if (dev.enablePw) dev.enablePw.enc = true
  for (const u of dev.users.values()) u.enc = true
  for (const l of [...dev.lines.con, ...dev.lines.aux, ...dev.lines.vty]) if (l.password) l.password.enc = true
})
cmd('config', 'service timestamps (log|debug) ~ [datetime] [msec] [localtime] [show-timezone] [uptime]', () => {})
store('config', 'service (tcp-keepalives-in|tcp-keepalives-out|sequence-numbers|config)')
cmd('config', 'service dhcp', (c) => { c.dev.dhcp.on = !c.no }, { on: 'rm' })
cmd('config', 'ip domain-lookup', (c) => { c.dev.domainLookup = !c.no })
cmd('config', 'ip domain (lookup|name ~ <n:word>)', (c, a) => {
  if (a.lookup) c.dev.domainLookup = !c.no
  else c.dev.domainName = c.no ? null : a.n
})
cmd('config', 'ip domain-name ~ <n:word>', (c, a) => { c.dev.domainName = c.no ? null : a.n })
store('config', 'ip name-server <a:ips>')
store('config', 'ip host <n:word> <a:ip>')
cmd('config', 'config-register <r:hex>', (c, a) => { c.dev.confreg = c.no ? '0x2102' : a.r })
TYPES.ver = { p: (t, i) => (/^\d+\.\d+$/.test(t[i].t) ? { n: 1, v: t[i].t, c: t[i].t } : null), h: ['WORD', 'Version'] }
cmd('config', 'version <v:ver>', () => {})

/* ── SSH ── */
function makeKeys(c, bits) {
  const name = `${c.dev.hostname}.${c.dev.domainName}`
  const had = c.dev.rsa
  c.dev.rsa = { bits, name }
  c.net.touch()
  return `% The key modulus size is ${bits} bits\n% Generating ${bits} bit RSA keys, keys will be non-exportable...[OK]\n${had ? '' : `*Mar 1 0:0:1.0: %SSH-5-ENABLED: SSH ${bits >= 768 ? '1.99' : '1.5'} has been enabled\n`}`
}
cmd('config', 'crypto key generate rsa [(general-keys|usage-keys)] [label <l:word>] [modulus <m:360-4096>]', (c, a) => {
  const { dev } = c
  if (['Router', 'Switch'].includes(dev.hostname)) return c.err(`% Please define a hostname other than ${dev.hostname}.`)
  if (!dev.domainName) return c.err('% Please define a domain-name first.')
  if (a.m) return makeKeys(c, a.m)
  if (c.boot) return makeKeys(c, 1024)
  c.say(`The name for the keys will be: ${dev.hostname}.${dev.domainName}\nChoose the size of the key modulus in the range of 360 to 4096 for your\n  General Purpose Keys. Choosing a key modulus greater than 512 may take\n  a few minutes.\n`)
  const go = () => c.ask('How many bits in the modulus [512]: ', (l) => {
    const m = l.trim() === '' ? 512 : /^\d+$/.test(l.trim()) ? +l : 0
    return m >= 360 && m <= 4096 ? makeKeys(c, m) : '% A decimal number between 360 and 4096.\n' + go()
  })
  return go()
}, { no: false })
cmd('config', 'crypto key zeroize rsa', (c) => { c.dev.rsa = null; c.say('% All RSA keys will be removed.') }, { no: false })
cmd('config', 'ip ssh version ~ v=(1|2)', (c, a) => {
  if (!c.no && a.v === '2' && !c.boot && (!c.dev.rsa || c.dev.rsa.bits < 768)) {
    c.say('Please create RSA keys (of at least 768 bits size) to enable SSH v2.')
    if (!c.dev.rsa) return
  }
  c.dev.sshVersion = c.no ? null : +a.v
})
cmd('config', 'ip ssh (time-out <t:1-120>|authentication-retries <r:0-5>|source-interface <i:if>|logging events) ~', (c, a) => { put(c.dev.sshExtra, a.$, 3, c.no) })
cmd('config', 'aaa new-model', (c) => { c.dev.aaa = !c.no })
store('config', 'aaa (authentication|authorization|accounting) ~ <x:line>')
store('config', 'aaa group server (radius|tacacs+) <x:line>')
store('config', 'aaa session-id common')
store('config', '(tacacs-server|radius-server) ~ <x:line>')
for (const [head, prompt] of [['radius server <n:word>', 'config-radius-server'], ['tacacs server <n:word>', 'config-server-tacacs']]) cmd('config', head, (c, a) => block(c, a.$, 'b:any', prompt))
store('b:any', '(address|key|single-connection|timeout|server|ip) ~ [<x:line>]', { key: 2 })

/* ── lines ── */
cmd('config', 'line (console|aux) <n:0-0>', (c, a) => { c.go('line', { lines: a.aux ? c.dev.lines.aux : c.dev.lines.con }) })
cmd('config', 'line vty <a:0-15> [<b:0-15>]', (c, a) => {
  const b = a.b ?? a.a
  if (b < a.a) return c.err('% Invalid line range')
  if (c.no) {
    if (a.a < 5) return c.err("% Can't delete last 5 VTY lines")
    c.dev.vtyCount = a.a
    return
  }
  c.dev.vtyCount = Math.max(c.dev.vtyCount, b + 1)
  c.go('line', { lines: c.dev.lines.vty.slice(a.a, b + 1), vty: true })
})
const line = (pattern, fn, opts) => cmd('line', pattern, (c, a) => { for (const l of c.ctx.lines) fn(l, a, c) }, opts)
cmd('line', 'password ~ [(0|7)] <pw:line>', (c, a) => {
  const p = c.no ? null : readPw(c, a)
  if (!c.no && !p) return c.err('Invalid encrypted password: ' + a.pw)
  for (const l of c.ctx.lines) l.password = p && { ...p }
})
cmd('line', 'login ~ [(local|authentication <n:word>)]', (c, a) => {
  if (!c.no && !a.local && !a.n && !c.boot && c.ctx.lines.some((l) => !l.password)) c.say(`% Login disabled on line ${c.ctx.vty ? 1 : 0}, until 'password' is set`)
  for (const l of c.ctx.lines) {
    if (a.n) put(l.extra, a.$, 2, c.no)
    else l.login = c.no ? 'none' : a.local ? 'local' : 'line'
  }
})
line('transport input ~ [(all|none|telnet [ssh]|ssh [telnet])]', (l, a, c) => { l.transport = c.no || a.all ? null : a.none ? ['none'] : ['telnet', 'ssh'].filter((x) => a[x]) })
store('line', 'transport (output|preferred) ~ <x:line>', { key: 2 })
line('exec-timeout ~ <m:0-35791> [<s:0-2147483>]', (l, a, c) => { l.exec = c.no || (a.m === 10 && !a.s) ? null : [a.m, a.s ?? 0] })
line('logging synchronous ~ [<x:line>]', (l, a, c) => { l.sync = !c.no })
line('privilege level ~ <n:0-15>', (l, a, c) => { l.privilege = c.no || a.n === 1 ? null : a.n })
line('access-class ~ <n:acl> dir=(in|out)', (l, a, c) => {
  if (c.no) Object.assign(l, a.dir === 'out' ? { aclOut: null } : { aclIn: null })
  else l[a.dir === 'in' ? 'aclIn' : 'aclOut'] = a.n
})
store('line', '(history size|session-timeout|length|width|stopbits|speed|databits|parity|flowcontrol|session-limit|absolute-timeout|ipv6 access-class|autocommand|rotary) ~ <x:line>')
store('line', 'exec', { neg: true })

/* ── VLANs and VTP ── */
const noClient = (c) => c.dev.vtp.mode === 'client' && !c.boot
cmd('config', 'vlan <v:vlans>', (c, a) => {
  const { dev } = c
  if (noClient(c)) return c.err('VTP VLAN configuration not allowed when device is in CLIENT mode.')
  if (a.v.some((v) => v >= 1002 && v <= 1005)) return c.err('% Default VLAN may not be changed.')
  if (c.no) {
    if (a.v.includes(1)) return c.err('%Default VLAN 1 may not be deleted.')
    for (const v of a.v) if (dev.vlans.delete(v)) bumpVtp(dev)
    return
  }
  for (const v of a.v) addVlan(dev, v)
  c.go('vlan', { vlans: a.v })
}, { on: 'sm' })
cmd('vlan', 'name ~ <n:word>', (c, a) => {
  if (!c.no && a.n.length > 32) return c.err('% VLAN name may not exceed 32 characters.')
  const taken = !c.no && [...c.dev.vlans].find(([v, x]) => x.name === a.n && !c.ctx.vlans.includes(v))
  if (taken || (!c.no && c.ctx.vlans.length > 1)) return c.err(`%VLAN #${taken ? taken[0] : c.ctx.vlans[1]} and #${c.ctx.vlans[0]} have an identical name: ${a.n}`)
  for (const v of c.ctx.vlans) {
    const x = c.dev.vlans.get(v) ?? {}
    x.name = c.no ? defaultVlanName(v) : a.n
    c.dev.vlans.set(v, x)
  }
  bumpVtp(c.dev)
})
cmd('vlan', '(shutdown|state st=(active|suspend))', (c, a) => {
  for (const v of c.ctx.vlans) c.dev.vlans.get(v).shutdown = a.shutdown ? !c.no : a.st === 'suspend' && !c.no
  bumpVtp(c.dev)
})
cmd('config', 'vtp mode ~ m=(server|client|transparent|off)', (c, a) => {
  const m = c.no ? 'server' : a.m
  if (c.dev.vtp.mode === m) return void c.say(`Device mode already VTP ${m.toUpperCase()}.`)
  c.dev.vtp.mode = m
  if (m === 'transparent' || m === 'off') c.dev.vtp.rev = 0
  c.say(`Setting device to VTP ${m.toUpperCase()} mode.`)
}, { on: 'sm' })
cmd('config', 'vtp domain <d:word>', (c, a) => {
  if (c.dev.vtp.domain === a.d) return void c.say(`Domain name already set to ${a.d}.`)
  c.say(`Changing VTP domain name from ${c.dev.vtp.domain ?? 'NULL'} to ${a.d}`)
  Object.assign(c.dev.vtp, { domain: a.d, rev: 0 })
}, { on: 'sm', no: false })
cmd('config', 'vtp password ~ <p:word> [hidden]', (c, a) => {
  c.dev.vtp.password = c.no ? null : a.p
  c.say(c.no ? 'Clearing device VLAN database password.' : `Setting device VLAN database password to ${a.p}`)
}, { on: 'sm' })
cmd('config', 'vtp version ~ v=(1|2|3)', (c, a) => { c.dev.vtp.version = c.no ? 1 : +a.v }, { on: 'sm' })
store('config', 'vtp (pruning|interface <i:if>|file <f:word>)', { on: 'sm' })

/* ── spanning tree, snooping, inspection ── */
cmd('config', 'spanning-tree mode ~ m=(pvst|rapid-pvst|mst)', (c, a) => { c.dev.stp.mode = c.no ? 'pvst' : a.m }, { on: 'sm' })
cmd('config', 'spanning-tree vlan <v:vlans> ~', (c, a) => { for (const v of a.v) c.dev.stp.off[c.no ? 'add' : 'delete'](v) }, { on: 'sm' })
cmd('config', 'spanning-tree vlan <v:vlans> priority ~ <p:0-61440>', (c, a) => {
  if (!c.no && a.p % 4096) return c.err('% Bridge Priority must be in increments of 4096.\n% Allowed values are:\n  0     4096  8192  12288 16384 20480 24576 28672\n  32768 36864 40960 45056 49152 53248 57344 61440')
  for (const v of a.v) {
    if (c.no || a.p === 32768) delete c.dev.stp.prio[v]
    else c.dev.stp.prio[v] = a.p
  }
}, { on: 'sm' })
cmd('config', 'spanning-tree vlan <v:vlans> root ~ r=(primary|secondary) [diameter <d:2-7>] [hello-time <h:1-10>]', (c, a) => {
  for (const v of a.v) {
    if (c.no) { delete c.dev.stp.prio[v]; continue }
    let p = 28672
    if (a.r === 'primary') {
      const me = c.net.calc.l2.nodes.get(`${c.dev.id}/${v}`)
      const root = me?.root
      p = 24576
      if (root && root !== me && root.prio - v <= 24576) p = root.prio - v - 4096
      if (root === me && me && c.dev.stp.prio[v] !== undefined && c.dev.stp.prio[v] <= 24576) p = c.dev.stp.prio[v]
      if (p < 0) return c.err('% Failed to make the bridge root for vlan ' + v)
    }
    c.dev.stp.prio[v] = p
  }
}, { on: 'sm' })
store('config', 'spanning-tree vlan <v:vlans> (hello-time <n:1-10>|forward-time <n:4-30>|max-age <n:6-40>)', { key: 4, on: 'sm' })
cmd('config', 'spanning-tree portfast default', (c) => { c.dev.stp.portfast = !c.no }, { on: 'sm' })
cmd('config', 'spanning-tree portfast bpduguard default', (c) => { c.dev.stp.bpduguard = !c.no }, { on: 'sm' })
store('config', 'spanning-tree (portfast bpdufilter default|loopguard default|extend system-id|uplinkfast|backbonefast|pathcost method (short|long))', { on: 'sm' })
store('config', 'port-channel load-balance <m:word>', { key: 2, on: 'sm' })
cmd('config', 'ip dhcp snooping', (c) => { c.dev.snoop.on = !c.no }, { on: 'sm' })
cmd('config', 'ip dhcp snooping vlan <v:vlans>', (c, a) => { for (const v of a.v) c.dev.snoop.vlans[c.no ? 'delete' : 'add'](v) }, { on: 'sm' })
cmd('config', 'ip dhcp snooping information option', (c) => { c.dev.snoop.option82 = !c.no }, { on: 'sm' })
store('config', 'ip dhcp snooping (verify mac-address|database <x:line>)', { on: 'sm' })
store('config', 'ip arp inspection (vlan <v:vlans>|validate <x:line>|log-buffer <x:line>|filter <x:line>)', { on: 'sm' })
store('config', 'errdisable (recovery (cause <w:word>|interval <n:30-86400>)|detect cause <w:word>)')
store('config', 'mac address-table (aging-time <n:0-1000000>|static <m:mac> vlan <v:1-4094> interface <i:if>)', { on: 'sm' })
store('config', 'storm-control <x:line>', { on: 'sm' })
store('config', 'sdm prefer <x:line>', { on: 'sm' })

/* ── services kept as text ── */
cmd('config', 'cdp run', (c) => { c.dev.cdp = !c.no })
cmd('config', 'lldp run', (c) => { c.dev.lldp = !c.no })
store('config', '(cdp|lldp) (timer|holdtime|reinit) <n:0-65535>', { key: 2 })
store('config', 'ntp (server|peer|master|source|authenticate|trusted-key|authentication-key|update-calendar) ~ [<x:line>]')
store('config', 'logging (host <a:ip>|<a:ip>)')
store('config', 'logging (trap|buffered|facility|source-interface|origin-id|monitor) ~ [<x:line>]', { key: 2 })
store('config', 'logging (console|on) ~ [<x:word>]', { neg: true })
store('config', 'logging userinfo')
store('config', 'snmp-server ~ <x:line>')
store('config', 'clock timezone ~ <z:word> <h:word> [<m:0-59>]', { key: 2 })
store('config', 'clock summer-time ~ <x:line>', { key: 2 })
store('config', 'ip http (server|secure-server|authentication <x:line>|access-class <x:line>)')
store('config', 'ip (cef|classless|subnet-zero|source-route|finger|bootp server|gratuitous-arps|forward-protocol nd)', { neg: true })
store('config', 'ipv6 cef')
store('config', 'ip (tcp|tftp|ftp|radius|tacacs|flow-export|multicast-routing|inspect|ips|flow-cache|urlfilter|default-network|local|prefix-list|as-path|community-list|scp) ~ [<x:line>]')
store('config', '(ipv6 (prefix-list|host|local|general-prefix|nd|hop-limit|inspect)|alias|privilege|security|login|boot|license|archive|monitor session|call|mls|license|scheduler|memory-size|process|netconf-yang|redundancy|multilink|subscriber|frame-relay|file|diagnostic|dot1x|authentication|macro|ephone-dn|ephone|telephony-service|dial-peer|voice) ~ [<x:line>]')
cmd('config', 'track <n:1-1000> interface <i:if> what=(line-protocol|ip routing)', (c, a) => {
  if (c.no) c.dev.tracks.delete(a.n)
  else c.dev.tracks.set(a.n, { ifc: a.i, what: a.what })
}, { on: 'rm' })

/* ── policy blocks (stored) ── */
cmd('config', 'crypto isakmp policy <n:1-10000>', (c, a) => block(c, a.$, 'b:isakmp', 'config-isakmp'))
store('b:isakmp', '(encryption (des|3des|aes ~ [<n:128-256>])|hash (md5|sha|sha256|sha384|sha512)|authentication (pre-share|rsa-sig|rsa-encr)|group <g:1-24>|lifetime <l:60-86400>)', { key: 1 })
store('config', 'crypto isakmp key ~ [(0|6)] <k:word> (address <a:ip> [<m:mask>]|hostname <h:word>)')
store('config', 'crypto isakmp (enable|keepalive <x:line>|identity <x:line>)')
cmd('config', 'crypto ipsec transform-set <n:word> ~ <x:line>', (c, a) => {
  if (c.no) for (const k of c.dev.blocks.keys()) if (k.startsWith(`crypto ipsec transform-set ${a.n} `)) c.dev.blocks.delete(k)
  if (!c.no) block(c, a.$, 'b:transform', 'cfg-crypto-trans')
})
store('b:transform', 'mode (tunnel|transport)', { key: 1 })
store('config', 'crypto ipsec security-association <x:line>')
cmd('config', 'crypto map <n:word> <s:1-65535> ~ (ipsec-isakmp|ipsec-manual)', (c, a) => {
  if (c.no) for (const k of c.dev.blocks.keys()) if (k.startsWith(`crypto map ${a.n} ${a.s} `)) c.dev.blocks.delete(k)
  if (c.no) return
  if (!c.dev.blocks.has(a.$) && !c.boot) c.say('% NOTE: This new crypto map will remain disabled until a peer\n        and a valid access list have been configured.')
  block(c, a.$, 'b:cmap', 'config-crypto-map')
})
cmd('config', 'crypto map <n:word> <s:1-65535>', (c, a) => {
  const h = [...c.dev.blocks.keys()].find((k) => k.startsWith(a.$ + ' '))
  if (!h) return c.err('% Incomplete command.')
  block(c, h, 'b:cmap', 'config-crypto-map')
}, { no: false })
store('b:cmap', '(set (peer <p:word>|transform-set <t:line>|pfs <g:word>|security-association <x:line>|ikev2-profile <x:word>)|match address <l:acl>|description <d:line>|reverse-route)')
cmd('config', 'route-map <n:word> ~ [act=(permit|deny)] [<s:0-65535>]', (c, a) => {
  if (c.no && a.s === undefined) {
    for (const k of c.dev.blocks.keys()) if (k.startsWith(`route-map ${a.n} `)) c.dev.blocks.delete(k)
    return
  }
  block(c, `route-map ${a.n} ${a.act ?? 'permit'} ${a.s ?? 10}`, 'b:route-map', 'config-route-map', true)
})
store('b:route-map', '(match|set|description|continue) ~ <x:line>')
const nested = (c, a, mode, prompt) => {
  put(c.ctx.block.body, a.$, 0, c.no)
  if (c.no) return
  const parent = c.ctx.parent ?? { mode: c.s.mode, prompt: c.ctx.prompt }
  c.go(mode, { block: c.ctx.block, nest: a.$, prompt, parent })
}
const reopen = (c, a, mode, prompt) => {
  const parent = c.ctx.parent ?? { mode: c.s.mode, prompt: c.ctx.prompt }
  if (!c.no && c.ctx.block.body.includes(a.$)) c.go(mode, { block: c.ctx.block, nest: a.$, prompt, parent })
  else nested(c, a, mode, prompt)
}
cmd('config', 'key chain <n:word>', (c, a) => block(c, a.$, 'b:keychain', 'config-keychain'))
cmd('b:keychain b:key', 'key <n:0-2147483647>', (c, a) => reopen(c, a, 'b:key', 'config-keychain-key'))
store('b:key', '(key-string ~ [(0|7)] <k:line>|accept-lifetime <x:line>|send-lifetime <x:line>|cryptographic-algorithm <x:word>)', { key: 1 })
cmd('config', 'class-map ~ [type <t:word>] [(match-any|match-all)] <n:word>', (c, a) => block(c, a.$, 'b:class-map', 'config-cmap'))
store('b:class-map', '(match|description) ~ <x:line>')
cmd('config', 'policy-map ~ [type <t:word>] <n:word>', (c, a) => block(c, a.$, 'b:policy', 'config-pmap'))
cmd('b:policy b:pclass', 'class ~ [type <t:word>] <n:word>', (c, a) => reopen(c, a, 'b:pclass', 'config-pmap-c'))
store('b:pclass', '(inspect|drop|pass|bandwidth|priority|police|set|shape|fair-queue|service-policy|queue-limit|random-detect) ~ [<x:line>]')
cmd('config', 'zone security <n:word>', (c, a) => block(c, a.$, 'b:zone', 'config-sec-zone'))
store('b:zone', 'description <d:line>', { key: 1 })
cmd('config', 'zone-pair security <n:word> ~ source <s:word> destination <d:word>', (c, a) => {
  if (c.no) for (const k of c.dev.blocks.keys()) if (k.startsWith(`zone-pair security ${a.n} `)) c.dev.blocks.delete(k)
  if (!c.no) block(c, a.$, 'b:zonepair', 'config-sec-zone-pair')
})
store('b:zonepair', '(service-policy type inspect <p:word>|description <d:line>)')
cmd('config', 'ip sla <n:1-2147483647>', (c, a) => block(c, a.$, 'b:sla', 'config-ip-sla'))
store('b:sla', '(icmp-echo|udp-jitter|frequency|timeout|threshold|tcp-connect|http) ~ <x:line>', { key: 1 })
store('config', 'ip sla (schedule|responder) ~ [<x:line>]')
cmd('config', 'parser view <n:word> [superview]', (c, a) => {
  if (!c.dev.aaa && !c.no) return c.err('% AAA must be configured.')
  block(c, a.$, 'b:view', 'config-view')
})
store('b:view', '(secret|commands|view) ~ <x:line>')
