// Access lists: matching and canonical text. A packet is { src, dst, proto, sport, dport, est, icmp }.
import { wildMatch, inNet, is6, ipStr, ip6Str } from './ip.js'
import { portName } from './grammar.js'

const hit = (p, v) => !p || (p.op === 'eq' ? v === p.a : p.op === 'neq' ? v !== p.a : p.op === 'gt' ? v > p.a : p.op === 'lt' ? v < p.a : v >= p.a && v <= p.b)
const addrHit = (a, ip) => !a || a.any || (a.wild !== undefined ? wildMatch(ip, a.ip, a.wild) : inNet(ip, a.ip, a.len))
const V6_ND = new Set(['nd-na', 'nd-ns', 'router-advertisement', 'router-solicitation'])

export function aceMatches(e, p) {
  if (e.remark !== undefined) return false
  if (!e.proto) return addrHit(e.src, p.src)
  if (e.proto !== 'ip' && e.proto !== 'ipv6' && e.proto !== p.proto) return false
  if (!addrHit(e.src, p.src) || !addrHit(e.dst, p.dst)) return false
  if (!hit(e.sport, p.sport) || !hit(e.dport, p.dport)) return false
  if (e.est && !p.est) return false
  return !e.icmp || e.icmp === p.icmp
}
export const aclFind = (dev, name, pkt) => {
  const acl = (is6(pkt.src) ? dev.acls6 : dev.acls).get(String(name))
  return acl ? { acl, ace: acl.entries.find((e) => aceMatches(e, pkt)) ?? null } : null
}
// An access-group that points to a missing or empty list filters nothing.
export function aclPermits(dev, name, pkt) {
  if (!name) return true
  const r = aclFind(dev, name, pkt)
  if (!r || !r.acl.entries.some((e) => e.remark === undefined)) return true
  if (!r.ace && is6(pkt.src) && V6_ND.has(pkt.icmp)) return true
  return r.ace?.act === 'permit'
}
// For NAT, access-class and the like a missing list matches nothing.
export const aclSelects = (dev, name, pkt) => aclFind(dev, name, pkt)?.ace?.act === 'permit'

const addrText = (a, std) => {
  if (a.any) return 'any'
  if (a.len !== undefined) return a.len === 128 ? `host ${ip6Str(a.ip)}` : `${ip6Str(a.ip)}/${a.len}`
  if (a.wild === 0) return std ? ipStr(a.ip) : `host ${ipStr(a.ip)}`
  return `${ipStr(a.ip)} ${ipStr(a.wild)}`
}
const portText = (p) => (p ? ` ${p.op} ${portName(p.a)}${p.op === 'range' ? ' ' + portName(p.b) : ''}` : '')
export function aceText(e) {
  if (e.remark !== undefined) return 'remark ' + e.remark
  if (!e.proto) return `${e.act} ${addrText(e.src, true)}${e.log ? ' log' : ''}`
  return `${e.act} ${e.proto} ${addrText(e.src)}${portText(e.sport)} ${addrText(e.dst)}${portText(e.dport)}${e.icmp ? ' ' + e.icmp : ''}${e.est ? ' established' : ''}${e.log ? ' log' : ''}`
}
