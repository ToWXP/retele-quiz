import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRng, generators, shuffle } from '../src/lib/generators.js'
import { checkDrillItem, drills, matchCommand, MIN_ABBREVIATION } from '../src/lib/drills.js'

const SEEDS = 500
const topics = new Set(JSON.parse(readFileSync(new URL('../src/data/topics.json', import.meta.url), 'utf8')).map(t => t.id))

// ---- calcule independente de src/lib/ipcalc.js (pe șiruri de biți și BigInt)
const toNum = text => text.split('.').reduce((n, octet) => n * 256 + Number(octet), 0)
const toText = n => [24, 16, 8, 0].map(shift => Math.floor(n / 2 ** shift) % 256).join('.')
const bits32 = n => n.toString(2).padStart(32, '0')
const size = prefix => 2 ** (32 - prefix)
const start = (ip, prefix) => ip - (ip % size(prefix))
const inside = (ip, net, prefix) => ip >= net && ip < net + size(prefix)
const maskText = prefix => toText(parseInt('1'.repeat(prefix).padEnd(32, '0'), 2))
const wildText = prefix => toText(size(prefix) - 1)
const cidr = text => {
  const [ip, prefix] = text.split('/')
  return { ip: toNum(ip), prefix: Number(prefix) }
}
const wildcardMatch = (ip, base, wildcard) => {
  const [a, b, w] = [ip, base, wildcard].map(bits32)
  return [...w].every((bit, i) => bit === '1' || a[i] === b[i])
}
// Parserul URL comprimă IPv6 după RFC 5952: oracol independent pentru forma scurtă.
const canonical6 = groups => new URL(`http://[${groups.map(g => Number(g).toString(16)).join(':')}]/`).hostname.slice(1, -1)
const groups6 = value => value.toString(16).padStart(32, '0').match(/.{4}/g).map(hex => parseInt(hex, 16))
const bin128 = value => value.toString(2).padStart(128, '0')
const zeroAfter = (value, prefix) => canonical6(groups6(BigInt(`0b${bin128(value).slice(0, prefix).padEnd(128, '0')}`)))

const verify = {
  'ipv4-subnet'({ ip, prefix }, a) {
    const net = start(ip, prefix)
    assert.equal(a.network, toText(net))
    assert.equal(a.broadcast, toText(net + size(prefix) - 1))
    assert.equal(a.first, toText(net + 1))
    assert.equal(a.last, toText(net + size(prefix) - 2))
    if (a.hosts) assert.equal(Number(a.hosts), size(prefix) - 2)
  },
  'mask-convert'({ prefix }, a) {
    assert.equal(Object.keys(a).length, 2)
    if (a.prefix) assert.equal(a.prefix, `/${prefix}`)
    if (a.mask) assert.equal(a.mask, maskText(prefix))
    if (a.wildcard) assert.equal(a.wildcard, wildText(prefix))
  },
  'subnet-count'(d, a) {
    if (d.kind === 'fit') {
      let prefix = 32
      while (size(prefix) - 2 < d.hosts) prefix--
      assert.deepEqual(a, { prefix: `/${prefix}`, mask: maskText(prefix), usable: String(size(prefix) - 2) })
    } else if (d.kind === 'split') {
      let subnets = 0
      for (let net = d.base; net < d.base + size(d.basePrefix); net += size(d.prefix)) subnets++
      assert.deepEqual(a, { subnets: String(subnets), hosts: String(size(d.prefix) - 2) })
    } else {
      let prefix = d.basePrefix
      while (size(d.basePrefix) / size(prefix) < d.wanted) prefix++
      const last = d.base + size(d.basePrefix) - size(prefix)
      assert.deepEqual(a, { prefix: `/${prefix}`, hosts: String(size(prefix) - 2), last: `${toText(last)}/${prefix}` })
    }
  },
  vlsm({ base, basePrefix, requests }, a) {
    const plan = requests.map((r, i) => ({ ...r, i, ...cidr(a[`s${i}`]) }))
    let next = base
    for (const s of [...plan].sort((x, y) => y.hosts - x.hosts || x.i - y.i)) {
      assert.equal(s.ip, next, 'fără goluri, în ordine descrescătoare')
      assert.equal(s.ip % size(s.prefix), 0, 'aliniere')
      assert.ok(size(s.prefix) - 2 >= s.hosts && size(s.prefix + 1) - 2 < s.hosts, 'cel mai mic bloc')
      next += size(s.prefix)
    }
    assert.ok(next <= base + size(basePrefix))
    const lans = requests.filter(r => r.hosts > 2).map(r => r.hosts)
    assert.equal(new Set(lans).size, lans.length)
  },
  'same-subnet'({ a, b, prefixA, prefixB }, answers) {
    const ab = start(a, prefixA) === start(b, prefixA) ? 'Da' : 'Nu'
    const ba = start(a, prefixB) === start(b, prefixB) ? 'Da' : 'Nu'
    if (answers.same) assert.deepEqual(answers, { same: ab, network: toText(start(b, prefixB)) })
    else assert.deepEqual(answers, { ab, ba })
    for (const [ip, prefix] of [[a, prefixA], [b, prefixB]]) {
      assert.ok(ip > start(ip, prefix) && ip < start(ip, prefix) + size(prefix) - 1)
    }
  },
  summary({ networks }, a) {
    const covers = prefix => networks.every(n => n.prefix >= prefix && start(n.ip, prefix) === start(networks[0].ip, prefix))
    let prefix = 32
    while (!covers(prefix)) prefix--
    assert.equal(a.summary, `${toText(start(networks[0].ip, prefix))}/${prefix}`)
    if (a.mask) assert.equal(a.mask, maskText(prefix))
    for (const x of networks) {
      assert.equal(x.ip, start(x.ip, x.prefix))
      for (const y of networks) assert.ok(x === y || !inside(x.ip, y.ip, y.prefix))
    }
  },
  'longest-prefix'({ destination, routes }, a) {
    let best = null
    for (const r of routes) {
      if (inside(destination, r.network, r.prefix) && (!best || r.prefix > best.prefix)) best = r
    }
    assert.equal(a.hop, best ? best.nextHop : 'Pachetul este aruncat')
  },
  'acl-wildcard'({ base, wildcard, options }, a) {
    assert.deepEqual(options.filter(ip => wildcardMatch(ip, base, wildcard)).map(toText), [a.match])
    if (a.count) {
      let matched = 0
      const block = base - (base % 65536)
      for (let i = 0; i < 65536; i++) if (((block + i) ^ base) >= 0 && (((block + i) ^ base) & ~wildcard) === 0) matched++
      assert.equal(Number(a.count), matched)
    }
  },
  'acl-range'({ lo, stride, total }, a) {
    const [base, wildcard] = [toNum(a.address), toNum(a.wildcard)]
    const wanted = new Set(Array.from({ length: total }, (_, i) => lo + i * stride))
    const from = lo - (lo % 65536)
    let matched = 0
    for (let ip = from; ip < from + 65536; ip++) {
      if (((ip ^ base) & ~wildcard) !== 0) continue
      matched++
      assert.ok(wanted.has(ip))
    }
    assert.equal(matched, total)
  },
  'ipv6-format'({ groups, compressing }, a) {
    assert.equal(a.address, compressing ? canonical6(groups) : groups.map(g => g.toString(16).padStart(4, '0')).join(':'))
  },
  eui64({ mac, prefix }, a) {
    const o = mac.split(':').map(hex => parseInt(hex, 16))
    const first = o[0] & 2 ? o[0] - 2 : o[0] + 2
    const id = [first * 256 + o[1], o[2] * 256 + 0xff, 0xfe00 + o[3], o[4] * 256 + o[5]]
    assert.equal(a.address, canonical6([...groups6(prefix).slice(0, 4), ...id]))
    if (a.snm) assert.equal(a.snm, canonical6([0xff02, 0, 0, 0, 0, 1, 0xff00 + o[3], id[3]]))
  },
  'ipv6-subnet'(d, a) {
    if (d.address !== undefined) {
      assert.equal(a.network, `${zeroAfter(d.address, d.prefix)}/${d.prefix}`)
      assert.equal(BigInt(a.count), 1n << BigInt(64 - d.prefix))
      return
    }
    const groups = groups6(d.base)
    assert.equal(zeroAfter(d.base, d.basePrefix), canonical6(groups), 'baza este aliniată')
    groups[3] += d.ordinal
    assert.equal(a.subnet, `${canonical6(groups)}/64`)
    assert.equal(Number(a.count), 2 ** (64 - d.basePrefix))
    assert.ok(d.ordinal < Number(a.count))
  },
  'base-convert'({ value, from }, a) {
    for (const base of [2, 10, 16]) {
      if (a[`b${base}`] === undefined) continue
      assert.notEqual(base, from)
      const digits = [...a[`b${base}`]].map(c => '0123456789ABCDEF'.indexOf(c))
      assert.equal(digits.reduce((n, digit) => n * base + digit, 0), value)
    }
  },
  'ospf-cost'({ paths, reference }, a) {
    const costs = paths.map(path => {
      let cost = 0
      for (const link of path) cost += link.cost || Math.max(1, Math.trunc(reference * 1e6 / (link.bandwidth * 1e3)))
      return cost
    })
    assert.equal(Number(a.costA), costs[0])
    if (costs.length > 1) {
      assert.equal(Number(a.costB), costs[1])
      assert.notEqual(costs[0], costs[1])
      assert.equal(a.best, costs[0] < costs[1] ? 'A' : 'B')
    }
  },
  eigrp(d, a) {
    if (d.links) {
      const bw = d.links.map(l => l.bandwidth).sort((x, y) => x - y)[0]
      let delay = 0
      for (const l of d.links) delay += l.delay
      assert.deepEqual(a, { bw: String(bw), delay: String(delay), metric: String((Math.trunc(1e7 / bw) + delay / 10) * 256) })
      return
    }
    const ranked = [...d.paths].sort((x, y) => x.reported + x.cost - y.reported - y.cost)
    const fd = ranked[0].reported + ranked[0].cost
    const feasible = ranked.slice(1).filter(p => p.reported < fd)
    assert.ok(feasible.length <= 1)
    assert.equal(a.successor, ranked[0].name)
    assert.equal(Number(a.fd), fd)
    assert.equal(a.fs, feasible[0]?.name ?? 'Niciunul')
    if (a.variance && !feasible.length) assert.equal(a.variance, '0')
    else if (a.variance) {
      let variance = 1
      while (feasible[0].reported + feasible[0].cost >= variance * fd) variance++
      assert.equal(Number(a.variance), variance)
    }
  },
  'stp-root'({ switches, vlan, shown, links }, a) {
    const bid = s => (BigInt(s.priority) << 48n) + s.mac
    const root = switches.find(s => switches.every(o => bid(s) <= bid(o)))
    assert.equal(a.root, root.name)
    if (a.bid) assert.equal(Number(a.bid), switches.find(s => s.name === shown).priority + vlan)
    if (!links) return
    // Simulare STP generală: costuri prin relaxare, apoi rolul fiecărui port.
    const byName = Object.fromEntries(switches.map(s => [s.name, s]))
    const cost = Object.fromEntries(switches.map(s => [s.name, s === root ? 0 : Infinity]))
    for (let round = 0; round < switches.length; round++) {
      for (const { x, y, cost: c } of links) {
        cost[x] = Math.min(cost[x], cost[y] + c)
        cost[y] = Math.min(cost[y], cost[x] + c)
      }
    }
    const better = (p, q) => p.cost - q.cost || (bid(p.sw) < bid(q.sw) ? -1 : 1)
    const forwarding = new Set()
    for (const s of switches) {
      if (s === root) continue
      const ports = links.filter(l => l.x === s.name || l.y === s.name)
        .map(l => ({ l, sw: byName[l.x === s.name ? l.y : l.x] }))
        .map(p => ({ ...p, cost: cost[p.sw.name] + p.l.cost })).sort(better)
      forwarding.add(`${s.name}|${links.indexOf(ports[0].l)}`)
    }
    links.forEach((l, i) => {
      const designated = [l.x, l.y].map(name => ({ sw: byName[name], cost: cost[name] })).sort(better)[0]
      forwarding.add(`${designated.sw.name}|${i}`)
    })
    const blocked = links.flatMap((l, i) => [l.x, l.y].filter(name => !forwarding.has(`${name}|${i}`)))
    assert.deepEqual(blocked, [a.blocked])
    for (const s of switches) assert.equal(Number(a[`cost${s.name}`]), cost[s.name])
  },
}

test('fiecare generator are verificare, topic valid și id unic', () => {
  assert.deepEqual(generators.map(g => g.id).sort(), Object.keys(verify).sort())
  for (const g of generators) {
    assert.ok(topics.has(g.topic), g.topic)
    assert.ok(g.title && g.description && g.levels.length === 3)
  }
})

const WRONG = ['', '   ', 'xyz', '0.0.0.0.0', '999.1.1.1', '-1', '/99', null, undefined]

for (const generator of generators) {
  test(`${generator.id}: ${SEEDS} seed-uri x 3 niveluri`, () => {
    for (const level of [1, 2, 3]) {
      const prompts = new Set()
      for (let seed = 0; seed < SEEDS; seed++) {
        const where = `${generator.id} nivel ${level} seed ${seed}`
        const exercise = generator.generate(createRng(seed), level)
        prompts.add(exercise.prompt + (exercise.code ?? ''))
        assert.ok(exercise.prompt && exercise.explanation, where)
        assert.doesNotMatch(`${exercise.prompt}${exercise.code ?? ''}${exercise.explanation}`, /undefined|NaN|null|false|\[object/, where)
        assert.equal(new Set(exercise.fields.map(f => f.key)).size, exercise.fields.length, where)
        for (const field of exercise.fields) {
          assert.ok(field.label && field.placeholder, where)
          assert.equal(field.check(field.answer), true, `${where} ${field.key}=${field.answer}`)
          assert.equal(field.check(`  ${field.answer} `), true, where)
          // La acl-range sunt corecte toate adresele echivalente; acolo se schimbă un bit care contează.
          const changed = generator.id === 'acl-range' && field.key === 'address'
            ? [toText(toNum(field.answer) + 2 ** 24)]
            : [`${field.answer}9`, `9${field.answer}`]
          for (const wrong of [...WRONG, ...changed]) {
            assert.equal(field.check(wrong), false, `${where} ${field.key}: ${wrong}`)
          }
          if (field.options) {
            assert.equal(new Set(field.options).size, field.options.length, where)
            assert.deepEqual(field.options.filter(o => field.check(o)), [field.answer], where)
          }
        }
        try {
          verify[generator.id](exercise.data, Object.fromEntries(exercise.fields.map(f => [f.key, f.answer])))
        } catch (error) {
          error.message = `${where}: ${error.message}`
          throw error
        }
      }
      // Doar conversia la nivelul 1 are puține variante: 7 prefixe x 2 forme.
      assert.ok(prompts.size >= (generator.id === 'mask-convert' ? 14 : SEEDS / 5), `${generator.id} nivel ${level}: doar ${prompts.size} exerciții diferite`)
    }
  })
}

test('același seed dă același exercițiu', () => {
  for (const g of generators) {
    assert.equal(g.generate(createRng(7), 2).explanation, g.generate(createRng(7), 2).explanation)
  }
  const list = [1, 2, 3, 4, 5]
  assert.deepEqual([...shuffle(createRng(1), list)].sort(), list)
})

test('formele alternative de răspuns sunt acceptate', () => {
  const field = (id, key, level = 1, accept = () => true) => {
    for (let seed = 0; ; seed++) {
      const found = generators.find(g => g.id === id).generate(createRng(seed), level).fields.find(f => f.key === key)
      if (found && accept(found)) return found
    }
  }
  const summary = field('summary', 'summary')
  const { ip, prefix } = cidr(summary.answer)
  assert.equal(summary.check(`${toText(ip)} ${maskText(prefix)}`), true)
  assert.equal(summary.check(`${toText(ip)} /${prefix}`), true)
  assert.equal(summary.check(`${toText(ip)} ${maskText(prefix - 1)}`), false)
  assert.equal(summary.check(toText(ip)), false)
  const prefixField = field('mask-convert', 'prefix')
  assert.equal(prefixField.check(prefixField.answer.slice(1)), true)
  const binary = field('base-convert', 'b2')
  assert.equal(binary.check(`0b${binary.answer.replace(/(.{4})/g, '$1 ')}`), true)
  const eui = field('eui64', 'address', 2)
  assert.equal(eui.check(eui.answer.toUpperCase()), true)
})

// ---------------------------------------------------------------- exerciții de viteză

test('drills: structură, dimensiuni, răspunsuri', () => {
  assert.equal(new Set(drills.map(d => d.id)).size, drills.length)
  assert.ok(drills.find(d => d.id === 'ports').items.length >= 25)
  assert.ok(drills.filter(d => d.kind === 'command').flatMap(d => d.items).length >= 60)
  for (const drill of drills) {
    assert.ok(drill.title && drill.description && topics.has(drill.topic), drill.id)
    assert.equal(new Set(drill.items.map(i => i.q)).size, drill.items.length, `${drill.id}: întrebări duplicate`)
    for (const item of drill.items) {
      assert.ok(item.accept.length > 0, item.q)
      for (const answer of item.accept) {
        assert.equal(checkDrillItem(drill, item, answer), true, `${item.q} -> ${answer}`)
        assert.equal(checkDrillItem(drill, item, ` ${answer.toUpperCase()} `), true, item.q)
      }
      for (const wrong of ['', ' ', 'qqq', `${item.accept[0]}x`, null]) {
        assert.equal(checkDrillItem(drill, item, wrong), false, `${item.q}: ${wrong}`)
      }
    }
  }
})

test('comenzi: prescurtări', () => {
  const yes = [
    ['sh ip int br', 'show ip interface brief'], ['conf t', 'configure terminal'], ['no shut', 'no shutdown'],
    ['sw mo tr', 'switchport mode trunk'], ['do sh run', 'show running-config'], ['copy run start', 'copy running-config startup-config'],
    ['sw tr allowed vlan 10, 20', 'switchport trunk allowed vlan 10,20'], ['int g0/1', 'interface GigabitEthernet0/1'],
    ['int gig 0/1', 'interface GigabitEthernet0/1'], ['passive-interface g0/0', 'passive-interface GigabitEthernet0/0'],
    ['EN', 'enable'], ['sh  cdp  nei  det', 'show cdp neighbors detail'],
  ]
  for (const [input, full] of yes) assert.equal(matchCommand(input, full), true, input)
  const no = [
    ['s ip int br', 'show ip interface brief'], ['show ip', 'show ip route'], ['show ip route x', 'show ip route'],
    ['conf', 'configure terminal'], ['ip acce 10 in', 'ip access-group 10 in'], ['ip access-class 10 in', 'ip access-group 10 in'],
    ['vlan 1', 'vlan 10'], ['vlan 100', 'vlan 10'], ['int g0/2', 'interface GigabitEthernet0/1'],
    ['int f0/1', 'interface GigabitEthernet0/1'], ['shutdown', 'no shutdown'], ['', 'enable'],
    ['network 10.0.0.0 0.0.0.25 area 0', 'network 10.0.0.0 0.0.0.255 area 0'],
  ]
  for (const [input, full] of no) assert.equal(matchCommand(input, full), false, input)
})

test('comenzi: forma minimă trece, cu o literă mai puțin nu', () => {
  for (const item of drills.filter(d => d.kind === 'command').flatMap(d => d.items)) {
    for (const full of item.accept) {
      const tokens = full.split(' ')
      const short = tokens.map(t => MIN_ABBREVIATION[t.toLowerCase()] ?? t)
      assert.equal(matchCommand(short.join(' '), full), true, `${short.join(' ')} / ${full}`)
      tokens.forEach((token, i) => {
        const word = token.toLowerCase()
        if (!/^[a-z][a-z-]+$/.test(word) || !MIN_ABBREVIATION[word]) return
        const cut = [...short]
        cut[i] = short[i].slice(0, -1)
        assert.equal(matchCommand(cut.join(' '), full), false, `${cut.join(' ')} / ${full}`)
      })
    }
  }
  for (const [word, min] of Object.entries(MIN_ABBREVIATION)) assert.ok(word.startsWith(min), word)
})
