// Address helpers. IPv4 = unsigned 32-bit Number, IPv6 = BigInt: the routing code is generic over both.

export function parseIp(s) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (!m) return null
  let n = 0
  for (let i = 1; i < 5; i++) {
    if (+m[i] > 255) return null
    n = n * 256 + +m[i]
  }
  return n
}
export const ipStr = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')

export const lenMask = (len) => (len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0)
// Prefix length of a contiguous mask, or -1.
export function maskLen(mask) {
  for (let l = 0; l <= 32; l++) if (lenMask(l) === mask) return l
  return -1
}
export const invert = (n) => ~n >>> 0
export const classLen = (ip) => (ip < 0x80000000 ? 8 : ip < 0xc0000000 ? 16 : ip < 0xe0000000 ? 24 : 32)
export const wildMatch = (ip, base, wild) => ((ip ^ base) & ~wild) === 0

export function parseIp6(s) {
  if (!/^[0-9a-f:.]+$/i.test(s) || !s.includes(':') || s.includes(':::')) return null
  const v4 = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (v4) {
    const n = parseIp(v4[2])
    if (n === null) return null
    s = v4[1] + (n >>> 16).toString(16) + ':' + (n & 0xffff).toString(16)
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const a = halves[0] ? halves[0].split(':') : []
  const b = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - a.length - b.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const parts = [...a, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...b]
  let n = 0n
  for (const p of parts) {
    if (!/^[0-9a-f]{1,4}$/i.test(p)) return null
    n = (n << 16n) | BigInt(parseInt(p, 16))
  }
  return n
}
export function ip6Str(n) {
  const w = []
  for (let i = 7; i >= 0; i--) w.push(Number((n >> BigInt(i * 16)) & 0xffffn))
  let best = -1
  let bestLen = 1
  for (let i = 0; i < 8; i++) {
    let j = i
    while (j < 8 && w[j] === 0) j++
    if (j - i > bestLen) { best = i; bestLen = j - i }
  }
  const hex = (arr) => arr.map((x) => x.toString(16).toUpperCase()).join(':')
  return best < 0 ? hex(w) : hex(w.slice(0, best)) + '::' + hex(w.slice(best + bestLen))
}
const MAX6 = (1n << 128n) - 1n
const mask6 = (len) => (len === 0 ? 0n : (MAX6 << BigInt(128 - len)) & MAX6)

export const is6 = (a) => typeof a === 'bigint'
export const netOf = (a, len) => (is6(a) ? a & mask6(len) : (a & lenMask(len)) >>> 0)
export const inNet = (a, net, len) => is6(a) === is6(net) && netOf(a, len) === netOf(net, len)
export const addrStr = (a) => (is6(a) ? ip6Str(a) : ipStr(a))
export const parseAddr = (s) => parseIp(s) ?? parseIp6(s)
export const pfx = (net, len) => `${addrStr(net)}/${len}`
export const isLinkLocal = (a) => is6(a) && a >> 118n === 0x3fan
export function parsePrefix(s) {
  const [a, l, more] = s.split('/')
  const ip = parseAddr(a)
  if (ip === null || more !== undefined || !/^\d{1,3}$/.test(l ?? '')) return null
  if (+l > (is6(ip) ? 128 : 32)) return null
  return { ip, len: +l }
}

export function parseMac(s) {
  if (!/^([0-9a-f]{4}\.){2}[0-9a-f]{4}$|^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$|^[0-9a-f]{12}$/i.test(s)) return null
  return s.replace(/[.:-]/g, '').toLowerCase().match(/.{4}/g).join('.')
}
export function eui64(mac) {
  const n = BigInt('0x' + mac.replace(/\./g, ''))
  return (((n >> 24n) << 40n) | (0xfffen << 24n) | (n & 0xffffffn)) ^ (1n << 57n)
}

export function parseVlans(s) {
  const out = new Set()
  for (const part of s.split(',')) {
    const m = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(part)
    if (!m) return null
    const a = +m[1]
    const b = +(m[2] ?? m[1])
    if (a < 1 || b > 4094 || b < a) return null
    for (let v = a; v <= b; v++) out.add(v)
  }
  return [...out].sort((x, y) => x - y)
}
export function vlanStr(list) {
  const v = [...list].sort((x, y) => x - y)
  const out = []
  for (let i = 0; i < v.length;) {
    let j = i
    while (v[j + 1] === v[j] + 1) j++
    out.push(j === i ? `${v[i]}` : j === i + 1 ? `${v[i]},${v[j]}` : `${v[i]}-${v[j]}`)
    i = j + 1
  }
  return out.join(',')
}
