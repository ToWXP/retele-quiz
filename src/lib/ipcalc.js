// Calcule IPv4 / IPv6, funcții pure.
// IPv4: adresele sunt numere fără semn pe 32 de biți. IPv6: BigInt pe 128 de biți.
// Funcțiile parse* întorc null la intrare invalidă; nu aruncă excepții.

const U32 = 0xffffffff

// ---------------------------------------------------------------- IPv4

/** "192.168.1.1" -> număr; null dacă nu e valid (și pentru zerouri inițiale: "010"). */
export function parseIPv4(text) {
  const parts = String(text ?? '').trim().split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null
    const octet = Number(part)
    if (octet > 255) return null
    value = value * 256 + octet
  }
  return value
}

export function octetsOf(ip) {
  return [ip >>> 24, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255]
}

export function formatIPv4(ip) {
  return octetsOf(ip).join('.')
}

/** "10.0.0.0/8" -> { ip, prefix }; null dacă nu e valid. Nu normalizează adresa la rețea. */
export function parseCidr(text) {
  const match = /^([\d.]+)\s*\/\s*(\d{1,2})$/.exec(String(text ?? '').trim())
  if (!match) return null
  const ip = parseIPv4(match[1])
  const prefix = Number(match[2])
  return ip === null || prefix > 32 ? null : { ip, prefix }
}

export function formatCidr(ip, prefix) {
  return `${formatIPv4(ip)}/${prefix}`
}

// `x << 32` este `x << 0` în JavaScript, deci /0 se tratează separat.
export function prefixToMask(prefix) {
  return prefix === 0 ? 0 : (U32 << (32 - prefix)) >>> 0
}

/** Prefixul unei măști; null dacă masca nu e contiguă. */
export function maskToPrefix(mask) {
  const prefix = popcount(mask)
  return prefixToMask(prefix) === mask ? prefix : null
}

export function invert(mask) {
  return ~mask >>> 0
}

export function prefixToWildcard(prefix) {
  return invert(prefixToMask(prefix))
}

export function wildcardToPrefix(wildcard) {
  return maskToPrefix(invert(wildcard))
}

export function popcount(value) {
  let count = 0
  for (let rest = value >>> 0; rest !== 0; rest = (rest & (rest - 1)) >>> 0) count++
  return count
}

export function networkOf(ip, prefix) {
  return (ip & prefixToMask(prefix)) >>> 0
}

/** Ultima adresă din bloc. La /31 și /32 nu există un broadcast propriu-zis. */
export function broadcastOf(ip, prefix) {
  return (ip | prefixToWildcard(prefix)) >>> 0
}

export function firstHost(ip, prefix) {
  return networkOf(ip, prefix) + (prefix >= 31 ? 0 : 1)
}

export function lastHost(ip, prefix) {
  return broadcastOf(ip, prefix) - (prefix >= 31 ? 0 : 1)
}

export function addressCount(prefix) {
  return 2 ** (32 - prefix)
}

/** Gazde utilizabile: /31 -> 2 (RFC 3021), /32 -> 1, altfel 2^h - 2. */
export function hostCount(prefix) {
  return prefix >= 31 ? addressCount(prefix) : addressCount(prefix) - 2
}

export function contains(network, prefix, ip) {
  return networkOf(network, prefix) === networkOf(ip, prefix)
}

export function classOf(ip) {
  const first = ip >>> 24
  if (first < 128) return 'A'
  if (first < 192) return 'B'
  if (first < 224) return 'C'
  return first < 240 ? 'D' : 'E'
}

// De la cel mai specific la cel mai general: se întoarce prima potrivire.
const SPECIAL_V4 = [
  ['255.255.255.255/32', 'broadcast limitat'],
  ['0.0.0.0/8', 'această rețea'],
  ['10.0.0.0/8', 'privată'],
  ['172.16.0.0/12', 'privată'],
  ['192.168.0.0/16', 'privată'],
  ['100.64.0.0/10', 'CGNAT'],
  ['127.0.0.0/8', 'loopback'],
  ['169.254.0.0/16', 'link-local (APIPA)'],
  ['192.0.2.0/24', 'documentație'],
  ['198.51.100.0/24', 'documentație'],
  ['203.0.113.0/24', 'documentație'],
  ['198.18.0.0/15', 'teste de performanță'],
  ['224.0.0.0/4', 'multicast'],
  ['240.0.0.0/4', 'experimentală'],
].map(([cidr, kind]) => ({ ...parseCidr(cidr), kind }))

export function kindOf(ip) {
  return SPECIAL_V4.find(range => contains(range.ip, range.prefix, ip))?.kind ?? 'publică'
}

export function isPrivate(ip) {
  return kindOf(ip) === 'privată'
}

/** Cel mai specific prefix care acoperă toate rețelele din listă ([{ ip, prefix }]). */
export function summarize(networks) {
  if (networks.length === 0) return null
  const low = Math.min(...networks.map(n => networkOf(n.ip, n.prefix)))
  const high = Math.max(...networks.map(n => broadcastOf(n.ip, n.prefix)))
  const prefix = Math.clz32((low ^ high) >>> 0)
  return { ip: networkOf(low, prefix), prefix }
}

/** Cel mai lung prefix cu cel puțin `hosts` adrese utilizabile (rețea și broadcast excluse). */
export function prefixForHosts(hosts) {
  for (let prefix = 30; prefix >= 0; prefix--) {
    if (hostCount(prefix) >= hosts) return prefix
  }
  return null
}

/**
 * Plan VLSM ca în baremele AcadNet: cerințele se sortează descrescător după numărul de gazde
 * (la egalitate rămâne ordinea din listă) și se alocă una după alta, fără goluri.
 * requests: [{ name, hosts }]. Întoarce alocările în ordinea alocării sau null dacă nu încap.
 */
export function vlsm(ip, prefix, requests) {
  const end = broadcastOf(ip, prefix)
  let next = networkOf(ip, prefix)
  const plan = []
  for (const request of [...requests].sort((a, b) => b.hosts - a.hosts)) {
    const size = prefixForHosts(request.hosts)
    if (size === null || next + addressCount(size) - 1 > end) return null
    plan.push({ ...request, network: next, prefix: size, broadcast: broadcastOf(next, size) })
    next += addressCount(size)
  }
  return plan
}

/** Potrivire ACL: biții 0 din wildcard trebuie să coincidă, biții 1 sunt ignorați. */
export function matchesWildcard(ip, base, wildcard) {
  return ((ip ^ base) & invert(wildcard)) === 0
}

/** Lista minimă de perechi adresă + wildcard contiguu care acoperă exact intervalul [first, last]. */
export function rangeToWildcards(first, last) {
  const entries = []
  let next = first
  while (next <= last) {
    let size = 1
    while (next % (size * 2) === 0 && next + size * 2 - 1 <= last) size *= 2
    entries.push({ address: next, wildcard: size - 1 })
    next += size
  }
  return entries
}

// ---------------------------------------------------------------- IPv6

const ALL_ONES_V6 = (1n << 128n) - 1n

/** Adresă IPv6 (inclusiv forma cu IPv4 la final) -> BigInt; null dacă nu e validă. */
export function parseIPv6(text) {
  let source = String(text ?? '').trim().toLowerCase()
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(source)
  if (tail) {
    const v4 = parseIPv4(tail[2])
    if (v4 === null) return null
    source = `${tail[1]}${(v4 >>> 16).toString(16)}:${(v4 & 0xffff).toString(16)}`
  }
  const halves = source.split('::')
  if (halves.length > 2) return null
  const [head, rest] = halves.map(half => (half === '' ? [] : half.split(':')))
  let groups = head
  if (rest) {
    const missing = 8 - head.length - rest.length
    if (missing < 1) return null
    groups = [...head, ...Array(missing).fill('0'), ...rest]
  }
  if (groups.length !== 8 || !groups.every(group => /^[0-9a-f]{1,4}$/.test(group))) return null
  return groups.reduce((value, group) => (value << 16n) | BigInt(`0x${group}`), 0n)
}

export function groupsOf(value) {
  return Array.from({ length: 8 }, (_, i) => Number((value >> BigInt(112 - 16 * i)) & 0xffffn))
}

/** Forma completă: 8 grupuri a câte 4 cifre hexazecimale. */
export function expandIPv6(value) {
  return groupsOf(value).map(group => group.toString(16).padStart(4, '0')).join(':')
}

/** Forma canonică RFC 5952: `::` pe cel mai lung șir de minimum 2 grupuri nule, primul la egalitate. */
export function compressIPv6(value) {
  const groups = groupsOf(value)
  let best = { start: -1, length: 1 }
  for (let start = 0; start < 8; start++) {
    let length = 0
    while (groups[start + length] === 0) length++
    if (length > best.length) best = { start, length }
  }
  const hex = groups.map(group => group.toString(16))
  if (best.start < 0) return hex.join(':')
  return `${hex.slice(0, best.start).join(':')}::${hex.slice(best.start + best.length).join(':')}`
}

export function parseCidr6(text) {
  const match = /^([0-9a-f:.]+)\s*\/\s*(\d{1,3})$/i.exec(String(text ?? '').trim())
  if (!match) return null
  const ip = parseIPv6(match[1])
  const prefix = Number(match[2])
  return ip === null || prefix > 128 ? null : { ip, prefix }
}

export function formatCidr6(value, prefix) {
  return `${compressIPv6(value)}/${prefix}`
}

export function networkOf6(value, prefix) {
  const hostBits = BigInt(128 - prefix)
  return (value >> hostBits) << hostBits
}

export function lastOf6(value, prefix) {
  return value | (ALL_ONES_V6 >> BigInt(prefix))
}

/** MAC în orice notație uzuală (aa:bb:.., aa-bb-.., aabb.ccdd.eeff) -> BigInt pe 48 de biți sau null. */
export function parseMac(text) {
  const source = String(text ?? '').trim().toLowerCase()
  const valid = /^([0-9a-f]{2}([:-])){5}[0-9a-f]{2}$|^([0-9a-f]{4}\.){2}[0-9a-f]{4}$|^[0-9a-f]{12}$/
  return valid.test(source) ? BigInt(`0x${source.replace(/[^0-9a-f]/g, '')}`) : null
}

export function formatMac(mac, style = 'colon') {
  const hex = mac.toString(16).padStart(12, '0')
  return style === 'cisco' ? hex.match(/.{4}/g).join('.') : hex.match(/../g).join(':')
}

/** Identificatorul de interfață EUI-64 (64 de biți): FFFE la mijloc, bitul U/L inversat. */
export function eui64InterfaceId(mac) {
  return (((mac >> 24n) << 40n) | (0xfffen << 24n) | (mac & 0xffffffn)) ^ (1n << 57n)
}

/** Adresa EUI-64 pentru un prefix /64. */
export function eui64(prefix64, mac) {
  return networkOf6(prefix64, 64) | eui64InterfaceId(mac)
}

/** Adresa multicast solicited-node (ff02::1:ffXX:XXXX). */
export function solicitedNode(value) {
  return (0xff0200000000000000000001ffn << 24n) | (value & 0xffffffn)
}

const TYPES_V6 = [
  ['::/128', 'nespecificată'],
  ['::1/128', 'loopback'],
  ['::ffff:0:0/96', 'IPv4-mapped'],
  ['fe80::/10', 'link-local'],
  ['fc00::/7', 'unique local'],
  ['ff00::/8', 'multicast'],
  ['2001:db8::/32', 'documentație'],
  ['2000::/3', 'global unicast'],
].map(([cidr, type]) => ({ ...parseCidr6(cidr), type }))

export function typeOf6(value) {
  return TYPES_V6.find(t => networkOf6(value, t.prefix) === t.ip)?.type ?? 'rezervată'
}

// ---------------------------------------------------------------- baze de numerație

const DIGITS = { 2: /^[01]+$/, 10: /^\d+$/, 16: /^[0-9a-f]+$/ }

/** Text în baza 2, 10 sau 16 -> număr. Acceptă spații între grupuri și prefixele 0b / 0x. */
export function parseBase(text, base) {
  let source = String(text ?? '').toLowerCase().replace(/\s+/g, '')
  if (base === 2) source = source.replace(/^0b/, '')
  if (base === 16) source = source.replace(/^0x/, '')
  if (!DIGITS[base].test(source)) return null
  const value = parseInt(source, base)
  return Number.isSafeInteger(value) ? value : null
}

export function formatBase(value, base, digits = 0) {
  return value.toString(base).toUpperCase().padStart(digits, '0')
}

export function binaryOctets(ip) {
  return octetsOf(ip).map(octet => formatBase(octet, 2, 8)).join('.')
}
