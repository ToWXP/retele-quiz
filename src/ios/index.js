// Public API of the simulator. See docs/LABS.md.
import { makeDevice, makeIf, isHost, isIos, isSwitch } from './device.js'
import { parseIfName } from './grammar.js'
import { parseIp, parseIp6, parsePrefix, parseMac, maskLen, addrStr } from './ip.js'
import './cmd-global.js'
import './cmd-if.js'
import './cmd-proto.js'
import './cmd-exec.js'
import './show.js'
import { compute } from './compute.js'
import { syncVtp } from './l2.js'
import { applyLines, bootDevice, complete, consoleLogin, dropSessions, helpText, newSession, promptOf, runLine } from './session.js'
import { renderConfig } from './render.js'
import { runCheck } from './checks.js'
import { parsePool } from './host.js'
import { secretMatches } from './crypt.js'

function setupHost(net, dev, c) {
  const i = [...dev.ifs.values()][0]
  const bad = (what) => net.errors.push(`${dev.id}: ${what}`)
  if (c.mac) {
    const mac = parseMac(c.mac)
    if (mac) i.mac = mac
    else bad(`adresă MAC invalidă "${c.mac}"`)
  }
  if (c.dhcp === true || c.ip === 'dhcp') Object.assign(i, { dhcp: true, dhcpSeq: ++net.seq })
  else if (c.ip) {
    const ip = parseIp(c.ip)
    const len = maskLen(parseIp(c.mask ?? '') ?? 1)
    if (ip === null || len < 1) bad(`adresă sau mască invalidă "${c.ip} ${c.mask}"`)
    else i.ip = { ip, len }
    if (c.gateway) i.gw = parseIp(c.gateway)
  }
  if (c.ipv6 === 'auto') i.ip6.autoconfig = true
  else if (c.ipv6 === 'dhcp') i.ip6.dhcp = true
  else if (c.ipv6) {
    const p = parsePrefix(c.ipv6)
    if (p) i.ip6.addrs = [p]
    else bad(`adresă IPv6 invalidă "${c.ipv6}"`)
    const gw = c.gateway6 ?? c.ipv6Gateway
    i.gw6 = gw ? parseIp6(gw) : null
  }
  for (const p of c.dhcp?.pools ?? []) {
    const pool = parsePool([p.name, ...Object.entries(p).filter(([k, v]) => k !== 'name' && v !== null && v !== '').flatMap(([k, v]) => [k, String(v)])])
    if (typeof pool === 'string') bad(`pool DHCP: ${pool}`)
    else dev.dhcpd.pools.set(pool.name, pool)
  }
}

export function createNetwork(topology) {
  const net = { devs: [], history: [], consoles: new Map(), errors: [], lastError: null, seq: 0, version: 0 }
  let cached = null
  let cachedAt = -1
  net.touch = () => { net.version++ }
  Object.defineProperty(net, 'calc', {
    get() {
      if (cachedAt !== net.version) {
        cached = compute(net)
        cachedAt = net.version
      }
      return cached
    },
  })
  net.find = (id) => net.devs.find((d) => d.id === id) ?? null
  net.byId = (id) => {
    const d = net.find(id)
    if (!d) throw new Error(`unknown device "${id}"`)
    return d
  }

  topology.devices.forEach((spec, i) => {
    net.devs.push(makeDevice({ ...spec, interfaces: spec.interfaces?.map((n) => parseIfName(n) ?? n) }, i))
  })
  const end = (text) => {
    const at = text.indexOf(':')
    const dev = net.find(text.slice(0, at))
    const name = parseIfName(text.slice(at + 1)) ?? text.slice(at + 1)
    if (!dev) return null
    if (!dev.ifs.has(name)) dev.ifs.set(name, makeIf(dev, name))
    return dev.ifs.get(name)
  }
  const links = (topology.links ?? []).map((l) => {
    const a = end(l.a)
    const b = end(l.b)
    if (!a || !b) net.errors.push(`legătură către un dispozitiv inexistent: ${l.a} - ${l.b}`)
    else if (a.link || b.link || a === b) net.errors.push(`interfață folosită de două ori: ${l.a} - ${l.b}`)
    else {
      a.link = b
      b.link = a
    }
    return { a: l.a, b: l.b, ia: a, ib: b }
  })
  const settle = () => {
    for (let i = 0; i < 4 && syncVtp(net); i++) net.touch()
  }
  topology.devices.forEach((spec, i) => {
    const dev = net.devs[i]
    if (isHost(dev)) {
      setupHost(net, dev, spec.config ?? {})
      net.consoles.set(dev.id, { stack: [newSession(dev, 'con')] })
      for (const l of spec.startup ?? []) {
        const r = runLine(net, net.consoles.get(dev.id).stack[0], l)
        if (!r.ok) net.errors.push(`${dev.id}: "${l}" -> ${r.output.trim()}`)
      }
    } else if (spec.startup) net.errors.push(...applyLines(net, dev, spec.startup))
  })
  net.touch()
  settle()
  for (const dev of net.devs.filter(isIos)) {
    if (topology.devices[dev.index].startup) dev.startup = renderConfig(dev)
    const con = { stack: [] }
    net.consoles.set(dev.id, con)
    consoleLogin(con, dev)
  }

  const top = (id) => {
    const con = net.consoles.get(net.byId(id).id)
    return con.stack[con.stack.length - 1]
  }
  function run(id, line) {
    const con = net.consoles.get(id)
    const dev = net.byId(id)
    if (line === '!console-reset') {
      con.stack = [newSession(dev, 'con')]
      con.stack[0].mode = 'priv'
      return { ok: true, output: '' }
    }
    if (line === '!power-cycle' && isIos(dev)) {
      bootDevice(net, dev)
      dropSessions(net, dev, 'rommon')
      return { ok: true, output: 'System Bootstrap, Version 15.4\n\nmonitor: boot interrupted (Ctrl+C)\n' }
    }
    const s = top(id)
    const r = runLine(net, s, line)
    if (s.closed) {
      con.stack = con.stack.filter((x) => x !== s)
      if (con.stack.length) r.output += `\n[Connection to ${addrStr(s.ip)} closed by foreign host]\n`
      else r.output += `\n${dev.hostname} con0 is now available\n\nPress RETURN to get started.\n` + consoleLogin(con, dev)
    }
    return r
  }

  return Object.assign(net, {
    get devices() {
      return net.devs.map((d) => ({ id: d.id, kind: d.kind, label: d.label, hostname: d.hostname }))
    },
    prompt: (id) => promptOf(top(id)),
    exec(id, line) {
      let r
      try {
        const text = String(line).replace(/[\r\n]+$/, '')
        const before = net.version
        net.history.push([id, text])
        r = run(id, text)
        if (r.help) net.history.pop()
        if (net.version !== before) settle()
        return { output: r.output, prompt: promptOf(top(id)), ok: r.ok }
      } catch (e) {
        net.lastError = e
        return { output: '% Internal error: the command could not be processed.\n', prompt: net.find(id) ? promptOf(top(id)) : '', ok: false }
      }
    },
    complete(id, partial) {
      try {
        return complete(top(id), partial)
      } catch (e) {
        net.lastError = e
        return partial
      }
    },
    help(id, partial) {
      try {
        return helpText(top(id), partial)
      } catch (e) {
        net.lastError = e
        return ''
      }
    },
    runningConfig: (id) => renderConfig(net.byId(id)),
    check(c) {
      try {
        return runCheck(net, c)
      } catch (e) {
        net.lastError = e
        return { ok: false, detail: 'Eroare internă la verificare.' }
      }
    },
    gradeTask(task) {
      const results = task.checks.map((c) => net.check(c))
      return { ok: results.every((r) => r.ok), results }
    },
    // Types a task solution, starting from a fresh privileged console. -> error strings
    applySolution(solution) {
      const errors = []
      for (const [id, lines] of Object.entries(solution)) {
        if (!net.find(id)) {
          errors.push(`dispozitiv necunoscut "${id}"`)
          continue
        }
        net.exec(id, '!console-reset')
        lines.forEach((line, i) => {
          const dev = net.find(id)
          // The console is already privileged, so a password given after "enable" is not needed.
          const secret = isIos(dev) && /^en(able)?$/i.test(lines[i - 1]?.trim()) && !/^password/i.test(net.prompt(id))
          if (secret && (dev.enableSecret ? secretMatches(dev.enableSecret, line.trim()) : dev.enablePw?.v === line.trim())) return
          const r = net.exec(id, line)
          if (!r.ok) errors.push(`${id}: "${line}" -> ${r.output.trim().split('\n').pop()}`)
        })
      }
      return errors
    },
    linkStatus: () => links.map(({ a, b, ia, ib }) => ({ a, b, up: !!(ia && ib && net.calc.l2.up.get(ia) && net.calc.l2.up.get(ib)) })),
    interfacesOf(id) {
      const dev = net.byId(id)
      const { l2, addr4, addr6 } = net.calc
      return [...dev.ifs.values()].filter((i) => i.kind !== 'null').map((i) => {
        const a = addr4.get(i)?.[0] ?? addr6.get(i)?.[0]
        const lp = l2.lpOf.get(i)
        const port = isSwitch(dev) && i.l2
        const mode = port ? lp?.mode ?? (i.sw.mode === 'trunk' ? 'trunk' : 'access') : null
        return { name: i.name, up: !!l2.up.get(i), ip: a ? `${addrStr(a.ip)}/${a.len}` : null, vlan: mode === 'access' ? i.sw.access : i.vid, mode }
      })
    },
    serverDhcp(id) {
      const d = net.byId(id).dhcpd
      return d ? { enabled: d.on, pools: [...d.pools.values()].map((p) => ({ ...p })) } : null
    },
  })
}

export function replay(topology, history) {
  const net = createNetwork(topology)
  for (const [id, line] of history) net.exec(id, line)
  return net
}
