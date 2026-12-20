import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import * as ip from '../src/lib/ipcalc.js'
import { createRng, randInt } from '../src/lib/generators.js'

const v4 = ip.parseIPv4
const rng = createRng(20260117)
const randomIp = () => randInt(rng, 0, 0xffffffff)

test('parseIPv4 / formatIPv4', () => {
  assert.equal(v4('192.168.1.1'), 3232235777)
  assert.equal(v4(' 255.255.255.255 '), 0xffffffff)
  assert.equal(v4('0.0.0.0'), 0)
  for (const bad of ['', null, undefined, '1.2.3', '1.2.3.4.5', '256.1.1.1', '1.2.3.-4', '01.2.3.4', 'a.b.c.d', '1.2.3.4/24', '1..2.3']) {
    assert.equal(v4(bad), null, String(bad))
  }
  for (let i = 0; i < 2000; i++) {
    const value = randomIp()
    const text = ip.formatIPv4(value)
    assert.ok(net.isIPv4(text))
    assert.equal(v4(text), value)
  }
})

test('mască, prefix, wildcard pentru toate prefixele', () => {
  for (let prefix = 0; prefix <= 32; prefix++) {
    const bits = '1'.repeat(prefix).padEnd(32, '0')
    const mask = parseInt(bits, 2)
    assert.equal(ip.prefixToMask(prefix), mask)
    assert.equal(ip.maskToPrefix(mask), prefix)
    assert.equal(ip.prefixToWildcard(prefix), 2 ** (32 - prefix) - 1)
    assert.equal(ip.wildcardToPrefix(2 ** (32 - prefix) - 1), prefix)
    assert.equal(ip.addressCount(prefix), 2 ** (32 - prefix))
  }
  assert.equal(ip.maskToPrefix(v4('255.0.255.0')), null)
  assert.equal(ip.wildcardToPrefix(v4('0.0.0.250')), null)
})

test('rețea, broadcast, gazde: comparație cu forța brută', () => {
  for (let i = 0; i < 400; i++) {
    const address = randomIp()
    const prefix = randInt(rng, 22, 32)
    const size = 2 ** (32 - prefix)
    let low = address
    while (low % size !== 0) low--
    assert.equal(ip.networkOf(address, prefix), low)
    assert.equal(ip.broadcastOf(address, prefix), low + size - 1)
    for (const probe of [low - 1, low, low + size - 1, low + size]) {
      if (probe < 0 || probe > 0xffffffff) continue
      assert.equal(ip.contains(address, prefix, probe), probe >= low && probe < low + size)
    }
  }
})

test('valori cunoscute, /31 și /32', () => {
  const show = (address, prefix) => [ip.networkOf, ip.broadcastOf, ip.firstHost, ip.lastHost]
    .map(fn => ip.formatIPv4(fn(v4(address), prefix)))
  assert.deepEqual(show('192.168.10.77', 26), ['192.168.10.64', '192.168.10.127', '192.168.10.65', '192.168.10.126'])
  assert.deepEqual(show('200.1.2.3', 0), ['0.0.0.0', '255.255.255.255', '0.0.0.1', '255.255.255.254'])
  assert.deepEqual(show('10.0.0.5', 31), ['10.0.0.4', '10.0.0.5', '10.0.0.4', '10.0.0.5'])
  assert.deepEqual(show('10.0.0.5', 32), ['10.0.0.5', '10.0.0.5', '10.0.0.5', '10.0.0.5'])
  assert.deepEqual([0, 24, 29, 30, 31, 32].map(ip.hostCount), [4294967294, 254, 6, 2, 2, 1])
  assert.deepEqual([1, 2, 3, 6, 7, 30, 31, 62, 63, 254, 255, 400, 588].map(ip.prefixForHosts),
    [30, 30, 29, 29, 28, 27, 26, 26, 25, 24, 23, 23, 22])
})

test('clase și intervale speciale', () => {
  const classes = { '1.1.1.1': 'A', '127.0.0.1': 'A', '128.0.0.1': 'B', '191.255.0.1': 'B', '192.0.0.1': 'C', '223.1.1.1': 'C', '224.0.0.5': 'D', '240.0.0.1': 'E' }
  for (const [address, expected] of Object.entries(classes)) assert.equal(ip.classOf(v4(address)), expected)
  const kinds = {
    '10.255.0.1': 'privată', '172.16.0.1': 'privată', '172.31.255.255': 'privată', '192.168.0.1': 'privată',
    '172.15.255.255': 'publică', '172.32.0.0': 'publică', '8.8.8.8': 'publică', '127.0.0.1': 'loopback',
    '169.254.3.4': 'link-local (APIPA)', '224.0.0.10': 'multicast', '255.255.255.255': 'broadcast limitat',
    '100.64.0.1': 'CGNAT', '203.0.113.7': 'documentație', '250.0.0.1': 'experimentală',
  }
  for (const [address, expected] of Object.entries(kinds)) assert.equal(ip.kindOf(v4(address)), expected)
  assert.equal(ip.isPrivate(v4('172.20.1.1')), true)
  assert.equal(ip.isPrivate(v4('172.32.1.1')), false)
})

test('sumarizare', () => {
  const sum = list => {
    const s = ip.summarize(list.map(ip.parseCidr))
    return ip.formatCidr(s.ip, s.prefix)
  }
  assert.equal(sum(['172.16.4.0/24', '172.16.5.0/24', '172.16.6.0/24', '172.16.7.0/24']), '172.16.4.0/22')
  assert.equal(sum(['192.168.1.0/24', '192.168.2.0/24']), '192.168.0.0/22')
  assert.equal(sum(['10.1.1.0/24']), '10.1.1.0/24')
  assert.equal(sum(['0.0.0.0/8', '200.0.0.0/8']), '0.0.0.0/0')
  assert.equal(ip.summarize([]), null)
})

test('VLSM reproduce baremele de la județeană 2024 și 2025', () => {
  const run = (cidr, requests) => {
    const base = ip.parseCidr(cidr)
    return ip.vlsm(base.ip, base.prefix, requests.map(([name, hosts]) => ({ name, hosts })))
      .map(s => `${s.name} ${ip.formatCidr(s.network, s.prefix)} ${ip.formatIPv4(s.broadcast)}`)
  }
  assert.deepEqual(
    run('122.230.0.0/22', [['HR', 54], ['Server_Room', 400], ['L1', 2], ['L2', 2], ['PR', 221], ['L3', 2], ['L4', 2]]),
    ['Server_Room 122.230.0.0/23 122.230.1.255', 'PR 122.230.2.0/24 122.230.2.255', 'HR 122.230.3.0/26 122.230.3.63',
      'L1 122.230.3.64/30 122.230.3.67', 'L2 122.230.3.68/30 122.230.3.71', 'L3 122.230.3.72/30 122.230.3.75', 'L4 122.230.3.76/30 122.230.3.79'])
  assert.deepEqual(
    run('145.96.0.0/16', [['Cars', 588], ['Aurora', 159], ['Rapunzel', 80], ['Jasmin', 67], ['Wolverine', 42], ['Hulk', 36], ['Deadpool', 20], ['L', 2]]),
    ['Cars 145.96.0.0/22 145.96.3.255', 'Aurora 145.96.4.0/24 145.96.4.255', 'Rapunzel 145.96.5.0/25 145.96.5.127',
      'Jasmin 145.96.5.128/25 145.96.5.255', 'Wolverine 145.96.6.0/26 145.96.6.63', 'Hulk 145.96.6.64/26 145.96.6.127',
      'Deadpool 145.96.6.128/27 145.96.6.159', 'L 145.96.6.160/30 145.96.6.163'])
  assert.equal(ip.vlsm(v4('10.0.0.0'), 24, [{ hosts: 200 }, { hosts: 20 }]), null)
  assert.equal(ip.vlsm(v4('10.0.0.0'), 24, [{ hosts: 254 }]).length, 1)
})

test('wildcard ACL', () => {
  // deny 172.16.0.241 0.0.0.250: contează doar biții de valoare 1 și 4 din ultimul octet
  const matched = []
  for (let host = 0; host < 256; host++) {
    if (ip.matchesWildcard(v4(`172.16.0.${host}`), v4('172.16.0.241'), v4('0.0.0.250'))) matched.push(host)
  }
  assert.deepEqual(matched, Array.from({ length: 256 }, (_, i) => i).filter(h => h % 2 === 1 && Math.floor(h / 4) % 2 === 0))
  assert.equal(ip.matchesWildcard(v4('172.16.1.241'), v4('172.16.0.241'), v4('0.0.0.250')), false)
  assert.equal(ip.matchesWildcard(v4('200.1.1.1'), 0, 0xffffffff), true)
})

test('interval -> perechi adresă + wildcard', () => {
  const show = (a, b) => ip.rangeToWildcards(v4(a), v4(b)).map(e => `${ip.formatIPv4(e.address)} ${ip.formatIPv4(e.wildcard)}`)
  assert.deepEqual(show('172.16.16.0', '172.16.31.255'), ['172.16.16.0 0.0.15.255'])
  assert.deepEqual(show('10.0.0.1', '10.0.0.6'), ['10.0.0.1 0.0.0.0', '10.0.0.2 0.0.0.1', '10.0.0.4 0.0.0.1', '10.0.0.6 0.0.0.0'])
  assert.deepEqual(show('0.0.0.0', '255.255.255.255'), ['0.0.0.0 255.255.255.255'])
  for (let i = 0; i < 100; i++) {
    const first = randInt(rng, 0, 0xffffff00)
    const last = first + randInt(rng, 0, 250)
    const entries = ip.rangeToWildcards(first, last)
    for (let probe = Math.max(0, first - 3); probe <= last + 3; probe++) {
      const hits = entries.filter(e => ip.matchesWildcard(probe, e.address, e.wildcard)).length
      assert.equal(hits, probe >= first && probe <= last ? 1 : 0)
    }
  }
})

test('IPv6: parsare, extindere, comprimare', () => {
  const compress = text => ip.compressIPv6(ip.parseIPv6(text))
  assert.equal(compress('2001:0db8:0000:0000:0001:0000:0000:0001'), '2001:db8::1:0:0:1')
  assert.equal(compress('2001:db8:0:1:1:1:1:1'), '2001:db8:0:1:1:1:1:1')
  assert.equal(compress('0:0:0:0:0:0:0:0'), '::')
  assert.equal(compress('::1'), '::1')
  assert.equal(compress('FE80:0:0:0:0:0:0:0'), 'fe80::')
  assert.equal(compress('1:0:0:2:0:0:0:3'), '1:0:0:2::3')
  assert.equal(compress('::ffff:192.0.2.1'), '::ffff:c000:201')
  assert.equal(ip.expandIPv6(ip.parseIPv6('2001:db8::1')), '2001:0db8:0000:0000:0000:0000:0000:0001')
  for (const bad of ['', ':', ':::', '1::2::3', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9', '1:2:3:4::5:6:7:8', '12345::', 'g::', ':1:2:3:4:5:6:7', '::1.2.3']) {
    assert.equal(ip.parseIPv6(bad), null, bad)
    assert.equal(net.isIPv6(bad), false, bad)
  }
  // Oracol independent: serializarea adreselor IPv6 din URL (WHATWG) respectă RFC 5952.
  for (let i = 0; i < 3000; i++) {
    const groups = Array.from({ length: 8 }, () => (rng() < 0.55 ? 0 : randInt(rng, 1, 0xffff)))
    const full = groups.map(g => g.toString(16)).join(':')
    const value = ip.parseIPv6(full)
    assert.equal(`[${ip.compressIPv6(value)}]`, new URL(`http://[${full}]/`).hostname)
    assert.equal(ip.parseIPv6(ip.compressIPv6(value)), value)
    assert.equal(ip.parseIPv6(ip.expandIPv6(value)), value)
  }
})

test('IPv6: rețea, EUI-64, solicited-node, tip', () => {
  const p6 = ip.parseIPv6
  assert.equal(ip.formatCidr6(ip.networkOf6(p6('2001:db8:abcd:1234::1'), 52), 52), '2001:db8:abcd:1000::/52')
  assert.equal(ip.networkOf6(p6('ffff::1'), 0), 0n)
  assert.equal(ip.networkOf6(p6('ffff::1'), 128), p6('ffff::1'))
  assert.equal(ip.compressIPv6(ip.lastOf6(p6('2001:db8::'), 64)), '2001:db8::ffff:ffff:ffff:ffff')
  assert.equal(ip.lastOf6(0n, 0), (1n << 128n) - 1n)
  assert.equal(ip.lastOf6(5n, 128), 5n)
  const mac = ip.parseMac('FC:99:47:75:CE:E0')
  assert.equal(ip.compressIPv6(ip.eui64(p6('fe80::'), mac)), 'fe80::fe99:47ff:fe75:cee0')
  assert.equal(ip.compressIPv6(ip.eui64(p6('2001:db8:1:2::'), ip.parseMac('0012.3456.789a'))), '2001:db8:1:2:212:34ff:fe56:789a')
  assert.equal(ip.compressIPv6(ip.solicitedNode(p6('2001:db8::212:34ff:fe56:789a'))), 'ff02::1:ff56:789a')
  assert.equal(ip.formatMac(mac), 'fc:99:47:75:ce:e0')
  assert.equal(ip.formatMac(ip.parseMac('00-12-34-56-78-9a'), 'cisco'), '0012.3456.789a')
  for (const bad of ['', '00:11:22:33:44', '00:11:22:33:44:gg', '0011.2233']) assert.equal(ip.parseMac(bad), null)
  const types = {
    '::': 'nespecificată', '::1': 'loopback', 'fe80::1': 'link-local', 'febf::1': 'link-local', 'fec0::1': 'rezervată',
    'fd00::1': 'unique local', 'fc00::1': 'unique local', 'ff02::1': 'multicast', '2001:db8::1': 'documentație',
    '2a02:2f00::1': 'global unicast', '3fff::1': 'global unicast', '::ffff:1.2.3.4': 'IPv4-mapped',
  }
  for (const [address, expected] of Object.entries(types)) assert.equal(ip.typeOf6(p6(address)), expected, address)
})

test('CIDR', () => {
  assert.deepEqual(ip.parseCidr('10.0.0.0 /8'), { ip: 167772160, prefix: 8 })
  assert.equal(ip.parseCidr('10.0.0.0/33'), null)
  assert.equal(ip.parseCidr('10.0.0.0'), null)
  assert.deepEqual(ip.parseCidr6('::/0'), { ip: 0n, prefix: 0 })
  assert.equal(ip.parseCidr6('::/129'), null)
})

test('baze de numerație', () => {
  for (let value = 0; value < 4096; value++) {
    for (const base of [2, 10, 16]) assert.equal(ip.parseBase(ip.formatBase(value, base, 5), base), value)
  }
  assert.equal(ip.parseBase('0b1010 1010', 2), 170)
  assert.equal(ip.parseBase('0xFf', 16), 255)
  for (const [bad, base] of [['', 2], ['102', 2], ['1a', 10], ['0x', 16], ['xyz', 16], ['-1', 10]]) assert.equal(ip.parseBase(bad, base), null)
  assert.equal(ip.binaryOctets(v4('192.168.1.1')), '11000000.10101000.00000001.00000001')
})
