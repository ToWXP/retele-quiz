// User and privileged EXEC commands other than "show".
import { cmd, parseIfName } from './grammar.js'
import { parseIp, addrStr, is6, isLinkLocal } from './ip.js'
import { secretMatches } from './crypt.js'
import { addrsOf, owns } from './forward.js'
import { renderConfig } from './render.js'
import { applyLines, bootDevice, configLines, dropSessions } from './session.js'
import { iosPing, openSession, resolveName, trace } from './remote.js'

const pc = (pattern, fn, modes = 'user priv') => cmd(modes, pattern, fn)

pc('enable ~ [<l:1-15>]', (c) => {
  const { s, dev } = c
  if (s.mode === 'priv') return
  if (!dev.enableSecret && !dev.enablePw) {
    if (s.via === 'vty') return c.err('% No password set')
    s.mode = 'priv'
    return
  }
  let tries = 0
  const go = () => c.ask('Password: ', (p) => {
    if (dev.enableSecret ? secretMatches(dev.enableSecret, p) : dev.enablePw.v === p) {
      s.mode = 'priv'
      return ''
    }
    return ++tries < 3 ? go() : { ok: false, output: dev.enableSecret ? '% Bad secrets\n' : '% Bad passwords\n' }
  })
  return go()
})
pc('disable', (c) => { c.s.mode = 'user' }, 'priv')
pc('(exit|logout)', (c) => { c.s.closed = true })
pc('configure [terminal]', (c) => {
  c.go('config')
  c.say('Enter configuration commands, one per line.  End with CNTL/Z.')
}, 'priv')

/* ── configuration files ── */
const save = (c) => {
  c.dev.startup = renderConfig(c.dev)
  return 'Building configuration...\n[OK]\n'
}
const confirm = (c, prompt, yes) => c.ask(prompt, (l) => (/^\s*(y.*)?$/i.test(l) ? yes() : ''))
const erase = (c) => confirm(c, 'Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]', () => {
  c.dev.startup = null
  return '[OK]\nErase of nvram: complete\n%SYS-7-NV_BLOCK_INIT: Initialized the geometry of nvram\n'
})
pc('write [memory]', save, 'priv')
pc('write erase', erase, 'priv')
pc('write terminal', (c) => renderConfig(c.dev) + '\n', 'priv')
pc('erase (startup-config|nvram:)', erase, 'priv')
const RUN = '(running-config|system:running-config)'
const START = '(startup-config|nvram:startup-config)'
pc(`copy ${RUN} ${START}`, (c) => c.ask('Destination filename [startup-config]? ', () => save(c)), 'priv')
pc(`copy ${START} ${RUN}`, (c) => c.ask('Destination filename [running-config]? ', () => {
  if (c.dev.startup === null) return { ok: false, output: '%% Non-volatile configuration memory is not present\n' }
  // A merge, not a replacement: interfaces keep their current shutdown state, as on real devices.
  applyLines(c.net, c.dev, configLines(c.dev.startup))
  c.net.touch()
  return `${c.dev.startup.length} bytes copied in 0.416 secs\n`
}), 'priv')
const FILE = '(running-config|startup-config|flash:|tftp:|ftp:)'
pc(`copy ${FILE} (flash:|tftp:|ftp:)`, (c) => c.ask('Address or name of remote host []? ', () => c.ask('Destination filename [config]? ', () => ({ ok: false, output: '%Error opening remote file (Timed out)\n' }))), 'priv')
pc('copy (flash:|tftp:|ftp:) (running-config|startup-config)', (c) => c.ask('Address or name of remote host []? ', () => ({ ok: false, output: '%Error opening remote file (Timed out)\n' })), 'priv')
pc('delete [/force] <f:word>', (c, a) => {
  const name = a.f.replace(/^(flash|nvram):/, '')
  return c.ask(`Delete filename [${name}]? `, () => c.ask(`Delete ${a.f.includes(':') ? a.f : 'flash:' + name}? [confirm]`, () => {
    if (name !== 'vlan.dat' || c.dev.kind === 'router') return { ok: false, output: `%Error deleting flash:${name} (No such file or directory)\n` }
    c.dev.vlanErased = true
    return ''
  }))
}, 'priv')
pc('(dir|more) ~ [<x:line>]', (c) => `Directory of flash:/\n\n    1  -rw-     4414921          <no date>  ios.bin\n${c.dev.kind !== 'router' && !c.dev.vlanErased && c.dev.vlans.size > 1 ? '    2  -rw-         616          <no date>  vlan.dat\n' : ''}\n64016384 bytes total (59601463 bytes free)\n`, 'priv')

// VLANs live in vlan.dat, which is always up to date, so they do not count as unsaved.
const stripVlans = (text) => text.replace(/^vlan \d+\n( .*\n)*!\n/gm, '')
export const isSaved = (dev) => dev.startup !== null && stripVlans(dev.startup) === stripVlans(renderConfig(dev))
export function reload(net, dev) {
  if (dev.vlanErased) {
    dev.vlans = new Map([[1, { name: 'default' }]])
    dev.vtp = { mode: 'server', domain: null, password: null, version: 1, rev: 0 }
    dev.vlanErased = false
  }
  bootDevice(net, dev)
  dropSessions(net, dev)
}
pc('reload ~ [(in <n:1-999>|cancel|<w:word>)]', (c, a) => {
  if (a.cancel || a.n) return
  const go = () => confirm(c, 'Proceed with reload? [confirm]', () => {
    reload(c.net, c.dev)
    return '%SYS-5-RELOAD: Reload requested by console. Reload Reason: Reload Command.\n\nSystem Bootstrap, Version 15.4\n\nPress RETURN to get started!\n'
  })
  if (isSaved(c.dev)) return go()
  return c.ask('System configuration has been modified. Save? [yes/no]: ', (l) => (/^y/i.test(l.trim()) ? save(c) : '') + go())
}, 'priv')

/* ── reachability ── */
const sourceOf = (c, a, six) => {
  const i = a.i !== undefined ? c.dev.ifs.get(a.i) : null
  const ip = a.i !== undefined ? i && addrsOf(c.net.calc, i, six)[0]?.ip : a.sip
  if (ip === undefined || ip === null) return null
  return [...c.dev.ifs.values()].some((x) => c.net.calc.l2.up.get(x) && owns(c.net.calc, x, ip)) ? ip : null
}
function doPing(c, a) {
  const ip = resolveName(c.net, c.dev, a.h)
  if (ip === null) return c.err(`${c.dev.domainLookup ? `Translating "${a.h}"...domain server (255.255.255.255)\n` : ''}% Unrecognized host or address or protocol not running.`)
  let src = null
  if (a.source) {
    src = sourceOf(c, a, is6(ip))
    if (src === null) return c.err('% Invalid source address- IP address not on any of our up interfaces')
  }
  const run = (oif) => iosPing(c.net, c.dev, ip, { src, oif, count: Math.min(a.r ?? 5, 100) }).text
  if (!isLinkLocal(ip)) return run(null)
  return c.ask('Output Interface: ', (l) => {
    const oif = c.dev.ifs.get(parseIfName(l))
    return oif ? run(oif) : { ok: false, output: '% Invalid interface. Use full interface name without spaces (e.g. Serial0/1)\n' }
  })
}
const PING_OPTS = '[(repeat <r:1-2147483647>|size <z:36-18024>|timeout <t:0-3600>|source (<sip:ip>|<sip:ip6>|<i:if>)|df-bit)]*'
pc(`ping [(ip|ipv6)] <h:host> ${PING_OPTS}`, doPing)
pc('ping', (c) => {
  const q = c.ask
  return q('Protocol [ip]: ', () => q('Target IP address: ', (h) => q('Repeat count [5]: ', (r) => q('Datagram size [100]: ', () => q('Timeout in seconds [2]: ', () => q('Extended commands [n]: ', (x) => {
    const go = (source) => {
      const ip = resolveName(c.net, c.dev, h.trim())
      if (ip === null) return { ok: false, output: '% Bad IP address\n' }
      const name = parseIfName(source)
      const src = source ? sourceOf(c, name ? { i: name } : { sip: parseIp(source) ?? undefined }, is6(ip)) : null
      if (source && src === null) return { ok: false, output: '% Invalid source\n' }
      return iosPing(c.net, c.dev, ip, { src, count: Math.min(+r || 5, 100) }).text
    }
    return /^y/i.test(x.trim()) ? q('Source address or interface: ', (src) => go(src.trim())) : go('')
  }))))))
}, 'priv')
pc('traceroute [(ip|ipv6)] <h:host> [source (<sip:ip>|<i:if>)]', (c, a) => {
  const ip = resolveName(c.net, c.dev, a.h)
  if (ip === null) return c.err('% Unrecognized host or address.')
  const t = trace(c.net, c.dev, ip)
  return `Type escape sequence to abort.\nTracing the route to ${addrStr(ip)}\n\n${t.hops.map((x, i) => `  ${String(i + 1).padEnd(4)}${x === null ? '*     *     *' : `${addrStr(x).padEnd(16)}1 msec    0 msec    1 msec`}`).join('\n')}\n`
})
const remote = (c, host, proto, user) => {
  const ip = resolveName(c.net, c.dev, host)
  if (ip === null) return c.err('% Unrecognized host or address, or protocol not running.')
  const r = openSession(c.net, c.s, ip, proto, user)
  c.ok = r.ok
  return r.output
}
pc('telnet <h:host> [<p:0-65535>] [/source-interface <i:if>]', (c, a) => remote(c, a.h, 'telnet', null))
pc('ssh [(-v v=(1|2)|-c <y:word>)]* -l <u:word> [(-v v=(1|2)|-c <y:word>)]* <h:host>', (c, a) => remote(c, a.h, 'ssh', a.u))
pc('(resume|disconnect|where) ~ [<x:line>]', () => '% No connections open\n')

/* ── clear, clock, terminal, debug ── */
const clear = (pattern, fn) => pc('clear ' + pattern, fn, 'priv')
clear('(ip|ipv6) ospf [<p:1-65535>] process', (c, a) => c.ask(`Reset ${a.p ? 'OSPF process ' + a.p : 'ALL OSPF processes'}? [no]: `, () => ''))
clear('(ip|ipv6) (route <x:word>|eigrp <x:line>|ospf (counters|redistribution))', () => {})
clear('ip nat translation <x:word>', (c) => { c.dev.natTable = [] })
clear('ip nat statistics', () => {})
clear('ip dhcp (binding|conflict|server statistics) ~ [<x:word>]', () => {})
clear('access-list counters [<x:word>]', () => {})
clear('(arp-cache|arp)', (c) => { c.dev.arp.clear() })
clear('mac address-table [dynamic [<x:line>]]', (c) => { c.dev.macTable.clear() })
clear('port-security t=(all|dynamic|sticky|configured) [interface <i:if>]', (c, a) => {
  for (const i of c.dev.ifs.values()) {
    if (a.i && i.name !== a.i) continue
    if (a.t === 'all' || a.t === 'dynamic') i.ps.learned = []
    if (a.t === 'all' || a.t === 'sticky') i.ps.macs = i.ps.macs.filter((m) => !m.sticky)
    if (a.t === 'all' || a.t === 'configured') i.ps.macs = i.ps.macs.filter((m) => m.sticky)
  }
  c.net.touch()
})
clear('(counters|line|logging|cdp|lldp|vtp|spanning-tree|crypto|standby|errdisable) [<x:line>]', () => {})
pc('clock set <t:time> (<d:1-31> <m:word>|<m:word> <d:1-31>) <y:1993-2035>', (c, a) => {
  const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].findIndex((x) => a.m.toLowerCase().startsWith(x))
  const [h, m, s] = a.t.split(':').map(Number)
  if (month < 0 || h > 23 || m > 59 || s > 59) return c.err('% Invalid date or time')
  c.dev.clock = { at: c.net.history.length, ms: Date.UTC(a.y, month, a.d, h, m, s) }
}, 'priv')
pc('terminal (length <n:0-512>|width <w:0-512>|monitor|no monitor|history [size <z:0-256>])', () => {})
pc('debug <x:line>', (c, a) => `${a.x} debugging is on\n`, 'priv')
pc('undebug <x:line>', () => 'All possible debugging has been turned off\n', 'priv')
pc('no debug [<x:line>]', () => 'All possible debugging has been turned off\n', 'priv')
pc('vlan database', () => '% Warning: It is recommended to configure VLAN from config mode,\n  as VLAN database mode is being deprecated.\n', 'priv')
pc('(test|setup|send|verify|monitor|crypto) [<x:line>]', () => '% This command is not simulated.\n', 'priv')
