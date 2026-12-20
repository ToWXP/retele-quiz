// Consoles: modes, prompts, interactive questions, logins and nested telnet/ssh sessions.
import { grammar, match, tokenize, options, completeWord } from './grammar.js'
import { blankConfig, isHost } from './device.js'
import { secretMatches } from './crypt.js'
import { runHost, hostHelp } from './host.js'

const SUFFIX = {
  user: '>', priv: '#', config: '(config)#', vlan: '(config-vlan)#', line: '(config-line)#', ospf: '(config-router)#', eigrp: '(config-router)#', rip: '(config-router)#',
  ospf6: '(config-rtr)#', eigrp6: '(config-rtr)#', rip6: '(config-rtr)#', dhcp: '(dhcp-config)#', dhcp6: '(config-dhcpv6)#', sacl: '(config-std-nacl)#', eacl: '(config-ext-nacl)#', acl6: '(config-ipv6-acl)#',
}
export const isConfig = (s) => s.mode !== 'user' && s.mode !== 'priv' && s.mode !== 'rommon'

export function promptOf(s) {
  if (s.pending) return s.pending.prompt
  if (isHost(s.dev)) return 'C:\\>'
  if (s.mode === 'rommon') return `rommon ${s.rommon} > `
  const h = s.dev.hostname
  if (s.mode === 'if') return h + (s.ctx.range ? '(config-if-range)#' : s.ctx.ifs[0].kind === 'sub' ? '(config-subif)#' : '(config-if)#')
  if (s.ctx.prompt) return `${h}(${s.ctx.prompt})#`
  return h + SUFFIX[s.mode]
}

export const newSession = (dev, via) => ({ dev, via, mode: 'user', ctx: {}, pending: null, user: null, hist: [], closed: false, rommon: 1 })

export function ask(s, prompt, fn) {
  s.pending = { prompt, fn }
  return ''
}

/* ── login ── */
function enter(s, user, line) {
  s.user = user?.name ?? null
  s.mode = (user?.priv ?? line?.privilege ?? 1) === 15 ? 'priv' : 'user'
  return s.dev.banners.exec ? s.dev.banners.exec + '\n' : ''
}
export function startLogin(s, line, auth, sshUser = null) {
  const { dev } = s
  const head = (dev.banners.motd ? `\n${dev.banners.motd}\n` : '') + (auth !== 'none' && dev.banners.login ? `\n${dev.banners.login}\n` : '')
  if (auth === 'none' || (auth === 'line' && !line.password) || (auth === 'local' && !dev.users.size)) return head + enter(s, null, line)
  let tries = 0
  const retry = (text, again) => {
    if (++tries < 3) return text + again()
    if (s.via === 'vty') {
      s.closed = true
      return '% Bad passwords\n'
    }
    tries = 0
    return '% Bad passwords\n' + again()
  }
  if (auth === 'line') {
    const go = () => ask(s, 'Password: ', (p) => (p === line.password.v ? enter(s, null, line) : retry('', go)))
    return head + '\nUser Access Verification\n\n' + go()
  }
  const check = (name, p) => {
    const u = dev.users.get(name)
    return u && (u.hash ? secretMatches(u.hash, p) : u.pw === null || u.pw === p) ? u : null
  }
  const pass = (name, again) => ask(s, 'Password: ', (p) => {
    const u = check(name, p)
    return u ? enter(s, u, line) : retry('% Login invalid\n\n', again)
  })
  if (sshUser) {
    const go = () => pass(sshUser, go)
    return head + go()
  }
  const go = () => ask(s, 'Username: ', (n) => pass(n.trim(), go))
  return head + '\nUser Access Verification\n\n' + go()
}
export function consoleLogin(con, dev) {
  const s = newSession(dev, 'con')
  con.stack = [s]
  if (isHost(dev)) return ''
  const line = dev.lines.con[0]
  return startLogin(s, line, dev.aaa ? 'local' : line.login)
}

/* ── boot ── */
export function applyLines(net, dev, lines, { text = false } = {}) {
  const s = newSession(dev, 'boot')
  s.mode = 'config'
  const errors = []
  if (text) {
    // In a saved configuration an interface without a "shutdown" line is up.
    for (const l of lines) {
      const i = dev.ifs.get(/^interface (\S+)$/.exec(l)?.[1])
      if (i) i.shutdown = false
    }
  }
  for (const raw of lines) {
    if (!s.pending && /^\s*(en(able)?|conf(igure)?( t(erminal)?)?|end|exit|wr(ite)?( memory)?)\s*$/i.test(raw)) {
      if (/^\s*(end|conf|exit)/i.test(raw)) Object.assign(s, { mode: 'config', ctx: {} })
      continue
    }
    const r = runLine(net, s, raw)
    if (!r.ok) errors.push(`${dev.id}: "${raw.trim()}" -> ${r.output.trim().split('\n').pop()}`)
    if (!isConfig(s)) Object.assign(s, { mode: 'config', ctx: {} })
  }
  return errors
}
export function bootDevice(net, dev) {
  dev.boots++
  blankConfig(dev)
  dev.arp.clear()
  dev.macTable.clear()
  // Bit 6 of the configuration register (0x2142) skips the startup configuration.
  if (dev.startup !== null && !(parseInt(dev.confreg, 16) & 0x40)) applyLines(net, dev, configLines(dev.startup), { text: true })
  net.touch()
}
export const configLines = (text) => text.split('\n').filter((l) => l !== '!' && l !== 'end')

// Ends every session on a device that restarts; its own console is left at `mode`.
export function dropSessions(net, dev, mode) {
  for (const con of net.consoles.values()) {
    const at = con.stack.findIndex((s) => s.dev === dev)
    if (at > 0) con.stack.length = at
    else if (at === 0) {
      con.stack = [newSession(dev, 'con')]
      if (mode) con.stack[0].mode = mode
      else consoleLogin(con, dev)
    }
  }
}

/* ── command line ── */
const ERR = {
  invalid: (s, pos) => `${' '.repeat(promptOf(s).length + pos)}^\n% Invalid input detected at '^' marker.\n`,
  incomplete: () => '% Incomplete command.\n',
  ambiguous: (s, pos, line) => `% Ambiguous command:  "${line.trim()}"\n`,
}

function execute(net, s, found, no) {
  const c = {
    net, s, dev: s.dev, no, ctx: s.ctx, ok: true, text: '', boot: s.via === 'boot',
    say: (t) => { c.text += t.endsWith('\n') ? t : t + '\n' },
    err: (t) => { c.ok = false; c.say(t) },
    go: (mode, ctx = {}) => { s.mode = mode; s.ctx = ctx },
    ask: (prompt, fn) => ask(s, prompt, fn),
    each: (fn) => { for (const i of s.ctx.ifs) fn(i) },
  }
  const out = found.cmd.run(c, found.args)
  if (typeof out === 'string') c.text += out
  return { ok: c.ok, output: c.text }
}

function pipe(text, spec) {
  const m = /^(\S+)\s+(.+)$/.exec(spec.trim())
  if (!m) return null
  const what = ['include', 'exclude', 'begin', 'section'].filter((w) => w.startsWith(m[1].toLowerCase()))
  if (what.length !== 1) return null
  let re
  try {
    re = new RegExp(m[2].trim())
  } catch {
    re = { test: (l) => l.includes(m[2].trim()) }
  }
  const lines = text.replace(/\n$/, '').split('\n')
  let keep
  if (what[0] === 'include') keep = lines.filter((l) => re.test(l))
  else if (what[0] === 'exclude') keep = lines.filter((l) => !re.test(l))
  else if (what[0] === 'begin') {
    const at = lines.findIndex((l) => re.test(l))
    keep = at < 0 ? [] : lines.slice(at)
  } else {
    let on = false
    keep = lines.filter((l) => {
      if (!l.startsWith(' ')) on = re.test(l)
      return on || re.test(l)
    })
  }
  return keep.length ? keep.join('\n') + '\n' : ''
}

function rommon(net, s, line) {
  s.rommon++
  const [cmd, arg] = line.trim().split(/\s+/)
  if (!cmd) return { ok: true, output: '' }
  if (cmd === 'confreg') {
    if (!/^0x[0-9a-f]{1,4}$/i.test(arg ?? '')) return { ok: false, output: 'usage: confreg 0x2142\n' }
    s.dev.confreg = '0x' + arg.slice(2).toUpperCase()
    return { ok: true, output: '\nYou must reset or power cycle for new config to take effect\n' }
  }
  if (cmd === 'reset' || cmd === 'boot') {
    bootDevice(net, s.dev)
    dropSessions(net, s.dev)
    return { ok: true, output: 'System Bootstrap, Version 15.4\n...\nPress RETURN to get started!\n' }
  }
  return { ok: false, output: cmd === 'help' ? 'boot      boot up an external process\nconfreg   configuration register utility\nreset     system reset\n' : `monitor: command "${cmd}" not found\n` }
}

export function runLine(net, s, line) {
  if (s.pending) {
    const { fn } = s.pending
    s.pending = null
    const r = fn(line.replace(/\r/g, ''))
    return typeof r === 'object' && r ? r : { ok: true, output: r ?? '' }
  }
  if (isHost(s.dev)) return runHost(net, s, line)
  if (s.mode === 'rommon') return rommon(net, s, line)
  if (/^\s*(!|$)/.test(line)) return { ok: true, output: '' }
  if (/\?\s*$/.test(line) && !/^\s*(no\s+)?(ban|des|\d*\s*rem|access-list \S+ rem)/i.test(line)) return { ok: true, output: helpText(s, line.replace(/\?\s*$/, '')), help: true }
  const { dev } = s
  const config = isConfig(s)
  const isDo = config && /^\s*do\s+\S/i.test(line)
  let mode = s.mode
  let raw = line
  let filter = null
  const bar = line.indexOf('|')
  if ((isDo || !config) && bar > 0) {
    filter = line.slice(bar + 1)
    raw = line.slice(0, bar)
  }
  let toks = tokenize(raw)
  if (s.via !== 'boot') {
    s.hist.push(line.trim())
    if (s.hist.length > 20) s.hist.shift()
  }
  const drop = () => {
    const t = toks.slice(1)
    t.raw = raw
    toks = t
  }
  if (isDo) {
    drop()
    mode = 'priv'
  }
  let no = false
  if (config && !isDo && /^(no|default)$/i.test(toks[0].t)) {
    no = true
    drop()
  }
  const inMode = (m) => match(grammar(m, dev.kind), toks, no, dev)
  let r = inMode(mode)
  // Unknown in a submode: IOS tries it as a global configuration command.
  if (r.error && config && !isDo && mode !== 'config') {
    const g = inMode('config')
    if (g.cmd) {
      r = g
      s.mode = 'config'
      s.ctx = {}
    } else if (g.depth > r.depth) r = g
  }
  if (r.error) {
    if (!config && toks.length === 1 && r.error === 'invalid') {
      const head = dev.domainLookup ? `Translating "${toks[0].t}"...domain server (255.255.255.255)\n` : ''
      return { ok: false, output: head + '% Unknown command or computer name, or unable to find computer address\n' }
    }
    return { ok: false, output: ERR[r.error](s, r.pos, line) }
  }
  const res = execute(net, s, r, no)
  if (config && !isDo) net.touch()
  if (filter !== null && res.ok) {
    const text = pipe(res.output, filter)
    if (text === null) return { ok: false, output: ERR.invalid(s, bar + 2) }
    res.output = text
  }
  return res
}

/* ── ? and Tab ── */
function scope(s, partial) {
  let text = partial.replace(/^\s+/, '')
  const cut = (re) => {
    const m = re.exec(text)
    if (m) text = text.slice(m[0].length)
    return !!m
  }
  if (!isConfig(s)) return { modes: [s.mode], text }
  if (cut(/^do\s+/i)) return { modes: ['priv'], text }
  cut(/^(no|default)\s+/i)
  return { modes: s.mode === 'config' ? ['config'] : [s.mode, 'config'], text }
}
export function helpText(s, partial) {
  if (s.pending) return ''
  if (isHost(s.dev)) return hostHelp(s.dev)
  if (s.mode === 'rommon') return 'boot  confreg  reset\n'
  const { modes, text } = scope(s, partial)
  for (const m of modes) {
    const { open, list } = options(grammar(m, s.dev.kind), text, s.dev)
    if (!partial.trim() && isConfig(s)) list.push(['do', 'To run exec commands in config mode'], ['no', 'Negate a command or set its defaults'])
    if (!list.length) continue
    if (open) return list.map(([w]) => w).join('  ') + '\n'
    const w = Math.max(...list.map(([k]) => k.length)) + 2
    const key = (k) => (k === '<cr>' ? '~' : k.toLowerCase())
    return list.sort((a, b) => (key(a[0]) < key(b[0]) ? -1 : 1)).map(([k, d]) => `  ${k.padEnd(w)}${d}`.trimEnd()).join('\n') + '\n'
  }
  return '% Unrecognized command\n'
}
export function complete(s, partial) {
  if (s.pending || isHost(s.dev) || s.mode === 'rommon') return partial
  const { modes, text } = scope(s, partial)
  if (!text) return partial
  const head = partial.slice(0, partial.length - text.length)
  for (const m of modes) {
    const r = completeWord(grammar(m, s.dev.kind), text, s.dev)
    if (r !== text) return head + r
  }
  return partial
}
