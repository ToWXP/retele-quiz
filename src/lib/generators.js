// Generatoare de exerciții pentru Antrenor.
//
// Generator: { id, title, description, topic, levels, generate(rng, level) -> exercițiu }
//   level: 1 ușor, 2 județeană, 3 națională; levels = descrierea fiecărui nivel.
// Exercițiu: { prompt, code?, fields, explanation, data }
//   câmp: { key, label, placeholder, answer, check(input) -> boolean, options?, inputMode? }
//   options = variante de ales (exact una trece de check); fără options = răspuns scris.
//   prompt / explanation: text cu `cod` inline; în explanation, liniile care încep cu 4 spații
//   sunt preformatate. data = parametrii bruți, pentru verificare independentă în teste.

import {
  addressCount, binaryOctets, broadcastOf, compressIPv6, contains, eui64, expandIPv6, firstHost, formatBase,
  formatCidr, formatCidr6, formatIPv4, formatMac, groupsOf, hostCount, lastHost, maskToPrefix, matchesWildcard,
  networkOf, networkOf6, octetsOf, parseBase, parseCidr, parseCidr6, parseIPv4, parseIPv6, popcount, prefixForHosts,
  prefixToMask, prefixToWildcard, solicitedNode, summarize, vlsm,
} from './ipcalc.js'

// ---------------------------------------------------------------- aleator

/** mulberry32: același seed produce mereu aceeași secvență de valori din [0, 1). */
export function createRng(seed = Date.now()) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1))
}

export function pick(rng, list) {
  return list[randInt(rng, 0, list.length - 1)]
}

export function shuffle(rng, list) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randInt(rng, 0, i)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

const chance = (rng, probability) => rng() < probability
const sample = (rng, list, size) => shuffle(rng, list).slice(0, size)

/** Repetă make() până când accept(rezultat) e adevărat. */
function until(make, accept) {
  for (;;) {
    const candidate = make()
    if (accept(candidate)) return candidate
  }
}

// ---------------------------------------------------------------- câmpuri

const clean = input => String(input ?? '').trim()

function ipField(key, label, value, placeholder = 'ex. 10.0.0.1') {
  return { key, label, placeholder, answer: formatIPv4(value), check: input => parseIPv4(input) === value }
}

const maskField = (key, label, value) => ipField(key, label, value, 'ex. 255.255.0.0')
const wildcardField = (key, label, value) => ipField(key, label, value, 'ex. 0.0.255.255')

function prefixField(key, label, prefix) {
  return {
    key, label, placeholder: 'ex. /20', answer: `/${prefix}`,
    check: input => /^\/?\s*\d{1,2}$/.test(clean(input)) && Number(clean(input).replace('/', '')) === prefix,
  }
}

/** Rețea cu prefix; acceptă și forma "adresă mască". */
function cidrField(key, label, ip, prefix) {
  return {
    key, label, placeholder: 'ex. 10.0.0.0/20', answer: formatCidr(ip, prefix),
    check: input => {
      const [address, mask, extra] = clean(input).split(/\s+/)
      if (mask && !extra && parseIPv4(mask) !== null) {
        return parseIPv4(address) === ip && maskToPrefix(parseIPv4(mask)) === prefix
      }
      const cidr = parseCidr(input)
      return cidr !== null && cidr.ip === ip && cidr.prefix === prefix
    },
  }
}

function cidr6Field(key, label, ip, prefix) {
  return {
    key, label, placeholder: 'ex. 2001:db8:1::/64', answer: formatCidr6(ip, prefix),
    check: input => {
      const cidr = parseCidr6(input)
      return cidr !== null && cidr.ip === ip && cidr.prefix === prefix
    },
  }
}

function ip6Field(key, label, value, placeholder = 'ex. 2001:db8::1') {
  return { key, label, placeholder, answer: compressIPv6(value), check: input => parseIPv6(input) === value }
}

function intField(key, label, value) {
  return {
    key, label, placeholder: 'număr', inputMode: 'numeric', answer: String(value),
    check: input => {
      const digits = String(input ?? '').replace(/\s+/g, '')
      return /^\d+$/.test(digits) && Number(digits) === value
    },
  }
}

function baseField(key, label, value, base, digits = 0) {
  return {
    key, label, placeholder: { 2: 'ex. 1010 0101', 10: 'ex. 165', 16: 'ex. A5' }[base],
    answer: formatBase(value, base, digits), check: input => parseBase(input, base) === value,
  }
}

function choiceField(key, label, options, answer) {
  return {
    key, label, placeholder: 'alege', options, answer,
    check: input => clean(input).toLowerCase() === answer.toLowerCase(),
  }
}

const yesNoField = (key, label, yes) => choiceField(key, label, ['Da', 'Nu'], yes ? 'Da' : 'Nu')

// ---------------------------------------------------------------- text

const ORDINALS = ['primul octet', 'al 2-lea octet', 'al 3-lea octet', 'al 4-lea octet']

/** Numeral + substantiv: 1 bit, 5 biți, 64 de biți. */
function count(n, plural, singular = plural) {
  if (n === 1) return `1 ${singular}`
  const rest = n % 100
  return n === 0 || (rest >= 1 && rest <= 19) ? `${n} ${plural}` : `${n} de ${plural}`
}
const bitsText = n => count(n, 'biți', 'bit')

const steps = (...items) => items.flat().filter(Boolean).map((item, i) => `${i + 1}. ${item}`).join('\n')
const lines = (...items) => items.flat().filter(Boolean).join('\n')

/** Tabel text aliniat pe coloane. */
function table(rows, indent = '') {
  const widths = rows[0].map((_, col) => Math.max(...rows.map(row => String(row[col]).length)))
  return rows.map(row => indent + row.map((cell, col) => String(cell).padEnd(widths[col])).join('  ').trimEnd()).join('\n')
}

/** Pașii pentru aflarea rețelei și a ultimei adrese cu metoda pasului din octetul interesant. */
function blockSteps(ip, prefix) {
  const mask = prefixToMask(prefix)
  const network = formatIPv4(networkOf(ip, prefix))
  const last = formatIPv4(broadcastOf(ip, prefix))
  const intro = `\`/${prefix}\` înseamnă masca \`${formatIPv4(mask)}\`.`
  if (prefix % 8 === 0) {
    return [
      intro,
      `Masca se termină exact la limita dintre octeți: octeții de gazdă devin 0 în adresa de rețea (\`${network}\`) și 255 în cea de broadcast (\`${last}\`).`,
    ]
  }
  const index = Math.floor(prefix / 8)
  const maskOctet = octetsOf(mask)[index]
  const step = 256 - maskOctet
  const octet = octetsOf(ip)[index]
  const start = octet - (octet % step)
  return [
    intro,
    `Octetul interesant este ${ORDINALS[index]}: pasul este 256 - ${maskOctet} = ${step}.`,
    `Cel mai mare multiplu de ${step} care nu depășește ${octet} este ${start}, deci rețeaua este \`${network}\`.`,
    `Blocul ține până la ${start} + ${step} - 1 = ${start + step - 1} în acel octet${index < 3 ? ', iar octeții următori sunt 255' : ''}: broadcast \`${last}\`.`,
  ]
}

// ---------------------------------------------------------------- adrese aleatoare

function randomPrivate(rng) {
  const kind = randInt(rng, 0, 2)
  if (kind === 0) return parseIPv4('192.168.0.0') + randInt(rng, 0, 0xffff)
  if (kind === 1) return parseIPv4('172.16.0.0') + randInt(rng, 0, 0xfffff)
  return parseIPv4('10.0.0.0') + randInt(rng, 0, 0xffffff)
}

function randomUnicast(rng) {
  const first = until(() => randInt(rng, 1, 223), octet => octet !== 127 && octet !== 169)
  return first * 2 ** 24 + randInt(rng, 0, 0xffffff)
}

function randomForLevel(rng, level) {
  if (level === 1) return parseIPv4('192.168.0.0') + randInt(rng, 0, 0xffff)
  return level === 2 ? randomPrivate(rng) : randomUnicast(rng)
}

const isHost = (ip, prefix) => ip !== networkOf(ip, prefix) && ip !== broadcastOf(ip, prefix)

const hexGroup = rng => randInt(rng, 1, 0xffff)
const fromGroups = groups => groups.reduce((value, group) => (value << 16n) | BigInt(group), 0n)
const hex4 = group => group.toString(16).padStart(4, '0')
const randomSite = rng => fromGroups([0x2001, 0xdb8, hexGroup(rng), 0, 0, 0, 0, 0])

// ---------------------------------------------------------------- generatoare IPv4

function generateSubnet(rng, level) {
  const prefix = level === 1 ? randInt(rng, 24, 30) : level === 2 ? randInt(rng, 17, 30) : randInt(rng, 9, 29)
  const ip = until(() => randomForLevel(rng, level), candidate => isHost(candidate, prefix))
  const shown = level === 3 ? `\`${formatIPv4(ip)}\` cu masca \`${formatIPv4(prefixToMask(prefix))}\`` : `\`${formatCidr(ip, prefix)}\``
  const fields = [
    ipField('network', 'Adresa de rețea', networkOf(ip, prefix)),
    ipField('broadcast', 'Adresa de broadcast', broadcastOf(ip, prefix)),
    ipField('first', 'Prima gazdă', firstHost(ip, prefix)),
    ipField('last', 'Ultima gazdă', lastHost(ip, prefix)),
  ]
  if (level === 3) fields.push(intField('hosts', 'Gazde utilizabile', hostCount(prefix)))
  return {
    prompt: `O gazdă are adresa ${shown}. Determină parametrii subrețelei.`,
    fields,
    explanation: steps(
      blockSteps(ip, prefix),
      `Prima gazdă = rețea + 1 = \`${formatIPv4(firstHost(ip, prefix))}\`, ultima gazdă = broadcast - 1 = \`${formatIPv4(lastHost(ip, prefix))}\`.`,
      level === 3 && `Gazde utilizabile: 2^${32 - prefix} - 2 = ${hostCount(prefix)}.`,
    ),
    data: { ip, prefix },
  }
}

function generateMask(rng, level) {
  const prefix = level === 1 ? randInt(rng, 24, 30) : level === 2 ? randInt(rng, 16, 30) : randInt(rng, 1, 31)
  const given = pick(rng, level === 1 ? ['prefix', 'mask'] : ['prefix', 'mask', 'wildcard'])
  const mask = prefixToMask(prefix)
  const wildcard = prefixToWildcard(prefix)
  const shown = {
    prefix: `prefixul \`/${prefix}\``,
    mask: `masca \`${formatIPv4(mask)}\``,
    wildcard: `wildcard mask \`${formatIPv4(wildcard)}\``,
  }
  const fields = [
    prefixField('prefix', 'Prefix', prefix),
    maskField('mask', 'Masca de subrețea', mask),
    wildcardField('wildcard', 'Wildcard mask', wildcard),
  ].filter(field => field.key !== given)
  const full = Math.floor(prefix / 8)
  const extra = prefix % 8
  return {
    prompt: `Se dă ${shown[given]}. Scrie celelalte două forme.`,
    fields,
    explanation: steps(
      `Masca în binar are ${bitsText(prefix)} de 1, apoi doar 0: \`${binaryOctets(mask)}\`.`,
      extra === 0
        ? `${prefix} = ${full} x 8, deci ${full === 1 ? 'un octet' : `${full} octeți`} de 255 și restul 0: \`${formatIPv4(mask)}\`.`
        : `${prefix} = ${full} x 8 + ${extra}: ${ORDINALS[full]} are ${extra === 1 ? 'primul bit' : `primii ${extra} biți`} pe 1, adică 256 - 2^${8 - extra} = ${256 - 2 ** (8 - extra)}. Masca este \`${formatIPv4(mask)}\`.`,
      `Wildcard = 255.255.255.255 - masca, octet cu octet: \`${formatIPv4(wildcard)}\`.`,
    ),
    data: { prefix },
  }
}

function generateFit(rng, level) {
  const maxBits = level === 1 ? randInt(rng, 3, 8) : level === 2 ? randInt(rng, 5, 11) : randInt(rng, 8, 16)
  // Jumătate din cazuri sunt la limită, unde uitarea celor 2 adrese rezervate schimbă prefixul.
  const hosts = chance(rng, 0.5) ? 2 ** maxBits - randInt(rng, 0, 3) : randInt(rng, 2 ** (maxBits - 1), 2 ** maxBits)
  const prefix = prefixForHosts(hosts)
  const bits = 32 - prefix
  return {
    prompt: `O rețea locală trebuie să aibă ${count(hosts, 'adrese')} de gazdă utilizabile (gateway-ul este inclus). Care este cea mai mică subrețea potrivită?`,
    fields: [
      prefixField('prefix', 'Prefix', prefix),
      maskField('mask', 'Masca de subrețea', prefixToMask(prefix)),
      intField('usable', 'Gazde utilizabile în ea', hostCount(prefix)),
    ],
    explanation: steps(
      `Se adaugă adresa de rețea și cea de broadcast: ${hosts} + 2 = ${hosts + 2}.`,
      `Cea mai mică putere a lui 2 suficientă: 2^${bits - 1} = ${2 ** (bits - 1)} < ${hosts + 2} ≤ 2^${bits} = ${2 ** bits}, deci ${bitsText(bits)} de gazdă.`,
      `Prefix: 32 - ${bits} = \`/${prefix}\`, masca \`${formatIPv4(prefixToMask(prefix))}\`.`,
      `Gazde utilizabile: 2^${bits} - 2 = ${hostCount(prefix)}.`,
    ),
    data: { kind: 'fit', hosts },
  }
}

function generateCounting(rng, level) {
  const kind = pick(rng, level === 1 ? ['split', 'fit'] : ['split', 'fit', 'need'])
  if (kind === 'fit') return generateFit(rng, level)
  const basePrefix = level === 1 ? 24 : level === 2 ? randInt(rng, 16, 24) : randInt(rng, 8, 22)
  const bits = randInt(rng, 1, Math.min(30 - basePrefix, level === 1 ? 5 : level === 2 ? 7 : 12))
  const prefix = basePrefix + bits
  const base = networkOf(randomForLevel(rng, level), basePrefix)
  if (kind === 'split') {
    return {
      prompt: `Rețeaua \`${formatCidr(base, basePrefix)}\` se împarte în subrețele egale cu prefixul \`/${prefix}\`.`,
      fields: [
        intField('subnets', 'Câte subrețele rezultă', 2 ** bits),
        intField('hosts', 'Gazde utilizabile în fiecare', hostCount(prefix)),
      ],
      explanation: steps(
        `Biți împrumutați pentru subrețele: ${prefix} - ${basePrefix} = ${bits}, deci 2^${bits} = ${count(2 ** bits, 'subrețele')}.`,
        `Biți rămași pentru gazde: 32 - ${prefix} = ${32 - prefix}, deci 2^${32 - prefix} - 2 = ${count(hostCount(prefix), 'gazde')}.`,
      ),
      data: { kind, base, basePrefix, prefix },
    }
  }
  const wanted = randInt(rng, 2 ** (bits - 1) + 1, 2 ** bits)
  const last = broadcastOf(base, basePrefix) - addressCount(prefix) + 1
  return {
    prompt: `Rețeaua \`${formatCidr(base, basePrefix)}\` trebuie împărțită în cel puțin ${count(wanted, 'subrețele')} egale, cu cât mai multe gazde în fiecare.`,
    fields: [
      prefixField('prefix', 'Prefixul subrețelelor', prefix),
      intField('hosts', 'Gazde utilizabile în fiecare', hostCount(prefix)),
      cidrField('last', 'Ultima subrețea', last, prefix),
    ],
    explanation: steps(
      `Cea mai mică putere a lui 2 suficientă pentru ${wanted} este 2^${bits} = ${2 ** bits}, deci se împrumută ${bitsText(bits)}.`,
      `Prefix nou: ${basePrefix} + ${bits} = \`/${prefix}\`.`,
      `Gazde: 2^${32 - prefix} - 2 = ${hostCount(prefix)}.`,
      `Ultima subrețea are toți biții împrumutați pe 1: \`${formatCidr(last, prefix)}\`.`,
    ),
    data: { kind, base, basePrefix, wanted },
  }
}

const LAN_NAMES = [
  'Secretariat', 'Profesori', 'Laborator', 'Biblioteca', 'Contabilitate', 'Servere',
  'Management', 'Vânzări', 'Suport', 'Oaspeți', 'Dezvoltare', 'Marketing',
]

function generateVlsm(rng, level) {
  const [lanCount, linkCount, minBits, maxBits] = [
    [3, 1, 4, 6],
    [randInt(rng, 4, 5), randInt(rng, 2, 3), 4, 8],
    [randInt(rng, 6, 7), randInt(rng, 3, 4), 5, 10],
  ][level - 1]
  // Valori distincte, ca ordinea descrescătoare să fie unică.
  const sizes = new Set()
  while (sizes.size < lanCount) {
    const bits = randInt(rng, minBits, maxBits)
    const smallest = 2 ** (bits - 1) - 1
    sizes.add(chance(rng, 0.3) ? smallest : randInt(rng, smallest, 2 ** bits - 2))
  }
  const hosts = [...sizes]
  const requests = [
    ...sample(rng, LAN_NAMES, lanCount).map((name, i) => ({ name, hosts: hosts[i] })),
    ...Array.from({ length: linkCount }, (_, i) => ({ name: `R${i + 1}-R${i + 2}`, hosts: 2 })),
  ]
  const total = requests.reduce((sum, r) => sum + addressCount(prefixForHosts(r.hosts)), 0)
  const basePrefix = Math.min(24, 32 - Math.ceil(Math.log2(total)))
  const base = networkOf(randomForLevel(rng, level), basePrefix)
  const plan = vlsm(base, basePrefix, requests)
  return {
    prompt: `Împarte \`${formatCidr(base, basePrefix)}\` prin VLSM, fără să irosești adrese. Alocă subrețelele în ordinea descrescătoare a numărului de gazde, începând cu prima adresă; legăturile dintre routere sunt \`/30\`, în ordinea din listă. Gateway-ul este inclus în numărul de gazde.`,
    code: table([['Rețea', 'Gazde'], ...requests.map(r => [r.name, r.hosts])]),
    fields: requests.map((request, i) => {
      const subnet = plan.find(s => s.name === request.name)
      return cidrField(`s${i}`, `${request.name} (${request.hosts})`, subnet.network, subnet.prefix)
    }),
    explanation: lines(
      'La fiecare rețea se adaugă 2 adrese (rețea și broadcast), se rotunjește la puterea lui 2 și se alocă de la cea mai mare la cea mai mică:',
      table(plan.map(s => [
        s.name, `${s.hosts} + 2 = ${s.hosts + 2} ≤ 2^${32 - s.prefix}`, formatCidr(s.network, s.prefix),
        `${formatIPv4(s.network)} - ${formatIPv4(s.broadcast)}`,
      ]), '    '),
      'Fiecare subrețea începe imediat după ultima adresă a celei dinainte. Pentru că mărimile scad, începuturile sunt mereu aliniate corect.',
    ),
    data: { base, basePrefix, requests },
  }
}

/** Octet de wildcard necontiguu: biții de 1 nu sunt toți grupați la dreapta. */
const oddWildcardOctet = rng =>
  until(() => randInt(rng, 2, 254), w => (w & (w + 1)) !== 0 && popcount(w) >= 3 && popcount(w) <= 6)

function generateAcl(rng, level) {
  const wildcard = level === 1
    ? 2 ** randInt(rng, 2, 7) - 1
    : level === 2 ? oddWildcardOctet(rng) : oddWildcardOctet(rng) * 256 + pick(rng, [255, 0, oddWildcardOctet(rng)])
  const random = randomPrivate(rng)
  // La nivelul 1 adresa din ACL este chiar începutul blocului; la celelalte are și biți ignorați pe 1.
  const base = level === 1 ? (random & ~wildcard) >>> 0 : random
  const spread = level === 3 ? 0xffff : 0xff
  const careBits = Array.from({ length: 16 }, (_, i) => i).filter(i => ((spread & ~wildcard) >>> i) & 1)
  const matching = () => ((base & ~wildcard) | (randInt(rng, 0, spread) & wildcard)) >>> 0
  const right = until(matching, ip => ip !== base)
  const distinct = new Set([right])
  while (distinct.size < 4) {
    const flips = sample(rng, careBits, chance(rng, 0.7) ? 1 : 2)
    distinct.add(flips.reduce((ip, bit) => (ip ^ (1 << bit)) >>> 0, matching()))
  }
  const list = shuffle(rng, [...distinct])
  const matchCount = 2 ** popcount(wildcard)
  const fields = [choiceField('match', 'Adresa potrivită', list.map(formatIPv4), formatIPv4(right))]
  if (level > 1) fields.push(intField('count', 'Câte adrese potrivește intrarea', matchCount))
  const octets = level === 3 ? [2, 3] : [3]
  const bits = ip => octets.map(i => formatBase(octetsOf(ip)[i], 2, 8)).join('.')
  return {
    prompt: 'Care dintre adresele de mai jos este potrivită de această intrare ACL?',
    code: `access-list 10 ${pick(rng, ['deny', 'permit'])} ${formatIPv4(base)} ${formatIPv4(wildcard)}`,
    fields,
    explanation: lines(
      `În wildcard, bitul 0 înseamnă „trebuie să coincidă”, iar bitul 1 înseamnă „se ignoră”. Se compară în binar ${level === 3 ? 'ultimii doi octeți' : 'ultimul octet'}; ceilalți coincid:`,
      table([
        ['wildcard', bits(wildcard), ''],
        ['adresa din ACL', bits(base), ''],
        ['contează', bits(wildcard).replace(/0/g, '^').replace(/[1.]/g, ' '), ''],
        ...list.map(ip => [
          formatIPv4(ip), bits(ip), matchesWildcard(ip, base, wildcard) ? 'se potrivește' : 'diferă la un bit care contează',
        ]),
      ], '    '),
      level > 1 && `Wildcard-ul are ${bitsText(popcount(wildcard))} de 1, deci intrarea potrivește 2^${popcount(wildcard)} = ${count(matchCount, 'adrese')}.`,
      level > 1 && 'Un wildcard nu trebuie să fie contiguu: adresele potrivite nu formează neapărat un interval.',
    ),
    data: { base, wildcard, options: list },
  }
}

/** Mulțimea { lo + i * stride, i < total } descrisă în cuvinte. */
function aclTarget(rng, kind) {
  if (kind === 'hosts') {
    const bits = randInt(rng, 2, 7)
    const lo = networkOf(randomPrivate(rng), 32 - bits)
    const total = 2 ** bits
    return {
      lo, total, stride: 1,
      what: `toate adresele de la \`${formatIPv4(lo)}\` la \`${formatIPv4(lo + total - 1)}\``,
      hint: `Intervalul are ${count(total, 'adrese')} = 2^${bits} și începe la un multiplu de ${total}, deci ultimii ${bits} biți se ignoră.`,
    }
  }
  if (kind === 'networks') {
    const bits = randInt(rng, 1, 6)
    const lo = networkOf(randomPrivate(rng), 24 - bits)
    const size = 2 ** bits
    return {
      lo, total: size * 256, stride: 1,
      what: `toate rețelele /24 de la \`${formatCidr(lo, 24)}\` la \`${formatCidr(lo + (size - 1) * 256, 24)}\` inclusiv`,
      hint: `Sunt ${count(size, 'rețele')} = 2^${bits}, deci în al 3-lea octet se ignoră ${bitsText(bits)} (valoarea ${size - 1}), iar al 4-lea se ignoră complet (255).`,
    }
  }
  if (kind === 'same-host') {
    const bits = randInt(rng, 2, 6)
    const host = randInt(rng, 1, 254)
    const network = networkOf(randomPrivate(rng), 24 - bits)
    const total = 2 ** bits
    return {
      lo: network + host, total, stride: 256,
      what: `doar gazda cu ultimul octet ${host} din fiecare rețea /24 de la \`${formatCidr(network, 24)}\` la \`${formatCidr(network + 256 * (total - 1), 24)}\``,
      hint: `Al 3-lea octet variază pe ${bits} biți (valoarea ${total - 1}), dar al 4-lea trebuie să fie exact ${host} (valoarea 0).`,
    }
  }
  const parity = kind === 'odd' ? 1 : 0
  const network = networkOf(randomPrivate(rng), 24)
  return {
    lo: network + parity, total: 128, stride: 2,
    what: `doar adresele cu ultimul octet ${parity ? 'impar' : 'par'} din \`${formatCidr(network, 24)}\``,
    hint: `Paritatea este dată de ultimul bit: el trebuie să fie ${parity}, iar ceilalți 7 biți se ignoră. 11111110 = 254.`,
  }
}

function generateAclRange(rng, level) {
  const kind = level === 1 ? 'hosts' : level === 2 ? 'networks' : pick(rng, ['odd', 'even', 'same-host'])
  const { lo, total, stride, what, hint } = aclTarget(rng, kind)
  const wildcard = (total - 1) * stride
  return {
    prompt: `Scrie adresa și wildcard mask pentru o singură intrare ACL care potrivește ${what}.`,
    fields: [
      // Orice adresă care coincide pe biții care contează descrie aceeași mulțime.
      {
        ...ipField('address', 'Adresa', lo),
        check: input => {
          const ip = parseIPv4(input)
          return ip !== null && matchesWildcard(ip, lo, wildcard)
        },
      },
      wildcardField('wildcard', 'Wildcard mask', wildcard),
    ],
    explanation: steps(hint, `Wildcard: \`${formatIPv4(wildcard)}\`.`, `Adresa: prima adresă potrivită, \`${formatIPv4(lo)}\`.`),
    data: { lo, stride, total },
  }
}

function summaryNetworks(rng, level) {
  if (level === 3) {
    const area = networkOf(randomPrivate(rng), 20)
    const total = randInt(rng, 3, 5)
    const networks = []
    while (networks.length < total) {
      const prefix = randInt(rng, 22, 27)
      const ip = networkOf(area + randInt(rng, 0, 4095), prefix)
      if (networks.every(n => !contains(n.ip, Math.min(n.prefix, prefix), ip))) networks.push({ ip, prefix })
      // Câteva blocuri mari pot ocupa toată zona; atunci se reia.
      else if (chance(rng, 0.05)) networks.length = 0
    }
    return networks
  }
  const bits = randInt(rng, 1, 3)
  const length = level === 1 ? 2 ** bits : randInt(rng, 3, 6)
  const random = randomPrivate(rng)
  const base = level === 1 ? networkOf(random, 24 - bits) : networkOf(random, 16) + randInt(rng, 0, 256 - length) * 256
  return Array.from({ length }, (_, i) => ({ ip: base + i * 256, prefix: 24 }))
}

function generateSummary(rng, level) {
  const networks = summaryNetworks(rng, level)
  const summary = summarize(networks)
  const low = Math.min(...networks.map(n => n.ip))
  const high = Math.max(...networks.map(n => broadcastOf(n.ip, n.prefix)))
  const fields = [cidrField('summary', 'Ruta sumarizată', summary.ip, summary.prefix)]
  if (level > 1) fields.push(maskField('mask', 'Masca ei', prefixToMask(summary.prefix)))
  const covered = networks.reduce((sum, n) => sum + addressCount(n.prefix), 0)
  return {
    prompt: 'Care este cea mai specifică rută unică ce acoperă toate rețelele de mai jos?',
    code: networks.map(n => formatCidr(n.ip, n.prefix)).join('\n'),
    fields,
    explanation: lines(
      'Se compară în binar cea mai mică și cea mai mare adresă acoperite:',
      table([[formatIPv4(low), binaryOctets(low)], [formatIPv4(high), binaryOctets(high)]], '    '),
      `Primii ${bitsText(summary.prefix)} sunt comuni, deci prefixul este \`/${summary.prefix}\`; biții rămași devin 0: \`${formatCidr(summary.ip, summary.prefix)}\`.`,
      addressCount(summary.prefix) > covered && 'Ruta acoperă și adrese din afara listei, dar un prefix mai lung ar lăsa pe dinafară cel puțin una dintre rețele.',
    ),
    data: { networks },
  }
}

function generateSameSubnet(rng, level) {
  const prefixA = level === 1 ? randInt(rng, 25, 29) : level === 2 ? randInt(rng, 18, 29) : randInt(rng, 19, 28)
  const prefixB = level === 3 ? until(() => prefixA + randInt(rng, -2, 2), p => p !== prefixA) : prefixA
  const isValid = ip => isHost(ip, prefixA) && isHost(ip, prefixB)
  const a = until(() => randomPrivate(rng), isValid)
  const wantSame = chance(rng, 0.5)
  // Adresa a doua se ia din apropiere, ca răspunsul să nu se vadă din prima.
  const reach = addressCount(Math.min(prefixA, prefixB))
  const b = until(
    () => networkOf(a, prefixA) + randInt(rng, -reach, 2 * reach),
    ip => ip !== a && isValid(ip) && (level === 3 || contains(a, prefixA, ip) === wantSame),
  )
  const aSeesB = contains(a, prefixA, b)
  const bSeesA = contains(b, prefixB, a)
  const data = { a, b, prefixA, prefixB }
  if (level < 3) {
    const networkB = networkOf(b, prefixB)
    return {
      prompt: `Stațiile A și B au masca \`${formatIPv4(prefixToMask(prefixA))}\`. Sunt în aceeași subrețea?`,
      code: `A: ${formatIPv4(a)}\nB: ${formatIPv4(b)}`,
      fields: [yesNoField('same', 'Aceeași subrețea', aSeesB), ipField('network', 'Adresa de rețea a lui B', networkB)],
      explanation: steps(
        blockSteps(a, prefixA),
        `Acesta este intervalul lui A. B (\`${formatIPv4(b)}\`) ${aSeesB ? 'este' : 'nu este'} în el; rețeaua lui B este \`${formatIPv4(networkB)}\`. ${aSeesB ? 'Stațiile comunică direct.' : 'Stațiile au nevoie de un router.'}`,
      ),
      data,
    }
  }
  const decision = (from, ip, prefix, to, local) =>
    `${from} își folosește masca: rețeaua sa este \`${formatCidr(networkOf(ip, prefix), prefix)}\` (\`${formatIPv4(networkOf(ip, prefix))}\` - \`${formatIPv4(broadcastOf(ip, prefix))}\`), iar ${to} este ${local ? `înăuntru, deci trimite ARP direct pentru ${to}` : 'în afară, deci trimite către gateway'}.`
  return {
    prompt: 'Două stații din același VLAN au măști diferite (una este configurată greșit). Fiecare decide singură dacă destinația este locală.',
    code: `A: ${formatCidr(a, prefixA)}\nB: ${formatCidr(b, prefixB)}`,
    fields: [yesNoField('ab', 'A îl consideră pe B local', aSeesB), yesNoField('ba', 'B îl consideră pe A local', bSeesA)],
    explanation: steps(
      decision('A', a, prefixA, 'B', aSeesB),
      decision('B', b, prefixB, 'A', bSeesA),
      aSeesB !== bSeesA && 'Răspunsurile diferă, deci comunicarea este asimetrică: un sens merge direct, celălalt prin gateway.',
    ),
    data,
  }
}

// ---------------------------------------------------------------- generatoare IPv6

function randomIpv6Groups(rng, level) {
  const groups = [0x2001, 0xdb8, ...Array.from({ length: 6 }, () =>
    (level === 1 ? randInt(rng, 0x1000, 0xffff) : randInt(rng, 1, pick(rng, [0xff, 0xfff, 0xffff]))))]
  if (level === 1) {
    const start = randInt(rng, 2, 5)
    groups.fill(0, start, Math.min(7, start + randInt(rng, 2, 4)))
  } else if (level === 2) {
    const start = randInt(rng, 4, 5)
    groups.fill(0, start, start + 2)
    if (chance(rng, 0.5)) groups[2] = 0
  } else {
    for (let i = 2; i < 8; i++) if (chance(rng, 0.6)) groups[i] = 0
  }
  return groups
}

function generateIpv6Format(rng, level) {
  const groups = until(() => randomIpv6Groups(rng, level), list => {
    const zeros = list.filter(g => g === 0).length
    return zeros >= 2 && zeros < 6
  })
  const value = fromGroups(groups)
  const full = expandIPv6(value)
  const short = compressIPv6(value)
  const compressing = chance(rng, 0.65)
  const answer = compressing ? short : full
  const zeroRuns = groups.map(g => (g === 0 ? '0' : ' ')).join('').split(/ +/).filter(Boolean).map(run => run.length)
  const longest = Math.max(...zeroRuns)
  return {
    prompt: compressing
      ? 'Scrie forma comprimată recomandată (RFC 5952) a adresei:'
      : 'Scrie forma completă (8 grupuri a câte 4 cifre hexazecimale) a adresei:',
    code: compressing ? full : short,
    fields: [{
      key: 'address', label: compressing ? 'Forma comprimată' : 'Forma completă',
      placeholder: compressing ? 'ex. 2001:db8::1' : '8 grupuri a câte 4 cifre',
      answer, check: input => clean(input).toLowerCase() === answer,
    }],
    explanation: compressing
      ? steps(
        `Se elimină zerourile de la începutul fiecărui grup: \`${groups.map(g => g.toString(16)).join(':')}\`.`,
        longest >= 2
          ? `\`::\` înlocuiește o singură dată cel mai lung șir de grupuri nule (${longest} grupuri${zeroRuns.filter(n => n === longest).length > 1 ? '; la egalitate, primul' : ''}): \`${short}\`.`
          : `Nu există două grupuri nule consecutive. Un singur grup nul se scrie \`0\`, nu \`::\`: \`${short}\`.`,
        zeroRuns.length > 1 && longest >= 2 && 'Celelalte grupuri nule rămân `0`: cu două `::` nu s-ar mai ști câte grupuri lipsesc din fiecare loc.',
      )
      : steps(
        longest >= 2
          ? `Sunt scrise ${8 - longest} grupuri, deci \`::\` ține locul a 8 - ${8 - longest} = ${longest} grupuri nule.`
          : 'Toate cele 8 grupuri sunt scrise.',
        `Fiecare grup se completează la stânga cu zerouri până la 4 cifre: \`${full}\`.`,
      ),
    data: { groups, compressing },
  }
}

function generateEui64(rng, level) {
  // Primul octet multiplu de 4: adresă unicast, administrată global.
  const octets = [randInt(rng, 0, 63) * 4, ...Array.from({ length: 5 }, () => randInt(rng, 0, 255))]
  const mac = octets.reduce((value, octet) => value * 256n + BigInt(octet), 0n)
  const prefix = level === 1 ? parseIPv6('fe80::') : randomSite(rng) | (BigInt(randInt(rng, 0, 0xff)) << 64n)
  const address = eui64(prefix, mac)
  const macText = formatMac(mac, pick(rng, ['colon', 'cisco']))
  const hex = formatMac(mac).split(':')
  const flipped = octets[0] ^ 2
  const fields = [ip6Field('address', 'Adresa IPv6', address)]
  if (level === 3) fields.push(ip6Field('snm', 'Adresa multicast solicited-node', solicitedNode(address), 'ex. ff02::1:ff00:1'))
  return {
    prompt: level === 1
      ? `O interfață are adresa MAC \`${macText}\`. Ce adresă link-local își generează prin EUI-64?`
      : `O interfață are adresa MAC \`${macText}\` și prefixul \`${formatCidr6(prefix, 64)}\`. Ce adresă obține prin EUI-64?`,
    fields,
    explanation: steps(
      `MAC-ul se taie în două și se inserează \`FFFE\`: \`${hex.slice(0, 3).join(':')}:ff:fe:${hex.slice(3).join(':')}\`.`,
      `Se inversează al 7-lea bit al primului octet (U/L): \`${hex[0]}\` = ${formatBase(octets[0], 2, 8)} devine ${formatBase(flipped, 2, 8)} = \`${flipped.toString(16).padStart(2, '0')}\`.`,
      `Identificatorul de interfață este \`${groupsOf(address).slice(4).map(hex4).join(':')}\`, deci adresa este \`${compressIPv6(address)}\`.`,
      level === 3 && `Solicited-node = \`ff02::1:ff\` + ultimii 24 de biți ai adresei: \`${compressIPv6(solicitedNode(address))}\`.`,
    ),
    data: { mac: formatMac(mac), prefix },
  }
}

function generateIpv6Network(rng) {
  const prefix = until(() => randInt(rng, 41, 63), p => p % 4 !== 0)
  const address = fromGroups([0x2001, 0xdb8, ...Array.from({ length: 6 }, () => hexGroup(rng))])
  const network = networkOf6(address, prefix)
  const index = Math.floor(prefix / 16)
  const bits = prefix % 16
  const before = groupsOf(address)[index]
  const after = groupsOf(network)[index]
  const nibbles = group => formatBase(group, 2, 16).match(/.{4}/g).join(' ')
  return {
    prompt: `O interfață are adresa \`${formatCidr6(address, prefix)}\`. Din ce rețea face parte și câte subrețele \`/64\` încap în ea?`,
    fields: [cidr6Field('network', 'Rețeaua', network, prefix), intField('count', 'Câte subrețele /64', 2 ** (64 - prefix))],
    explanation: steps(
      `${prefix} = ${index} x 16 + ${bits}: primele ${index} grupuri rămân la fel, iar din grupul ${index + 1} se păstrează ${bits === 1 ? 'doar primul bit' : `primii ${bits} biți`}.`,
      `\`${hex4(before)}\` = ${nibbles(before)} devine ${nibbles(after)} = \`${hex4(after)}\`.`,
      `Restul biților sunt 0: \`${formatCidr6(network, prefix)}\`.`,
      `Subrețele /64: 2^(64 - ${prefix}) = ${2 ** (64 - prefix)}.`,
    ),
    data: { address, prefix },
  }
}

function generateIpv6Subnet(rng, level) {
  if (level === 3) return generateIpv6Network(rng)
  const basePrefix = level === 1 ? 48 : pick(rng, [52, 56, 60])
  const bits = 64 - basePrefix
  const site = randomSite(rng)
  const base = level === 1 ? site : networkOf6(site | (BigInt(hexGroup(rng)) << 64n), basePrefix)
  const ordinal = randInt(rng, 1, Math.min(2 ** bits - 1, 300))
  const subnet = base | (BigInt(ordinal) << 64n)
  const label = `Subrețeaua numărul ${ordinal}`
  return {
    prompt: `Blocul \`${formatCidr6(base, basePrefix)}\` se împarte în subrețele \`/64\`, numerotate de la 0. Care este subrețeaua cu numărul ${ordinal} (zecimal)?`,
    fields: [cidr6Field('subnet', label, subnet, 64), intField('count', 'Câte subrețele /64 sunt în total', 2 ** bits)],
    explanation: steps(
      `Între \`/${basePrefix}\` și \`/64\` sunt ${bitsText(bits)} de subrețea, deci 2^${bits} = ${count(2 ** bits, 'subrețele')}.`,
      `Numărul se scrie în hexazecimal: ${ordinal} = \`0x${ordinal.toString(16)}\`.`,
      `El ocupă ultimii ${bitsText(bits)} din al 4-lea grup: \`${hex4(groupsOf(base)[3])}\` + \`${ordinal.toString(16)}\` = \`${hex4(groupsOf(subnet)[3])}\`.`,
      `Subrețeaua este \`${formatCidr6(subnet, 64)}\`.`,
    ),
    data: { base, basePrefix, ordinal },
  }
}

// ---------------------------------------------------------------- baze de numerație

const BASE_NAMES = { 2: 'binar', 10: 'zecimal', 16: 'hexazecimal' }

function generateBase(rng, level) {
  const digits = level === 3 ? 12 : 8
  const value = level === 3 ? randInt(rng, 256, 4095) : randInt(rng, 17, 255)
  const bases = level === 1 ? [2, 10] : [2, 10, 16]
  const from = pick(rng, bases)
  const width = { 2: digits, 10: 0, 16: digits / 4 }
  const binary = formatBase(value, 2, digits)
  const weights = [...binary].map((bit, i) => Number(bit) * 2 ** (digits - 1 - i)).filter(Boolean)
  const nibbles = binary.match(/.{4}/g).map(n => `${n} = ${parseInt(n, 2).toString(16).toUpperCase()}`)
  return {
    prompt: `Convertește din ${BASE_NAMES[from]}: \`${formatBase(value, from, width[from])}\``,
    fields: bases.filter(base => base !== from)
      .map(base => baseField(`b${base}`, `În ${BASE_NAMES[base]}`, value, base, width[base])),
    explanation: steps(
      `Puteri ale lui 2: ${value} = ${weights.join(' + ')}, adică \`${binary}\`.`,
      level > 1 && `Fiecare cifră hexazecimală înseamnă 4 biți: ${nibbles.join(', ')}, deci \`${formatBase(value, 16, digits / 4)}\`.`,
    ),
    data: { value, from },
  }
}

// ---------------------------------------------------------------- rutare

const DROP = 'Pachetul este aruncat'

function generateLongestPrefix(rng, level) {
  const destination = until(() => randomPrivate(rng), ip => ip >>> 24 !== 10)
  const matchCount = level === 1 ? 1 : level === 2 ? 2 : pick(rng, [0, 2, 3])
  const hasDefault = level === 1 || chance(rng, level === 2 ? 0.7 : 0.5)
  const routes = new Map()
  const add = (network, prefix) => routes.set(formatCidr(network, prefix), { network, prefix })
  for (const prefix of sample(rng, [16, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27], matchCount)) add(networkOf(destination, prefix), prefix)
  const target = matchCount + (level === 1 ? 2 : 3)
  while (routes.size < target) {
    // Capcană: rețea vecină, identică până la ultimii biți ai prefixului.
    const prefix = randInt(rng, 20, 28)
    const flip = 1 << (32 - prefix + randInt(rng, 0, 2))
    add(networkOf((destination ^ flip) >>> 0, prefix), prefix)
  }
  if (hasDefault) add(0, 0)
  const list = [...routes.values()]
    .sort((x, y) => x.network - y.network || x.prefix - y.prefix)
    .map((route, i) => {
      const [code, distance, metric] = route.prefix === 0 ? ['S*', 1, 0] : pick(rng, [
        ['O', 110, randInt(rng, 2, 130)], ['D', 90, randInt(rng, 10, 900) * 256], ['R', 120, randInt(rng, 1, 12)], ['S', 1, 0],
      ])
      return { ...route, code, distance, metric, nextHop: `10.0.${i + 1}.2` }
    })
  const isMatch = route => contains(route.network, route.prefix, destination)
  const best = list.filter(isMatch).sort((x, y) => y.prefix - x.prefix)[0]
  return {
    prompt: `Un router primește un pachet pentru \`${formatIPv4(destination)}\`. Către ce next-hop îl trimite?`,
    code: table(list.map(r => [r.code, formatCidr(r.network, r.prefix), `[${r.distance}/${r.metric}]`, `via ${r.nextHop}`])),
    fields: [choiceField('hop', 'Next-hop', [...list.map(r => r.nextHop), DROP], best?.nextHop ?? DROP)],
    explanation: lines(
      'Dintre rutele care conțin destinația câștigă cea cu prefixul cel mai lung. Distanța administrativă și metrica nu contează aici: ele aleg doar între surse care oferă același prefix, înainte ca ruta să intre în tabelă.',
      table(list.map(r => [
        formatCidr(r.network, r.prefix), `${formatIPv4(r.network)} - ${formatIPv4(broadcastOf(r.network, r.prefix))}`,
        isMatch(r) ? 'conține destinația' : 'nu',
      ]), '    '),
      best
        ? `Prefixul cel mai lung care se potrivește este \`/${best.prefix}\`, deci next-hop \`${best.nextHop}\`.`
        : 'Nicio rută nu conține destinația și nu există rută implicită, deci pachetul este aruncat (ICMP Destination Unreachable către sursă).',
    ),
    data: { destination, routes: list },
  }
}

const EIGRP_LINKS = [
  { type: 'Serial', bandwidth: 1544, delay: 20000 },
  { type: 'Ethernet', bandwidth: 10000, delay: 1000 },
  { type: 'FastEthernet', bandwidth: 100000, delay: 100 },
  { type: 'GigabitEthernet', bandwidth: 1000000, delay: 10 },
]
const NO_FS = 'Niciunul'

function generateEigrpMetric(rng) {
  const links = Array.from({ length: randInt(rng, 2, 4) }, () => {
    const link = pick(rng, EIGRP_LINKS)
    return link.type === 'Serial' ? { ...link, bandwidth: pick(rng, [128, 256, 512, 768, 1024, 1544]) } : link
  })
  const slowest = Math.min(...links.map(l => l.bandwidth))
  const delay = links.reduce((sum, l) => sum + l.delay, 0)
  const inverse = Math.floor(1e7 / slowest)
  const metric = 256 * (inverse + delay / 10)
  return {
    prompt: 'Calculează metrica EIGRP (K implicit, metrica clasică) pentru drumul care iese prin interfețele de mai jos.',
    code: table([['Interfață', 'BW (kbps)', 'DLY (µs)'], ...links.map(l => [l.type, l.bandwidth, l.delay])]),
    fields: [
      intField('bw', 'Lățimea de bandă folosită (kbps)', slowest),
      intField('delay', 'Întârzierea totală (µs)', delay),
      intField('metric', 'Metrica', metric),
    ],
    explanation: steps(
      'Cu K1 = K3 = 1 și restul 0: metrica = 256 x (10^7 / BW minim + suma întârzierilor / 10).',
      `BW minim pe drum: ${slowest} kbps, deci 10^7 / ${slowest} = ${inverse} (partea întreagă).`,
      `Suma întârzierilor: ${links.map(l => l.delay).join(' + ')} = ${delay} µs, adică ${delay / 10} zeci de microsecunde.`,
      `Metrica: 256 x (${inverse} + ${delay / 10}) = ${metric}.`,
    ),
    data: { links },
  }
}

function generateEigrp(rng, level) {
  if (level === 2) return generateEigrpMetric(rng)
  const wantFs = chance(rng, 0.7)
  const paths = until(
    () => Array.from({ length: level === 1 ? 3 : 4 }, (_, i) => {
      const reported = randInt(rng, 10, 120) * 256
      const cost = randInt(rng, 5, 100) * 256
      return { name: `R${i + 2}`, reported, cost, distance: reported + cost }
    }),
    list => {
      const [best, ...rest] = [...list].sort((x, y) => x.distance - y.distance)
      const feasible = rest.filter(p => p.reported < best.distance)
      // Fără cazuri ambigue: un singur succesor, cel mult un FS, nicio egalitate la limită.
      return feasible.length === (wantFs ? 1 : 0)
        && rest.every(p => p.reported !== best.distance && p.distance % best.distance !== 0)
    },
  )
  const successor = paths.reduce((best, p) => (p.distance < best.distance ? p : best))
  const fd = successor.distance
  const others = paths.filter(p => p !== successor)
  const fs = others.find(p => p.reported < fd)
  const names = paths.map(p => p.name)
  const fields = [
    choiceField('successor', 'Succesorul', names, successor.name),
    intField('fd', 'Distanța fezabilă (FD)', fd),
    choiceField('fs', 'Succesorul fezabil (FS)', [...names, NO_FS], fs?.name ?? NO_FS),
  ]
  const variance = fs ? Math.floor(fs.distance / fd) + 1 : 0
  // Câmpul apare mereu, altfel prezența lui ar trăda că există un FS.
  if (level === 3) fields.push(intField('variance', 'Variance minim ca și FS să fie folosit (0 dacă nu există FS)', variance))
  return {
    prompt: level === 1
      ? 'R1 are aceste drumuri EIGRP către aceeași rețea (distanța totală / distanța raportată de vecin). Alege succesorul și succesorul fezabil.'
      : 'R1 primește de la vecini distanțele raportate (RD) de mai jos, către aceeași rețea. Determină rutele EIGRP.',
    code: level === 1
      ? paths.map(p => `via ${p.name} (${p.distance}/${p.reported})`).join('\n')
      : table([['Vecin', 'RD', 'Cost R1-vecin'], ...paths.map(p => [p.name, p.reported, p.cost])]),
    fields,
    explanation: lines(
      level === 3 && `Distanța prin fiecare vecin = RD + costul legăturii: ${paths.map(p => `${p.name}: ${p.distance}`).join(', ')}.`,
      `Succesorul are distanța cea mai mică: ${successor.name}, deci FD = ${fd}.`,
      `Condiția de fezabilitate: RD-ul vecinului trebuie să fie strict mai mic decât FD (${fd}).`,
      table(others.map(p => [p.name, `RD ${p.reported} ${p.reported < fd ? '<' : '>'} ${fd}`, p === fs ? 'FS' : 'nu îndeplinește condiția']), '    '),
      !fs && 'Niciun vecin nu îndeplinește condiția: dacă succesorul cade, ruta trece în starea Active și se trimit pachete Query.',
      level === 3 && fs && `Variance: ${fs.distance} / ${fd} = ${(fs.distance / fd).toFixed(2)}; distanța prin FS trebuie să fie mai mică decât variance x FD, deci minimum ${variance}.`,
    ),
    data: { paths },
  }
}

const OSPF_LINKS = [
  ['Serial', 128], ['Serial', 512], ['Serial', 1544], ['Ethernet', 10000],
  ['FastEthernet', 100000], ['GigabitEthernet', 1000000], ['TenGigabitEthernet', 10000000],
]
const ospfCost = (link, reference) => link.cost ?? Math.max(1, Math.floor((reference * 1000) / link.bandwidth))

function generateOspf(rng, level) {
  const reference = level === 3 ? pick(rng, [1000, 10000]) : 100
  const available = level === 3 ? OSPF_LINKS.slice(2) : OSPF_LINKS.slice(0, 6)
  const randomPath = () => Array.from({ length: randInt(rng, 2, level === 1 ? 3 : 4) }, () => {
    const [type, bandwidth] = pick(rng, available)
    return level === 3 && chance(rng, 0.2) ? { type, bandwidth, cost: randInt(rng, 5, 200) } : { type, bandwidth }
  })
  const costOf = path => path.reduce((sum, link) => sum + ospfCost(link, reference), 0)
  const paths = level === 1
    ? [randomPath()]
    : until(() => [randomPath(), randomPath()], ([a, b]) => costOf(a) !== costOf(b))
  const costs = paths.map(costOf)
  const names = ['A', 'B']
  const best = costs[0] < costs[1] ? 'A' : 'B'
  const describe = link => `  ${link.type} ${link.bandwidth} kbps${link.cost ? ` (ip ospf cost ${link.cost})` : ''}`
  const fields = costs.map((cost, i) => intField(`cost${names[i]}`, level === 1 ? 'Costul total' : `Costul drumului ${names[i]}`, cost))
  if (level > 1) fields.push(choiceField('best', 'Drumul ales de OSPF', names, best))
  return {
    prompt: level === 1
      ? 'Calculează costul OSPF al drumului care iese, pe rând, prin interfețele de mai jos (referința implicită, 100 Mbps).'
      : `Între două routere există două drumuri. Interfețele de ieșire sunt date în ordine, iar referința este ${level === 3 ? `\`auto-cost reference-bandwidth ${reference}\` pe toate routerele` : 'cea implicită, 100 Mbps'}.`,
    code: paths.map((path, i) => lines(level > 1 && `Drumul ${names[i]}:`, path.map(describe))).join('\n'),
    fields,
    explanation: lines(
      `Costul unei interfețe = ${reference * 1000} kbps / lățimea de bandă, partea întreagă, dar cel puțin 1. Se adună costurile interfețelor de ieșire${level === 3 ? '; `ip ospf cost` are prioritate față de calcul' : ''}.`,
      paths.map((path, i) => `${level === 1 ? 'Total' : `Drumul ${names[i]}`}: ${path.map(link => ospfCost(link, reference)).join(' + ')} = ${costs[i]}.`),
      level > 1 && `OSPF alege costul mai mic: drumul ${best}.`,
      level < 3 && paths.flat().some(l => l.bandwidth > 100000) && 'Cu referința implicită, FastEthernet și GigabitEthernet au amândouă costul 1; de aceea se mărește referința.',
    ),
    data: { paths, reference },
  }
}

// ---------------------------------------------------------------- STP

const STP_COSTS = [['10 Mbps', 100], ['100 Mbps', 19], ['1 Gbps', 4], ['10 Gbps', 2]]
const compareBridge = (x, y) => x.priority - y.priority || (x.mac < y.mac ? -1 : 1)

/** Switch-uri cu priorități distincte sau, dacă tie, cu egalitate la prioritatea cea mai mică. */
function randomSwitches(rng, total, tie) {
  const priorities = sample(rng, Array.from({ length: 16 }, (_, i) => i * 4096), total)
  if (tie) {
    const lowest = Math.min(...priorities)
    const other = pick(rng, priorities.map((_, i) => i).filter(i => priorities[i] !== lowest))
    priorities[other] = lowest
  }
  return priorities.map((priority, i) => ({
    name: `S${i + 1}`,
    priority,
    mac: BigInt(randInt(rng, 0, 63) * 1024 + randInt(rng, 0, 255)) * 2n ** 32n + BigInt(randInt(rng, 0, 0xffffffff)),
  }))
}

function generateStp(rng, level) {
  const total = level === 2 ? randInt(rng, 4, 5) : 3
  const switches = randomSwitches(rng, total, level === 2 || (level === 3 && chance(rng, 0.4)))
  const root = [...switches].sort(compareBridge)[0]
  const names = switches.map(s => s.name)
  const rows = table([['Switch', 'Prioritate', 'MAC'], ...switches.map(s => [s.name, s.priority, formatMac(s.mac, 'cisco')])])
  const tied = switches.filter(s => s.priority === root.priority)
  const rootStep = tied.length > 1
    ? `Prioritatea cea mai mică este ${root.priority}, la egalitate între ${tied.map(s => s.name).join(' și ')}. Decide MAC-ul cel mai mic: \`${formatMac(root.mac, 'cisco')}\`, deci ${root.name} este root bridge.`
    : `Câștigă prioritatea cea mai mică: ${root.name} (${root.priority}). MAC-ul contează doar la egalitate.`
  const rootField = choiceField('root', 'Root bridge', names, root.name)
  if (level < 3) {
    const vlan = pick(rng, [1, 10, 20, 30, 50, 99, 100])
    const shown = switches.find(s => s !== root)
    return {
      prompt: `Switch-urile rulează PVST+. Care devine root bridge în VLAN ${vlan}?${level === 2 ? ` Ce prioritate afișează \`show spanning-tree\` pentru ${shown.name}, cu tot cu extended system ID?` : ''}`,
      code: rows,
      fields: level === 2 ? [rootField, intField('bid', `Prioritatea afișată pentru ${shown.name}`, shown.priority + vlan)] : [rootField],
      explanation: steps(
        'Root bridge este switch-ul cu Bridge ID-ul cel mai mic: întâi prioritatea, apoi adresa MAC.',
        rootStep,
        level === 2 && `Prioritatea afișată = prioritatea configurată + numărul VLAN-ului: ${shown.priority} + ${vlan} = ${shown.priority + vlan}. Se adaugă la toate, deci nu schimbă câștigătorul.`,
      ),
      data: { switches, vlan, shown: shown.name },
    }
  }
  const links = [[0, 1], [0, 2], [1, 2]].map(([x, y]) => {
    const [speed, cost] = pick(rng, STP_COSTS)
    return { x: names[x], y: names[y], speed, cost }
  })
  const linkCost = (p, q) => links.find(l => (l.x === p && l.y === q) || (l.x === q && l.y === p)).cost
  const [p, q] = switches.filter(s => s !== root)
  const reach = [[p, q], [q, p]].map(([self, peer]) => {
    const direct = linkCost(self.name, root.name)
    const around = linkCost(peer.name, root.name) + linkCost(self.name, peer.name)
    return { ...self, peer: peer.name, direct, around, best: Math.min(direct, around) }
  })
  // Portul redundant se blochează pe switch-ul cu costul mai mare, la egalitate cu BID-ul mai mare.
  const blocked = [...reach].sort((x, y) => y.best - x.best || compareBridge(y, x))[0]
  const blockedPeer = blocked.around < blocked.direct ? root.name : blocked.peer
  return {
    prompt: 'Trei switch-uri sunt legate în triunghi și rulează STP. Determină root bridge-ul, costurile până la el și switch-ul pe care este portul blocat.',
    code: `${rows}\n\n${links.map(l => `${l.x} - ${l.y}: ${l.speed}`).join('\n')}`,
    fields: [
      rootField,
      ...names.map(name => intField(`cost${name}`, `Costul de la ${name} la root`, reach.find(s => s.name === name)?.best ?? 0)),
      choiceField('blocked', 'Switch-ul cu portul blocat', names, blocked.name),
    ],
    explanation: steps(
      rootStep,
      'Costuri STP clasice: 10 Mbps = 100, 100 Mbps = 19, 1 Gbps = 4, 10 Gbps = 2. Pentru root bridge costul este 0.',
      reach.map(s => `${s.name}: direct ${s.direct}, prin ${s.peer} ${s.around}; costul este ${s.best}${s.direct === s.around ? ' (la egalitate se preferă vecinul cu BID mai mic, adică root)' : ''}.`),
      `Portul blocat este pe ${blocked.name}, spre ${blockedPeer}: ${reach[0].best === reach[1].best ? 'costurile sunt egale, deci pierde Bridge ID-ul mai mare' : 'acest switch are costul mai mare până la root'}. Portul nu este nici root port, nici designated.`,
    ),
    data: { switches, links },
  }
}

// ---------------------------------------------------------------- lista

export const generators = [
  {
    id: 'ipv4-subnet', title: 'Rețea, broadcast, gazde', topic: 'm1-ipv4', generate: generateSubnet,
    description: 'Din adresă și prefix: rețeaua, broadcastul, prima și ultima gazdă.',
    levels: ['/24 - /30', '/17 - /30', '/9 - /29, cu mască'],
  },
  {
    id: 'mask-convert', title: 'Mască, prefix, wildcard', topic: 'm1-ipv4', generate: generateMask,
    description: 'Conversii între cele trei forme.',
    levels: ['/24 - /30', '/16 - /30', '/1 - /31'],
  },
  {
    id: 'subnet-count', title: 'Câte subrețele, câte gazde', topic: 'm1-ipv4', generate: generateCounting,
    description: 'Prefixul potrivit pentru N gazde sau N subrețele.',
    levels: ['în /24', '/16 - /24', '/8 - /22'],
  },
  {
    id: 'vlsm', title: 'Plan VLSM', topic: 'm1-ipv4', generate: generateVlsm,
    description: 'Adresare completă ca la proba practică: rețele locale și legături între routere.',
    levels: ['3 rețele + 1 legătură', '4-5 rețele + 2-3 legături', '6-7 rețele + 3-4 legături'],
  },
  {
    id: 'same-subnet', title: 'Aceeași subrețea?', topic: 'm1-ipv4', generate: generateSameSubnet,
    description: 'Două stații comunică direct sau prin gateway?',
    levels: ['/25 - /29', '/18 - /29', 'măști diferite'],
  },
  {
    id: 'summary', title: 'Sumarizare de rute', topic: 'm2-rutare', generate: generateSummary,
    description: 'Cea mai specifică rută care acoperă toate rețelele.',
    levels: ['bloc exact', 'bloc nealiniat', 'prefixe diferite'],
  },
  {
    id: 'longest-prefix', title: 'Longest prefix match', topic: 'm2-rutare', generate: generateLongestPrefix,
    description: 'Ce rută din tabelă folosește routerul?',
    levels: ['o rută + implicită', 'rute suprapuse', 'uneori fără rută'],
  },
  {
    id: 'acl-wildcard', title: 'Potrivire ACL', topic: 'm3-acl', generate: generateAcl,
    description: 'Ce adresă se potrivește, inclusiv cu wildcard necontiguu (0.0.0.250).',
    levels: ['wildcard contiguu', 'necontiguu', 'necontiguu, 2 octeți'],
  },
  {
    id: 'acl-range', title: 'Scrie wildcard-ul', topic: 'm3-acl', generate: generateAclRange,
    description: 'O singură intrare ACL pentru un interval sau un tipar de adrese.',
    levels: ['interval de gazde', 'mai multe rețele', 'pare, impare, aceeași gazdă'],
  },
  {
    id: 'ipv6-format', title: 'IPv6: comprimare și extindere', topic: 'm1-ipv6', generate: generateIpv6Format,
    description: 'Regulile RFC 5952, în ambele sensuri.',
    levels: ['un șir de zerouri', 'zerouri la început de grup', 'mai multe șiruri'],
  },
  {
    id: 'eui64', title: 'EUI-64', topic: 'm1-ipv6', generate: generateEui64,
    description: 'Adresa IPv6 generată din adresa MAC.',
    levels: ['link-local', 'prefix global', '+ solicited-node'],
  },
  {
    id: 'ipv6-subnet', title: 'Subnetare IPv6', topic: 'm1-ipv6', generate: generateIpv6Subnet,
    description: 'Subrețele /64 dintr-un bloc și rețeaua unei adrese.',
    levels: ['din /48', 'din /52, /56, /60', 'prefix oarecare'],
  },
  {
    id: 'base-convert', title: 'Binar, zecimal, hexazecimal', topic: 'm1-numeratie', generate: generateBase,
    description: 'Conversii între baze.',
    levels: ['8 biți, binar', '8 biți, și hexa', '12 biți'],
  },
  {
    id: 'ospf-cost', title: 'Cost OSPF', topic: 'm2-ospf', generate: generateOspf,
    description: 'Costul unui drum și alegerea dintre două drumuri.',
    levels: ['un drum', 'două drumuri', 'altă referință'],
  },
  {
    id: 'eigrp', title: 'EIGRP: succesor și metrică', topic: 'm3-eigrp', generate: generateEigrp,
    description: 'Succesor, FD, succesor fezabil, metrica clasică, variance.',
    levels: ['tabela de topologie', 'calculul metricii', 'RD + cost, variance'],
  },
  {
    id: 'stp-root', title: 'STP: root bridge', topic: 'm2-stp', generate: generateStp,
    description: 'Alegerea root bridge-ului, costuri și portul blocat.',
    levels: ['priorități diferite', 'egalitate, VLAN', 'triunghi de switch-uri'],
  },
]
