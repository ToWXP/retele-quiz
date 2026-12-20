// Grading: every check looks at the resulting state, never at the commands that produced it.
import { parseAddr, parsePrefix, parseMac, parseVlans, vlanStr, addrStr, ip6Str, netOf, inNet, is6, parseIp6 } from './ip.js'
import { parseIfName, portName } from './grammar.js'
import { md5crypt, untype7 } from './crypt.js'
import { isHost } from './device.js'
import { aceText } from './acl.js'
import { ping, connect, addrsOf } from './forward.js'
import { sections, lineLines } from './render.js'
import { isSaved } from './cmd-exec.js'

/* ── canonical form of a configuration line, so that equivalent spellings compare equal ── */
export function canon(line, passwords = true) {
  let l = line.trim().replace(/\s+/g, ' ')
  const banner = /^(banner \w+) (\^C|\S)([\s\S]*)\2$/.exec(line.trim())
  if (banner) return `${banner[1]} ^C${banner[3].trim()}^C`
  if (/^(description|name|hostname|remark|banner)\b/.test(l)) return l
  if (passwords) {
    const es = /^((?:enable|username .*?) secret) (?:(0|5|9) )?(\S.*)$/.exec(l)
    if (es) return `${es[1]} ${es[2] === '5' || es[2] === '9' ? es[3] : md5crypt(es[3])}`
    const pw = /^((?:enable |username .*? )?password) (?:(0|7) )?(\S.*)$/.exec(l)
    if (pw) return `${pw[1]} ${pw[2] === '7' ? untype7(pw[3]) ?? pw[3] : pw[3]}`
  } else if (/(password|secret) /.test(l)) return l
  l = l.replace(/dot1q/i, 'dot1Q').replace(/\b(eq|gt|lt|neq) (\d+)\b/g, (m, op, p) => `${op} ${portName(+p)}`)
  l = l.replace(/^(.* vlan) ([\d,-]+)(?= |$)/, (m, a, b) => (parseVlans(b) ? `${a} ${vlanStr(parseVlans(b))}` : m))
  return l.split(' ').map((t) => {
    const mac = parseMac(t)
    if (mac && t.includes('.')) return mac
    if (!t.includes(':')) return t
    const p = t.includes('/') ? parsePrefix(t) : null
    const a = p ? p.ip : parseIp6(t)
    return a === null || !is6(a) ? t : ip6Str(a) + (p ? `/${p.len}` : '')
  }).join(' ')
}

const LINES = /^line (con|console|aux|vty) (\d+)(?: (\d+))?$/
function sectionName(s) {
  const t = s.trim().replace(/\s+/g, ' ')
  const i = /^interface (.+)$/i.exec(t)
  return i ? 'interface ' + (parseIfName(i[1]) ?? i[1]) : t
}
// -> list of line groups that must each satisfy the check, or null when the section does not exist
function linesFor(dev, section) {
  if (isHost(dev)) return [sections(dev)[0].body]
  if (!section) {
    const all = sections(dev, true).flatMap((s) => (s.h ? [s.h] : s.body))
    // Grouped VLAN lists are also readable one VLAN at a time.
    for (const l of [...all]) {
      const m = /^((?:no )?(?:spanning-tree|ip dhcp snooping|ip arp inspection) vlan) ([\d,-]+)(.*)$/.exec(l)
      if (m && /\D/.test(m[2])) all.push(...parseVlans(m[2]).map((v) => `${m[1]} ${v}${m[3]}`))
    }
    return [all]
  }
  const name = sectionName(section)
  const m = LINES.exec(name)
  if (m) {
    const list = dev.lines[m[1].startsWith('con') ? 'con' : m[1]]
    const to = +(m[3] ?? m[2])
    if (m[1] === 'vty' && to >= dev.vtyCount) return null
    return list.slice(+m[2], to + 1).map((l) => lineLines(l, m[1] === 'vty'))
  }
  const acl = /^ip access-list (?:standard|extended) (\d+)$/.exec(name)
  if (acl) return dev.acls.has(acl[1]) ? [dev.acls.get(acl[1]).entries.map(aceText)] : null
  const found = sections(dev, true).find((s) => s.h === name)
  return found ? [found.body] : null
}

const list = (x) => (Array.isArray(x) ? x : [x])
const where = (dev, c) => `${dev.label}${c.section ? `, „${c.section}”` : ''}`

const CHECKS = {
  config(net, c) {
    const dev = net.byId(c.device)
    const groups = linesFor(dev, c.section)
    if (!groups) return c.has === undefined && c.matches === undefined ? [true] : [false, `${where(dev, c)}: secțiunea nu există.`]
    for (const g of groups) {
      const canonical = g.map((l) => canon(l))
      if (c.has !== undefined) for (const h of list(c.has)) if (!canonical.includes(canon(h))) return [false, `${where(dev, c)}: lipsește „${h}”.`]
      if (c.matches !== undefined) for (const m of list(c.matches)) if (!g.some((l) => new RegExp(m).test(l))) return [false, `${where(dev, c)}: nicio linie de forma ${m}.`]
      if (c.lacks !== undefined) for (const x of list(c.lacks)) if (g.some((l) => canon(l, false) === canon(x, false))) return [false, `${where(dev, c)}: „${x}” nu ar trebui să existe.`]
    }
    return [true]
  },
  ping(net, c) {
    const from = net.byId(c.from)
    const to = target(net, c.to)
    if (to === null) return [false, `${c.to} nu are adresă IP activă.`]
    const r = ping(net.calc, from, to, { oif: [...from.ifs.values()][0] })
    return verdict(c, r, `ping ${from.label} → ${c.to}`)
  },
  connect(net, c) {
    const from = net.byId(c.from)
    const to = target(net, c.to)
    if (to === null) return [false, `${c.to} nu are adresă IP activă.`]
    const proto = c.proto ?? 'tcp'
    return verdict(c, connect(net.calc, from, to, proto, c.port), `${proto}/${c.port} ${from.label} → ${c.to}`)
  },
  pcip(net, c) {
    const dev = net.byId(c.device)
    const i = [...dev.ifs.values()][0]
    const six = !!c.inSubnet && c.inSubnet.includes(':')
    const want = c.inSubnet ? parsePrefix(c.inSubnet) : null
    const addrs = addrsOf(net.calc, i, six)
    const a = addrs.find((x) => !want || inNet(x.ip, want.ip, want.len)) ?? addrs[0]
    if (!a) return [false, `${dev.label} nu are adresă IP${i.dhcp ? ` (DHCP: ${net.calc.leaseFail.get(i) ?? 'portul este down'})` : ''}.`]
    if (want && (!inNet(a.ip, want.ip, want.len) || a.len !== want.len)) return [false, `${dev.label} are ${addrStr(a.ip)}/${a.len}, nu o adresă din ${c.inSubnet}.`]
    if (c.ip && a.ip !== parseAddr(c.ip)) return [false, `${dev.label} are ${addrStr(a.ip)}, nu ${c.ip}.`]
    const lease = net.calc.leases.get(i)
    const auto = net.calc.auto6.get(i)
    const gw = six ? i.gw6 ?? auto?.gw : i.dhcp ? lease?.gw : i.gw
    if (c.gateway && gw !== parseAddr(c.gateway)) return [false, `${dev.label} are gateway ${gw === null || gw === undefined ? 'nesetat' : addrStr(gw)}, nu ${c.gateway}.`]
    const dns = dev.dns ? parseAddr(dev.dns) : six ? auto?.dns : lease?.dns
    if (c.dns && dns !== parseAddr(c.dns)) return [false, `${dev.label} are DNS ${dns === null || dns === undefined ? 'nesetat' : addrStr(dns)}, nu ${c.dns}.`]
    if (c.dhcp !== undefined && c.dhcp !== i.dhcp) return [false, `${dev.label} ${c.dhcp ? 'nu folosește DHCP' : 'folosește DHCP'}.`]
    return [true]
  },
  neighbor(net, c) {
    const dev = net.byId(c.device)
    const other = net.byId(c.with)
    const six = /v3|6$/.test(c.proto)
    const kind = c.proto.startsWith('eigrp') ? 'eigrp' : 'ospf'
    const insts = net.calc[kind + (six ? '6' : '')].filter((i) => i.dev === dev)
    const peers = insts.flatMap((i) => i.ifs.flatMap((x) => x.peers.filter((p) => p.inst.dev === other)))
    const ok = peers.some((p) => !p.why)
    if (ok === (c.expect ?? true)) return [true]
    if (ok) return [false, `${dev.label} și ${other.label} sunt vecini ${c.proto.toUpperCase()}, dar nu ar trebui.`]
    return [false, `${dev.label} nu are vecin ${c.proto.toUpperCase()} pe ${other.label}: ${peers[0]?.why ?? (insts.length ? 'interfețele comune nu rulează protocolul sau sunt down' : 'protocolul nu rulează')}.`]
  },
  route(net, c) {
    const dev = net.byId(c.device)
    const p = parsePrefix(c.prefix)
    const net0 = netOf(p.ip, p.len)
    const r = (net.calc[is6(p.ip) ? 'rib6' : 'rib4'].get(dev) ?? []).find((x) => x.net === net0 && x.len === p.len && x.src !== 'L' && x.src !== 'GW')
    const flat = (s) => s.replace(/\s/g, '')
    const src = !r || !c.source || flat(r.src).startsWith(flat(c.source))
    const via = !r || !c.via || r.nhs.some((n) => (n.ip !== null && n.ip === parseAddr(c.via)) || n.ifc.name === parseIfName(c.via))
    const ok = !!r && src && via
    if (ok === (c.expect ?? true)) return [true]
    if (ok) return [false, `${dev.label}: ruta ${c.prefix} nu ar trebui să existe.`]
    if (!r) return [false, `${dev.label}: ruta ${c.prefix} nu este în tabela de rutare.`]
    return [false, src ? `${dev.label}: ruta ${c.prefix} nu trece prin ${c.via}.` : `${dev.label}: ruta ${c.prefix} este „${r.src}”, nu „${c.source}”.`]
  },
  etherchannel(net, c) {
    const dev = net.byId(c.device)
    const names = (c.ports ?? [...dev.ifs.values()].filter((i) => i.ch?.group === c.group).map((i) => i.name)).map((n) => parseIfName(n))
    if (!names.length) return [false, `${dev.label}: grupul ${c.group} nu are porturi.`]
    for (const n of names) {
      const i = dev.ifs.get(n)
      if (i?.ch?.group !== c.group) return [false, `${dev.label}: ${n} nu este în channel-group ${c.group}.`]
      if (net.calc.l2.flags.get(i) !== 'P') return [false, `${dev.label}: ${n} nu este agregat în Port-channel${c.group} (verifică modurile și setările de la ambele capete).`]
    }
    return [true]
  },
  stpRoot(net, c) {
    const dev = net.byId(c.device)
    const n = net.calc.l2.nodes.get(`${dev.id}/${c.vlan}`)
    if (!n) return [false, `${dev.label} nu are VLAN-ul ${c.vlan}.`]
    return n.root === n ? [true] : [false, `Root bridge pentru VLAN ${c.vlan} este ${n.root.dev.label}, nu ${dev.label}.`]
  },
  saved(net, c) {
    const dev = net.byId(c.device)
    return isSaved(dev) ? [true] : [false, `${dev.label}: configurația nu este salvată în startup-config.`]
  },
}

function verdict(c, r, what) {
  const want = c.expect ?? true
  if (r.ok === want) return [true]
  return want ? [false, `${what} nu funcționează: ${r.why}.`] : [false, `${what} funcționează, dar ar trebui blocat.`]
}

// An address, or the first usable address of a device.
function target(net, to) {
  const direct = parseAddr(to)
  if (direct !== null) return direct
  const dev = net.byId(to)
  for (const map of [net.calc.addr4, net.calc.addr6]) {
    for (const i of dev.ifs.values()) if (net.calc.l2.up.get(i) && map.get(i)?.length) return map.get(i)[0].ip
  }
  return null
}

const REQUIRED = { config: ['device'], ping: ['from', 'to'], connect: ['from', 'to', 'port'], pcip: ['device'], neighbor: ['device', 'proto', 'with'], route: ['device', 'prefix'], etherchannel: ['device', 'group'], stpRoot: ['device', 'vlan'], saved: ['device'] }
// Problems in the definition of a check itself (for the validator).
export function checkProblem(net, c) {
  if (!CHECKS[c.type]) return `tip de verificare necunoscut "${c.type}"`
  for (const k of REQUIRED[c.type]) if (c[k] === undefined) return `lipsește "${k}"`
  for (const k of ['device', 'from', 'with']) if (c[k] !== undefined && !net.find(c[k])) return `dispozitiv necunoscut "${c[k]}"`
  if (c.to !== undefined && parseAddr(c.to) === null && !net.find(c.to)) return `destinație necunoscută "${c.to}"`
  for (const k of ['prefix', 'inSubnet']) if (c[k] !== undefined && !parsePrefix(c[k])) return `prefix invalid "${c[k]}"`
  if (c.type === 'neighbor' && !/^(ospf|ospfv3|eigrp|eigrpv6)$/.test(c.proto)) return `protocol necunoscut "${c.proto}"`
  if (c.type === 'config' && c.has === undefined && c.matches === undefined && c.lacks === undefined) return 'lipsește has / matches / lacks'
  if (c.matches !== undefined) {
    try {
      list(c.matches).forEach((m) => new RegExp(m))
    } catch {
      return `expresie regulată invalidă "${c.matches}"`
    }
  }
  return null
}

export function runCheck(net, c) {
  const bad = checkProblem(net, c)
  if (bad) return { ok: false, detail: `Verificare greșită: ${bad}` }
  const [ok, detail = ''] = CHECKS[c.type](net, c)
  return { ok, detail: ok ? '' : c.desc ? `${c.desc} (${detail})` : detail }
}
