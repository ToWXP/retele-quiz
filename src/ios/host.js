// Command prompt of PCs and servers. Settings are commands too, so the UI forms and the labs use the same path.
import { parseIp, parseIp6, parsePrefix, ipStr, ip6Str, maskLen, lenMask, addrStr, is6, netOf } from './ip.js'
import { llOf } from './device.js'
import { ping, commitCtx } from './forward.js'
import { openSession, resolveName, liveCtx, trace } from './remote.js'
import { poolText } from './render.js'

const HELP = `ip <adresă> <mască> [gateway]      setează adresa IPv4 statică
ip dhcp                            adresă prin DHCP
ipv6 <adresă/prefix> [gateway]     setează adresa IPv6 statică
ipv6 auto | ipv6 dhcp              SLAAC | DHCPv6
dns <adresă>                       serverul DNS
ipconfig [/all | /renew | /release]
ping <adresă>      tracert <adresă>      arp -a      nslookup <nume>
telnet <adresă>    ssh -l <utilizator> <adresă>`
const SERVER_HELP = `
service <http|https|ftp|telnet|ssh|dns|tftp|smtp|ntp|syslog> <on|off>
dhcp on | dhcp off | dhcp show
dhcp pool <nume> gateway <ip> dns <ip> start <ip> mask <mască> max <n>
no dhcp pool <nume>`
export const hostHelp = (dev) => HELP + (dev.kind === 'server' ? SERVER_HELP : '') + '\n'

const bad = (output) => ({ ok: false, output: output + '\n' })
const good = (output = '') => ({ ok: true, output: output && output + '\n' })

export const netmaskOk = (ip, len) => len >= 1 && len <= 30 && netOf(ip, len) !== ip && ip !== ((ip | ~lenMask(len)) >>> 0)

// `dhcp pool NAME gateway G dns D start S mask M max N` (keywords in any order) -> pool or an error string.
export function parsePool(words) {
  const p = { name: words[0], gw: null, dns: null, start: null, len: -1, max: 512, domain: null }
  if (!p.name) return 'Lipsește numele pool-ului.'
  for (let i = 1; i < words.length; i += 2) {
    const k = words[i].toLowerCase()
    const v = words[i + 1]
    if (v === undefined) return `Lipsește valoarea pentru "${words[i]}".`
    if (k === 'max') {
      if (!/^\d{1,5}$/.test(v) || +v < 1) return 'Număr maxim de utilizatori invalid.'
      p.max = +v
    } else if (['gateway', 'dns', 'start', 'mask'].includes(k)) {
      const ip = parseIp(v)
      if (ip === null) return `Adresă invalidă: ${v}`
      if (k === 'gateway') p.gw = ip || null
      else if (k === 'dns') p.dns = ip || null
      else if (k === 'start') p.start = ip
      else p.len = maskLen(ip)
    } else return `Opțiune necunoscută: ${words[i]}`
  }
  if (p.start === null) return 'Lipsește adresa de start.'
  if (p.len < 1) return 'Masca lipsește sau este invalidă.'
  return p
}

const winPing = (ip, r, n = 4) => {
  const a = addrStr(ip)
  const bytes = is6(ip) ? '' : ' bytes=32'
  const one = r.ok ? `Reply from ${a}:${bytes} time<1ms TTL=${Math.max(1, 255 - r.hops.length)}`
    : r.leg === 'request' && r.hops.length && ['acl', 'noroute'].includes(r.kind) ? `Reply from ${replier(r)}: Destination host unreachable.` : 'Request timed out.'
  return `\nPinging ${a} with 32 bytes of data:\n\n${Array(n).fill(one).join('\n')}\n\nPing statistics for ${a}:\n    Packets: Sent = ${n}, Received = ${r.ok ? n : 0}, Lost = ${r.ok ? 0 : n} (${r.ok ? 0 : 100}% loss)${r.ok ? ',\nApproximate round trip times in milli-seconds:\n    Minimum = 0ms, Maximum = 0ms, Average = 0ms' : ''}`
}
const replier = (r) => {
  const i = r.inIf
  return i?.ip ? ipStr(i.ip.ip) : i ? ip6Str(i.ip6.addrs[0]?.ip ?? llOf(i)) : ''
}

function ipconfig(net, dev, all) {
  const i = [...dev.ifs.values()][0]
  const c = net.calc
  const a = c.addr4.get(i)?.[0]
  const lease = c.leases.get(i)
  const auto = c.auto6.get(i)
  const apipa = i.dhcp && !a && !i.released
  const row = (k, v) => `   ${k.padEnd(30, '.')}: ${v}`
  const v6 = (c.addr6.get(i) ?? []).map((x) => ip6Str(x.ip))
  const gw = i.dhcp ? lease?.gw : i.gw
  const out = [`\n${i.name} Connection:(default port)\n`]
  if (all) out.push(row('Physical Address', i.mac.toUpperCase()))
  out.push(row('Link-local IPv6 Address', ip6Str(llOf(i))), row('IPv6 Address', v6[0] ?? '::'), ...v6.slice(1).map((x) => row('', x)),
    row(apipa ? 'Autoconfiguration IPv4' : 'IPv4 Address', a ? ipStr(a.ip) : apipa ? `169.254.${parseInt(i.mac.slice(10, 12), 16)}.${(parseInt(i.mac.slice(12), 16) % 253) + 1}` : '0.0.0.0'),
    row('Subnet Mask', a ? ipStr(lenMask(a.len)) : apipa ? '255.255.0.0' : '0.0.0.0'),
    row('Default Gateway', [i.gw6 ?? auto?.gw ?? null, gw ?? null].filter((x) => x !== null).map(addrStr).join(', ') || '0.0.0.0'))
  if (all) {
    out.push(row('DHCP Enabled', i.dhcp ? 'Yes' : 'No'))
    if (lease) out.push(row('DHCP Server', ipStr([...lease.dev.ifs.values()].flatMap((x) => c.addr4.get(x) ?? [])[0]?.ip ?? 0)))
    out.push(row('DNS Servers', dev.dns ?? (lease?.dns ? ipStr(lease.dns) : auto?.dns ? ip6Str(auto.dns) : '0.0.0.0')))
    const domain = lease?.domain ?? auto?.domain
    if (domain) out.push(row('DNS Suffix', domain))
  }
  return out.join('\n')
}

function setDhcp(net, i) {
  if (!i.dhcp) i.dhcpSeq = ++net.seq
  Object.assign(i, { dhcp: true, released: false, ip: null, gw: null })
  net.touch()
  const l = net.calc.leases.get(i)
  return l ? good(`DHCP request successful.\n   IP ${ipStr(l.ip)} ${ipStr(lenMask(l.len))}, gateway ${l.gw === null ? '-' : ipStr(l.gw)}`) : good('DHCP request failed. APIPA is being used.')
}

const SERVICES = ['http', 'https', 'ftp', 'telnet', 'ssh', 'dns', 'tftp', 'smtp', 'pop3', 'ntp', 'syslog', 'snmp', 'radius', 'tacacs']

export function runHost(net, s, line) {
  const { dev } = s
  const w = line.trim().split(/\s+/)
  const cmd = w[0].toLowerCase()
  const i = [...dev.ifs.values()][0]
  const target = (name) => (name ? resolveName(net, dev, name) : null)
  if (!cmd || cmd.startsWith('!')) return good()
  switch (cmd) {
    case 'help': case '?': return { ok: true, output: hostHelp(dev) }
    case 'cls': case 'exit': return good()
    case 'ipconfig': {
      const opt = (w[1] ?? '').toLowerCase()
      if (opt && !opt.startsWith('/')) return runHost(net, s, ['ip', ...w.slice(1)].join(' '))
      if (opt === '/renew') return i.dhcp ? setDhcp(net, i) : bad('Port is not configured for DHCP. Foloseste "ip dhcp".')
      if (opt === '/release') {
        if (!i.dhcp) return bad('Port is not configured for DHCP.')
        i.released = true
        net.touch()
        return good(ipconfig(net, dev, false))
      }
      return opt && opt !== '/all' ? bad('Invalid Command.') : good(ipconfig(net, dev, opt === '/all'))
    }
    case 'ip': {
      if (w[1]?.toLowerCase() === 'dhcp' && w.length === 2) return setDhcp(net, i)
      const ip = parseIp(w[1] ?? '')
      const len = maskLen(parseIp(w[2] ?? '') ?? 1)
      const gw = w[3] ? parseIp(w[3]) : null
      if (ip === null || len < 1 || (w[3] && gw === null) || w.length > 4) return bad('Utilizare: ip <adresă> <mască> [gateway]  |  ip dhcp')
      if (!netmaskOk(ip, len)) return bad('Adresa este adresa de rețea sau de broadcast, ori masca este invalidă.')
      Object.assign(i, { ip: { ip, len }, gw: gw || null, dhcp: false, released: false })
      net.touch()
      return good()
    }
    case 'ipv6': {
      const opt = (w[1] ?? '').toLowerCase()
      if (opt === 'auto' || opt === 'dhcp') {
        Object.assign(i.ip6, { autoconfig: opt === 'auto', dhcp: opt === 'dhcp', addrs: [] })
        i.gw6 = null
        net.touch()
        return good()
      }
      const p = parsePrefix(w[1] ?? '')
      const gw = w[2] ? parseIp6(w[2]) : null
      if (!p || !is6(p.ip) || (w[2] && gw === null) || w.length > 3) return bad('Utilizare: ipv6 <adresă/prefix> [gateway]  |  ipv6 auto  |  ipv6 dhcp')
      Object.assign(i.ip6, { autoconfig: false, dhcp: false, addrs: [p] })
      i.gw6 = gw
      net.touch()
      return good()
    }
    case 'dns':
      if (parseIp(w[1] ?? '') === null && parseIp6(w[1] ?? '') === null) return bad('Utilizare: dns <adresă>')
      dev.dns = w[1]
      net.touch()
      return good()
    case 'ping': {
      const name = w.slice(1).find((x) => !x.startsWith('-') && !/^\d+$/.test(x))
      const ip = target(name)
      if (!name) return bad('Utilizare: ping <adresă>')
      if (ip === null) return bad(`Ping request could not find host ${name}. Please check the name and try again.`)
      const ctx = liveCtx(net)
      const r = ping(net.calc, dev, ip, { oif: i, ctx })
      commitCtx(net, ctx)
      return good(winPing(ip, r))
    }
    case 'tracert': {
      const ip = target(w[1])
      if (ip === null) return bad('Unable to resolve target system name.')
      const t = trace(net, dev, ip)
      const ms = (a) => (a === null ? '*        *        *     Request timed out.' : '1 ms     0 ms     0 ms      ' + addrStr(a))
      return good(`\nTracing route to ${addrStr(ip)} over a maximum of 30 hops:\n\n${t.hops.map((a, k) => `  ${String(k + 1).padEnd(4)}${ms(a)}`).join('\n')}\n\n${t.done ? 'Trace complete.' : 'Trace stopped: no reply.'}`)
    }
    case 'arp': {
      if (w[1] === '-d') {
        dev.arp.clear()
        return good()
      }
      if (w[1] !== '-a') return bad('Utilizare: arp -a | arp -d')
      return good(dev.arp.size ? '  Internet Address      Physical Address      Type\n' + [...dev.arp].map(([ip, e]) => `  ${ipStr(ip).padEnd(22)}${e.mac.padEnd(22)}dynamic`).join('\n') : 'No ARP Entries Found')
    }
    case 'telnet': case 'ssh': {
      const user = cmd === 'ssh' ? w[w.indexOf('-l') + 1] : null
      const name = cmd === 'ssh' ? w[w.length - 1] : w[1]
      if (!name || (cmd === 'ssh' && (w.length !== 4 || !w.includes('-l')))) return bad(cmd === 'ssh' ? 'Utilizare: ssh -l <utilizator> <adresă>' : 'Utilizare: telnet <adresă>')
      const ip = target(name)
      return ip === null ? bad(`Invalid host ${name}`) : openSession(net, s, ip, cmd, user)
    }
    case 'nslookup': {
      const ip = target(w[1])
      return ip === null ? bad(`*** Can't find ${w[1] ?? ''}: Non-existent domain`) : good(`Name:    ${w[1]}\nAddress: ${addrStr(ip)}`)
    }
    case 'service':
      if (dev.kind !== 'server') break
      if (!SERVICES.includes(w[1]?.toLowerCase()) || !/^(on|off)$/i.test(w[2] ?? '')) return bad(`Utilizare: service <${SERVICES.join('|')}> <on|off>`)
      dev.services[w[2].toLowerCase() === 'on' ? 'add' : 'delete'](w[1].toLowerCase())
      net.touch()
      return good()
    case 'no':
      if (dev.kind !== 'server' || w[1]?.toLowerCase() !== 'dhcp' || w[2]?.toLowerCase() !== 'pool') break
      if (!dev.dhcpd.pools.delete(w[3])) return bad(`Pool inexistent: ${w[3] ?? ''}`)
      net.touch()
      return good()
    case 'dhcp': {
      if (dev.kind !== 'server') break
      const opt = (w[1] ?? 'show').toLowerCase()
      if (opt === 'on' || opt === 'off') {
        dev.dhcpd.on = opt === 'on'
        net.touch()
        return good()
      }
      if (opt === 'show') return good([`Serviciu DHCP: ${dev.dhcpd.on ? 'pornit' : 'oprit'}`, ...[...dev.dhcpd.pools.values()].map((p) => poolText(p))].join('\n'))
      if (opt !== 'pool') return bad('Utilizare: dhcp on | off | show | pool <nume> ...')
      const p = parsePool(w.slice(2))
      if (typeof p === 'string') return bad(p)
      dev.dhcpd.pools.set(p.name, p)
      net.touch()
      return good()
    }
    default:
  }
  return bad('Invalid Command.')
}
