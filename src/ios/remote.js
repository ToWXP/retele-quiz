// telnet / ssh / ping / traceroute as used from both IOS devices and hosts.
import { parseAddr, parseIp, addrStr } from './ip.js'
import { ping, connect, newCtx, commitCtx, walk } from './forward.js'
import { newSession, startLogin } from './session.js'

export const liveCtx = (net) => newCtx(true, (net.history.length % 60000) + 1)

// Address, host table or DNS name -> address or null.
export function resolveName(net, dev, name) {
  const direct = parseAddr(name)
  if (direct !== null) return direct
  const own = dev.extra?.map((l) => /^ip host (\S+) (\S+)/.exec(l)).find((m) => m && m[1].toLowerCase() === name.toLowerCase())
  if (own) return parseIp(own[2])
  const lease = net.calc.leases.get([...dev.ifs.values()][0])
  const dns = dev.dns ?? (lease?.dns ? addrStr(lease.dns) : null) ?? dev.extra?.map((l) => /^ip name-server (\S+)/.exec(l)?.[1]).find(Boolean)
  const at = dns && parseAddr(dns)
  if (at === null || at === undefined) return null
  const r = connect(net.calc, dev, at, 'udp', 53)
  const rec = r.ok && r.dev.records?.[name.toLowerCase()]
  return rec ? parseAddr(rec) : null
}

export function openSession(net, s, ip, proto, user) {
  const ctx = liveCtx(net)
  const port = proto === 'ssh' ? 22 : 23
  const r = connect(net.calc, s.dev, ip, 'tcp', port, { ctx })
  commitCtx(net, ctx)
  const head = proto === 'ssh' ? '' : `Trying ${addrStr(ip)} ...`
  if (!r.ok) {
    if (r.kind !== 'refused') return { ok: false, output: proto === 'ssh' ? '% Connection timed out; remote host not responding\n' : head + '\n% Connection timed out; remote host not responding\n' }
    if (r.open.why === 'linia vty nu are parolă') return { ok: false, output: head + 'Open\n\n[Connection to ' + addrStr(ip) + ' closed by foreign host]\nPassword required, but none set\n' }
    return { ok: false, output: proto === 'ssh' ? '% Connection refused by remote host\n' : head + '\n% Connection refused by remote host\n' }
  }
  const con = [...net.consoles.values()].find((c) => c.stack.includes(s))
  if (!r.open.line) return { ok: true, output: head + 'Open\n[Connection to ' + addrStr(ip) + ' closed by foreign host]\n' }
  if (con.stack.length > 8) return { ok: false, output: '% Too many nested sessions\n' }
  const n = newSession(r.dev, 'vty')
  n.ip = ip
  con.stack.push(n)
  return { ok: true, output: (proto === 'ssh' ? '' : head + 'Open\n') + startLogin(n, r.open.line, r.open.auth, proto === 'ssh' ? user : null) }
}

export function iosPing(net, dev, ip, { src = null, oif = null, count = 5 } = {}) {
  const ctx = liveCtx(net)
  const r = ping(net.calc, dev, ip, { src, oif, ctx })
  commitCtx(net, ctx)
  const mark = r.ok ? '!' : r.leg === 'request' && r.hops.length && ['acl', 'noroute'].includes(r.kind) ? 'U' : '.'
  return { ok: r.ok, text: `\nType escape sequence to abort.\nSending ${count}, 100-byte ICMP Echos to ${addrStr(ip)}, timeout is 2 seconds:\n${src !== null ? `Packet sent with a source address of ${addrStr(src)}\n` : ''}${(mark === 'U' ? 'U.'.repeat(count) : mark.repeat(count)).slice(0, count)}\nSuccess rate is ${r.ok ? 100 : 0} percent (${r.ok ? count : 0}/${count})${r.ok ? ', round-trip min/avg/max = 1/1/1 ms' : ''}\n` }
}

// [address or null, ...] one entry per hop.
export function trace(net, dev, ip) {
  const out = []
  for (let ttl = 1; ttl <= 30; ttl++) {
    const ctx = newCtx()
    // The TTL is decremented by each router, so ttl = n expires at the n-th one.
    const r = ping(net.calc, dev, ip, { ctx, ttl })
    if (r.ok) return { done: true, hops: [...out, ip] }
    const at = r.leg === 'request' && r.kind === 'ttl' && r.inIf
    if (!at) {
      out.push(null)
      if (out.length >= 5 && out.slice(-5).every((x) => x === null)) break
      continue
    }
    const from = net.calc[typeof ip === 'bigint' ? 'addr6' : 'addr4'].get(at)?.[0]?.ip
    const back = from !== undefined && r.pkt.src !== undefined && walk(net.calc, r.dev, { src: from, dst: r.pkt.src, proto: 'icmp', icmp: 'ttl-exceeded', sport: 0, dport: r.pkt.sport }, ctx)
    out.push(back && back.ok ? from : null)
  }
  return { done: false, hops: out }
}
