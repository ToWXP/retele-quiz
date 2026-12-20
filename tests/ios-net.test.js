// Network behaviour: switching, addressing, routing, filtering, translation. Positive and negative cases.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNetwork } from '../src/ios/index.js'

const M24 = '255.255.255.0'
const dev = (kind) => (id, ...startup) => ({ id, kind, startup })
const R = dev('router')
const S = dev('switch')
const L3 = dev('l3switch')
const PC = (id, ip, gateway, more) => ({ id, kind: 'pc', config: { ...(ip ? { ip, mask: M24, gateway } : {}), ...more } })
const SRV = (id, ip, gateway, more) => ({ ...PC(id, ip, gateway, more), kind: 'server' })
const up = (name, ip, ...more) => [`interface ${name}`, `ip address ${ip}`, 'no shutdown', ...more]

function build(devices, ...links) {
  const net = createNetwork({ devices, links: links.map((l) => { const [a, b] = l.split(' '); return { a, b } }) })
  assert.deepEqual(net.errors, [])
  return net
}
// Types configuration lines on a device, from privileged mode; "%" errors fail the test.
function conf(net, id, ...lines) {
  net.exec(id, '!console-reset')
  for (const l of ['conf t', ...lines]) {
    const r = net.exec(id, l)
    assert.ok(r.ok, `${id} "${l}" -> ${r.output}`)
  }
  net.exec(id, 'end')
  assert.equal(net.lastError, null)
}
const show = (net, id, what) => {
  net.exec(id, '!console-reset')
  return net.exec(id, 'show ' + what).output
}
function check(net, c, expect) {
  const r = net.check(c)
  assert.equal(net.lastError, null, net.lastError?.stack)
  assert.equal(r.ok, expect, `${JSON.stringify(c)}: ${r.detail}`)
  return r
}
const ping = (net, from, to, expect = true) => check(net, { type: 'ping', from, to }, expect)
const tcp = (net, from, to, port, expect = true) => check(net, { type: 'connect', from, to, proto: 'tcp', port }, expect)
const nbr = (net, device, proto, w, expect = true) => check(net, { type: 'neighbor', device, proto, with: w }, expect)
const route = (net, device, prefix, source, expect = true) => check(net, { type: 'route', device, prefix, source }, expect)
const pcip = (net, device, more, expect = true) => check(net, { type: 'pcip', device, ...more }, expect)

test('VLANs, trunks and router on a stick', () => {
  const net = build([R('R1'), S('S1'), S('S2'), PC('A', '10.0.10.2', '10.0.10.1'), PC('B', '10.0.20.2', '10.0.20.1'), PC('C', '10.0.10.3', '10.0.10.1')],
    'R1:g0/0/0 S1:g0/1', 'S1:g0/2 S2:g0/2', 'S1:fa0/1 A:fa0', 'S1:fa0/2 B:fa0', 'S2:fa0/1 C:fa0')
  ping(net, 'A', 'C', true) // everything is still in VLAN 1
  for (const s of ['S1', 'S2']) conf(net, s, 'vlan 10', 'name X', 'vlan 20', 'int g0/2', 'sw mo tr')
  conf(net, 'S1', 'int fa0/1', 'sw mo acc', 'sw acc vlan 10', 'int fa0/2', 'sw mo acc', 'sw acc vlan 20', 'int g0/1', 'sw mo tr')
  ping(net, 'A', 'C', false)
  conf(net, 'S2', 'int fa0/1', 'sw acc vlan 10')
  ping(net, 'A', 'C')
  ping(net, 'A', 'B', false)
  conf(net, 'R1', 'int g0/0/0', 'no sh', 'int g0/0/0.10', 'encapsulation dot1q 10', 'ip add 10.0.10.1 255.255.255.0', 'int g0/0/0.20', 'enc dot1q 20', 'ip add 10.0.20.1 255.255.255.0')
  ping(net, 'A', 'B')
  ping(net, 'C', 'B')
  conf(net, 'S1', 'int g0/2', 'sw tr allowed vlan 20')
  ping(net, 'C', 'B', false)
  conf(net, 'S1', 'int g0/2', 'sw tr allowed vlan add 10')
  ping(net, 'C', 'B')
  conf(net, 'S1', 'no vlan 10')
  ping(net, 'C', 'B', false)
})

test('DTP and native VLAN mismatch', () => {
  const net = build([S('S1'), S('S2'), PC('A', '10.0.0.1'), PC('B', '10.0.0.2')], 'S1:g0/1 S2:g0/1', 'S1:fa0/1 A:fa0', 'S2:fa0/1 B:fa0')
  assert.equal(show(net, 'S1', 'int trunk'), '') // auto + auto stays access
  conf(net, 'S1', 'int g0/1', 'sw mo dynamic desirable')
  assert.match(show(net, 'S2', 'int trunk'), /Gi0\/1 +auto/)
  conf(net, 'S1', 'int g0/1', 'sw mo tr', 'sw nonegotiate')
  assert.equal(show(net, 'S2', 'int trunk'), '')
  conf(net, 'S2', 'int g0/1', 'sw mo tr')
  ping(net, 'A', 'B')
  conf(net, 'S1', 'vlan 99', 'int g0/1', 'sw tr native vlan 99')
  ping(net, 'A', 'B', false)
})

test('VTP copies VLANs to clients of the same domain', () => {
  const net = build([S('S1'), S('S2'), S('S3')], 'S1:g0/1 S2:g0/1', 'S2:g0/2 S3:g0/2')
  for (const s of ['S1', 'S2', 'S3']) conf(net, s, 'int range g0/1-2', 'sw mo tr', 'vtp domain D', 'vtp password p')
  conf(net, 'S2', 'vtp mode transparent')
  conf(net, 'S3', 'vtp mode client')
  conf(net, 'S1', 'vlan 50', 'name LAB')
  assert.match(show(net, 'S3', 'vlan br'), /50 +LAB/)
  assert.doesNotMatch(show(net, 'S2', 'vlan br'), /LAB/)
  net.exec('S3', 'conf t')
  assert.equal(net.exec('S3', 'vlan 60').ok, false)
  conf(net, 'S3', 'vtp password alta')
  conf(net, 'S1', 'vlan 70')
  assert.doesNotMatch(show(net, 'S3', 'vlan br'), /VLAN0070/)
})

test('STP blocks the loop and follows the priorities', () => {
  const net = build([S('S1'), S('S2'), S('S3')], 'S1:fa0/1 S2:fa0/1', 'S2:fa0/2 S3:fa0/2', 'S3:fa0/3 S1:fa0/3')
  check(net, { type: 'stpRoot', vlan: 1, device: 'S1' }, true)
  assert.match(show(net, 'S3', 'span'), /Altn BLK/)
  conf(net, 'S3', 'spanning-tree vlan 1 root primary')
  check(net, { type: 'stpRoot', vlan: 1, device: 'S3' }, true)
  assert.match(show(net, 'S3', 'span vlan 1'), /This bridge is the root/)
  conf(net, 'S2', 'spanning-tree vlan 1 priority 4096')
  check(net, { type: 'stpRoot', vlan: 1, device: 'S2' }, true)
  net.exec('S2', 'conf t')
  assert.match(net.exec('S2', 'spanning-tree vlan 1 priority 100').output, /increments of 4096/)
})

test('BPDU guard disables a port that meets a switch', () => {
  const net = build([S('S1'), S('S2')], 'S1:fa0/1 S2:fa0/1')
  conf(net, 'S1', 'int fa0/1', 'spanning-tree portfast', 'spanning-tree bpduguard enable')
  assert.equal(net.linkStatus()[0].up, false)
})

test('EtherChannel modes', () => {
  for (const [a, b, works] of [['active', 'passive', true], ['active', 'active', true], ['passive', 'passive', false], ['desirable', 'auto', true], ['auto', 'auto', false], ['on', 'on', true], ['on', 'active', false], ['active', 'desirable', false]]) {
    const net = build([S('S1'), S('S2')], 'S1:fa0/1 S2:fa0/1', 'S1:fa0/2 S2:fa0/2')
    conf(net, 'S1', 'int range fa0/1-2', 'sw mo tr', `channel-group 1 mode ${a}`)
    conf(net, 'S2', 'int range fa0/1-2', 'sw mo tr', `channel-group 5 mode ${b}`)
    check(net, { type: 'etherchannel', device: 'S1', group: 1, ports: ['FastEthernet0/1', 'FastEthernet0/2'] }, works)
    if (works) assert.match(show(net, 'S2', 'etherch sum'), /Po5\(SU\).*Fa0\/1\(P\) Fa0\/2\(P\)/)
  }
})

test('port security: sticky, maximum and violations', () => {
  const net = build([S('S1'), PC('A', '10.0.0.1'), PC('B', '10.0.0.2')], 'S1:fa0/1 A:fa0', 'S1:fa0/2 B:fa0')
  net.exec('S1', 'en')
  net.exec('S1', 'conf t')
  net.exec('S1', 'int fa0/1')
  assert.match(net.exec('S1', 'switchport port-security').output, /dynamic port/)
  conf(net, 'S1', 'int fa0/1', 'sw mo acc', 'sw port-security', 'sw port-security mac-address 0001.0001.0001', 'sw port-security violation restrict')
  ping(net, 'A', 'B', false)
  net.exec('A', 'ping 10.0.0.2')
  assert.match(show(net, 'S1', 'port-security int fa0/1'), /Violation Mode +: Restrict[\s\S]*Violation Count +: [1-9]/)
  conf(net, 'S1', 'int fa0/1', 'sw port-security maximum 2', 'sw port-security mac-address sticky')
  ping(net, 'A', 'B')
  net.exec('A', 'ping 10.0.0.2')
  assert.match(net.runningConfig('S1'), /mac-address sticky 00d0/)
  conf(net, 'S1', 'int fa0/2', 'sw mo acc', 'sw port-security', 'sw port-security mac-address 0002.0002.0002')
  net.exec('B', 'ping 10.0.0.1')
  assert.match(show(net, 'S1', 'port-security int fa0/2'), /Secure-shutdown/)
  ping(net, 'A', 'B', false)
  conf(net, 'S1', 'int fa0/2', 'no sw port-security', 'shutdown', 'no shutdown')
  ping(net, 'A', 'B')
})

test('static and floating routes, IPv4', () => {
  const net = build([
    R('R1', ...up('g0/0/0', `10.1.0.1 ${M24}`), ...up('g0/0/1', '10.0.12.1 255.255.255.252'), ...up('s0/1/0', '10.0.13.1 255.255.255.252')),
    R('R2', ...up('g0/0/0', `10.2.0.1 ${M24}`), ...up('g0/0/1', '10.0.12.2 255.255.255.252'), ...up('s0/1/0', '10.0.13.2 255.255.255.252'), 'ip route 0.0.0.0 0.0.0.0 10.0.12.1', 'ip route 0.0.0.0 0.0.0.0 10.0.13.1 5'),
    PC('A', '10.1.0.2', '10.1.0.1'), PC('B', '10.2.0.2', '10.2.0.1')], 'R1:g0/0/0 A:fa0', 'R2:g0/0/0 B:fa0', 'R1:g0/0/1 R2:g0/0/1', 'R1:s0/1/0 R2:s0/1/0')
  ping(net, 'A', 'B', false)
  conf(net, 'R1', 'ip route 10.2.0.0 255.255.255.0 10.0.12.2', 'ip route 10.2.0.0 255.255.255.0 s0/1/0 200')
  ping(net, 'A', 'B')
  check(net, { type: 'route', device: 'R1', prefix: '10.2.0.0/24', source: 'S', via: '10.0.12.2' }, true)
  conf(net, 'R1', 'int g0/0/1', 'shutdown')
  ping(net, 'A', 'B')
  check(net, { type: 'route', device: 'R1', prefix: '10.2.0.0/24', via: 'Serial0/1/0' }, true)
  conf(net, 'R1', 'no ip route 10.2.0.0 255.255.255.0 s0/1/0')
  ping(net, 'A', 'B', false)
  net.exec('R1', 'conf t')
  assert.match(net.exec('R1', 'ip route 10.2.0.1 255.255.255.0 10.0.12.2').output, /Inconsistent address and mask/)
})

test('IPv6: static routes, link-local next hops, SLAAC, stateless and stateful DHCPv6', () => {
  const net = build([
    R('R1', 'ipv6 unicast-routing', 'int g0/0/0', 'ipv6 address 2001:db8:1::1/64', 'no sh', 'int g0/0/1', 'ipv6 address fe80::1 link-local', 'ipv6 address 2001:db8:12::1/64', 'no sh'),
    R('R2', 'ipv6 unicast-routing', 'int g0/0/0', 'ipv6 address 2001:db8:2::1/64', 'no sh', 'int g0/0/1', 'ipv6 address fe80::2 link-local', 'ipv6 address 2001:db8:12::2/64', 'no sh'),
    PC('A', null, null, { ipv6: 'auto' }), PC('B', null, null, { ipv6: '2001:db8:2::9/64', gateway6: '2001:db8:2::1' })],
  'R1:g0/0/0 A:fa0', 'R2:g0/0/0 B:fa0', 'R1:g0/0/1 R2:g0/0/1')
  pcip(net, 'A', { inSubnet: '2001:db8:1::/64' })
  ping(net, 'A', '2001:db8:2::9', false)
  conf(net, 'R2', 'ipv6 route 2001:db8:1::/64 2001:db8:12::1')
  net.exec('R1', 'en')
  net.exec('R1', 'conf t')
  assert.match(net.exec('R1', 'ipv6 route ::/0 fe80::2').output, /Interface has to be specified/)
  conf(net, 'R1', 'ipv6 route ::/0 g0/0/1 fe80::2')
  ping(net, 'A', '2001:db8:2::9')
  conf(net, 'R1', 'ipv6 dhcp pool P', 'dns-server 2001:db8::53', 'domain-name x.ro', 'int g0/0/0', 'ipv6 dhcp server P')
  pcip(net, 'A', { dns: '2001:db8::53' }, false)
  conf(net, 'R1', 'int g0/0/0', 'ipv6 nd other-config-flag')
  pcip(net, 'A', { inSubnet: '2001:db8:1::/64', dns: '2001:db8::53' })
  conf(net, 'R1', 'ipv6 dhcp pool P', 'address prefix 2001:db8:1::/64', 'int g0/0/0', 'no ipv6 nd other-config-flag', 'ipv6 nd managed-config-flag')
  net.exec('A', 'ipv6 dhcp')
  pcip(net, 'A', { inSubnet: '2001:db8:1::/64', dns: '2001:db8::53' })
  conf(net, 'R2', 'no ipv6 unicast-routing')
  ping(net, 'A', '2001:db8:2::9', false)
})

const pair = (r1, r2) => build([
  R('R1', 'hostname R1', ...up('g0/0/0', `10.1.0.1 ${M24}`), ...up('g0/0/1', '10.0.12.1 255.255.255.252'), ...r1),
  R('R2', 'hostname R2', ...up('g0/0/0', `10.2.0.1 ${M24}`), ...up('g0/0/1', '10.0.12.2 255.255.255.252'), ...r2),
  PC('A', '10.1.0.2', '10.1.0.1'), PC('B', '10.2.0.2', '10.2.0.1')], 'R1:g0/0/0 A:fa0', 'R2:g0/0/0 B:fa0', 'R1:g0/0/1 R2:g0/0/1')
const ospf = (id) => ['router ospf 1', `router-id ${id}`, 'network 10.0.0.0 0.255.255.255 area 0']

test('OSPF adjacency and everything that breaks it', () => {
  const net = pair(ospf('1.1.1.1'), ospf('2.2.2.2'))
  nbr(net, 'R1', 'ospf', 'R2')
  route(net, 'R1', '10.2.0.0/24', 'O')
  ping(net, 'A', 'B')
  const breaks = [
    [['int g0/0/1', 'ip ospf hello-interval 5'], ['int g0/0/1', 'no ip ospf hello-interval'], /timere/],
    [['int g0/0/1', 'ip ospf 1 area 1'], ['int g0/0/1', 'no ip ospf 1 area 1'], /arii diferite/],
    [['router ospf 1', 'passive-interface g0/0/1'], ['router ospf 1', 'no passive-interface g0/0/1'], /pasivă/],
    [['router ospf 1', 'router-id 2.2.2.2'], ['router ospf 1', 'router-id 1.1.1.1'], /router-id/],
    [['int g0/0/1', 'ip mtu 1400'], ['int g0/0/1', 'no ip mtu'], /MTU/],
    [['int g0/0/1', 'ip ospf network point-to-point'], ['int g0/0/1', 'no ip ospf network'], /tip de rețea/],
    [['access-list 100 permit tcp any any', 'int g0/0/1', 'ip access-group 100 in'], ['int g0/0/1', 'no ip access-group 100 in'], /ACL/],
  ]
  for (const [bad, good, why] of breaks) {
    conf(net, 'R1', ...bad)
    assert.match(nbr(net, 'R1', 'ospf', 'R2', false).detail, why)
    ping(net, 'A', 'B', false)
    conf(net, 'R1', ...good)
    nbr(net, 'R1', 'ospf', 'R2')
  }
})

test('OSPF MD5 authentication must match on both ends', () => {
  const net = pair(ospf('1.1.1.1'), ospf('2.2.2.2'))
  conf(net, 'R1', 'int g0/0/1', 'ip ospf message-digest-key 1 md5 cheie', 'ip ospf authentication message-digest')
  nbr(net, 'R1', 'ospf', 'R2', false)
  conf(net, 'R2', 'router ospf 1', 'area 0 authentication message-digest')
  nbr(net, 'R1', 'ospf', 'R2', false)
  conf(net, 'R2', 'int g0/0/1', 'ip ospf message-digest-key 1 md5 alta')
  nbr(net, 'R1', 'ospf', 'R2', false)
  conf(net, 'R2', 'int g0/0/1', 'no ip ospf message-digest-key 1', 'ip ospf message-digest-key 1 md5 cheie')
  nbr(net, 'R1', 'ospf', 'R2')
})

test('OSPF areas, DR election, default route and stub', () => {
  const net = build([
    R('R1', ...up('g0/0/0', `10.0.0.1 ${M24}`), ...up('g0/0/1', `10.1.0.1 ${M24}`), 'router ospf 1', 'router-id 1.1.1.1', 'network 10.0.0.0 0.0.0.255 area 0', 'network 10.1.0.0 0.0.0.255 area 1'),
    R('R2', ...up('g0/0/1', `10.1.0.2 ${M24}`), ...up('lo0', '2.2.2.2 255.255.255.255'), 'router ospf 1', 'network 10.1.0.0 0.0.0.255 area 1', 'network 2.2.2.2 0.0.0.0 area 1'),
    R('R3', ...up('g0/0/0', `10.0.0.3 ${M24}`), ...up('lo0', '3.3.3.3 255.255.255.255'), 'router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0', 'network 3.3.3.3 0.0.0.0 area 0')],
  'R1:g0/0/0 R3:g0/0/0', 'R1:g0/0/1 R2:g0/0/1')
  route(net, 'R2', '3.3.3.3/32', 'O IA')
  route(net, 'R3', '2.2.2.2/32', 'O IA')
  assert.match(show(net, 'R1', 'ip ospf int g0/0/0'), /State BDR|State DR/)
  assert.match(show(net, 'R3', 'ip ospf nei'), /1\.1\.1\.1 +1 +FULL\/BDR/)
  conf(net, 'R1', 'int g0/0/0', 'ip ospf priority 200')
  assert.match(show(net, 'R3', 'ip ospf nei'), /1\.1\.1\.1 +200 +FULL\/DR/)
  conf(net, 'R3', 'router ospf 1', 'default-information originate')
  route(net, 'R2', '0.0.0.0/0', 'O', false)
  conf(net, 'R3', 'router ospf 1', 'default-information originate always')
  route(net, 'R2', '0.0.0.0/0', 'O*E2')
  conf(net, 'R1', 'router ospf 1', 'area 1 stub no-summary')
  nbr(net, 'R1', 'ospf', 'R2', false)
  conf(net, 'R2', 'router ospf 1', 'area 1 stub')
  route(net, 'R2', '0.0.0.0/0', 'O*IA')
  route(net, 'R2', '3.3.3.3/32', 'O', false)
})

test('EIGRP and redistribution with OSPF', () => {
  const net = build([
    R('R1', ...up('g0/0/0', `10.1.0.1 ${M24}`), ...up('g0/0/1', `10.0.12.1 ${M24}`), 'router ospf 1', 'network 10.0.0.0 0.255.255.255 area 0'),
    R('R2', ...up('g0/0/0', `172.16.23.2 ${M24}`), ...up('g0/0/1', `10.0.12.2 ${M24}`), 'router ospf 1', 'network 10.0.12.0 0.0.0.255 area 0', 'router eigrp 5', 'network 172.16.0.0'),
    R('R3', ...up('g0/0/0', `172.16.23.3 ${M24}`), ...up('g0/0/1', `172.16.3.1 ${M24}`), 'router eigrp 5', 'network 172.16.0.0', 'no auto-summary'),
    PC('A', '10.1.0.2', '10.1.0.1'), PC('B', '172.16.3.2', '172.16.3.1')],
  'R1:g0/0/0 A:fa0', 'R1:g0/0/1 R2:g0/0/1', 'R2:g0/0/0 R3:g0/0/0', 'R3:g0/0/1 B:fa0')
  nbr(net, 'R2', 'eigrp', 'R3')
  route(net, 'R2', '172.16.3.0/24', 'D')
  ping(net, 'A', 'B', false)
  conf(net, 'R2', 'router ospf 1', 'redistribute eigrp 5', 'router eigrp 5', 'redistribute ospf 1')
  ping(net, 'A', 'B', false) // no "subnets", no metric
  conf(net, 'R2', 'router ospf 1', 'redistribute eigrp 5 subnets', 'router eigrp 5', 'redistribute ospf 1 metric 10000 100 255 1 1500')
  route(net, 'R1', '172.16.3.0/24', 'O E2')
  route(net, 'R3', '10.1.0.0/24', 'D EX')
  ping(net, 'A', 'B')
  conf(net, 'R3', 'no router eigrp 5', 'router eigrp 6', 'network 172.16.0.0')
  assert.match(nbr(net, 'R2', 'eigrp', 'R3', false).detail, /AS/)
})

test('RIP versions and summarization', () => {
  const rip = ['router rip', 'version 2', 'no auto-summary', 'network 10.0.0.0']
  const net = pair(rip, rip)
  route(net, 'R1', '10.2.0.0/24', 'R')
  ping(net, 'A', 'B')
  conf(net, 'R2', 'router rip', 'passive-interface g0/0/1')
  route(net, 'R1', '10.2.0.0/24', 'R', false)
})

test('OSPFv3 and EIGRP for IPv6', () => {
  const v6 = (n, ...extra) => ['ipv6 unicast-routing', 'int g0/0/1', `ipv6 address 2001:db8:12::${n}/64`, ...extra, 'int lo0', `ipv6 address 2001:db8:f::${n}/128`, ...extra]
  const net = pair([...v6(1, 'ipv6 ospf 1 area 0'), 'ipv6 router ospf 1', 'router-id 1.1.1.1'], [...v6(2, 'ipv6 ospf 1 area 0'), 'ipv6 router ospf 1', 'router-id 2.2.2.2'])
  nbr(net, 'R1', 'ospfv3', 'R2')
  route(net, 'R1', '2001:db8:f::2/128', 'O')
  ping(net, 'R1', '2001:db8:f::2')
  const e = pair([...v6(1, 'ipv6 eigrp 1'), 'ipv6 router eigrp 1', 'no shutdown'], [...v6(2, 'ipv6 eigrp 1'), 'ipv6 router eigrp 1', 'eigrp router-id 2.2.2.2', 'no shutdown'])
  nbr(e, 'R1', 'eigrpv6', 'R2')
  route(e, 'R1', '2001:db8:f::2/128', 'D')
})

test('DHCP on a router, relay, exclusions and snooping', () => {
  const net = build([
    R('R1', ...up('g0/0/0', `10.1.0.1 ${M24}`), ...up('g0/0/1', `10.0.12.1 ${M24}`), 'ip route 0.0.0.0 0.0.0.0 10.0.12.2'),
    R('R2', ...up('g0/0/1', `10.0.12.2 ${M24}`), 'ip route 10.1.0.0 255.255.255.0 10.0.12.1'),
    S('S1'), PC('A', null, null, { dhcp: true }), PC('B', null, null, { dhcp: true })],
  'R1:g0/0/0 S1:g0/1', 'S1:fa0/1 A:fa0', 'S1:fa0/2 B:fa0', 'R1:g0/0/1 R2:g0/0/1')
  pcip(net, 'A', {}, false)
  conf(net, 'R2', 'ip dhcp excluded-address 10.1.0.1 10.1.0.9', 'ip dhcp pool LAN', 'network 10.1.0.0 255.255.255.0', 'default-router 10.1.0.1', 'dns-server 8.8.8.8')
  pcip(net, 'A', {}, false)
  conf(net, 'R1', 'int g0/0/0', 'ip helper-address 10.0.12.2')
  pcip(net, 'A', { ip: '10.1.0.10', gateway: '10.1.0.1', dns: '8.8.8.8', dhcp: true })
  pcip(net, 'B', { ip: '10.1.0.11' })
  ping(net, 'A', '10.0.12.2')
  assert.match(show(net, 'R2', 'ip dhcp binding'), /10\.1\.0\.10/)
  conf(net, 'S1', 'ip dhcp snooping', 'ip dhcp snooping vlan 1')
  assert.match(pcip(net, 'A', {}, false).detail, /snooping/)
  conf(net, 'S1', 'int g0/1', 'ip dhcp snooping trust')
  pcip(net, 'A', { inSubnet: '10.1.0.0/24' })
})

test('DHCP service of a server', () => {
  const net = build([S('S1'), SRV('SRV', '10.0.0.2'), PC('A', null, null, { dhcp: true })], 'S1:fa0/1 SRV:fa0', 'S1:fa0/2 A:fa0')
  pcip(net, 'A', {}, false)
  assert.ok(net.exec('SRV', 'dhcp pool LAN gateway 10.0.0.1 dns 10.0.0.2 start 10.0.0.50 mask 255.255.255.0 max 1').ok)
  assert.ok(net.exec('SRV', 'dhcp on').ok)
  pcip(net, 'A', { ip: '10.0.0.50', gateway: '10.0.0.1', dns: '10.0.0.2' })
  assert.equal(net.exec('SRV', 'dhcp pool X start 1.1.1 mask 255.0.0.0').ok, false)
  check(net, { type: 'config', device: 'SRV', has: 'dhcp on', matches: '^dhcp pool LAN .* max 1$' }, true)
  net.exec('SRV', 'dhcp off')
  pcip(net, 'A', {}, false)
})

test('HSRP: the virtual address is a working gateway', () => {
  const wan = (n) => up('g0/0/1', `10.9.${n}.1 ${M24}`)
  const net = build([
    R('R1', ...up('g0/0/0', `10.1.0.2 ${M24}`, 'standby 1 ip 10.1.0.1', 'standby 1 priority 110', 'standby 1 preempt', 'standby 1 track g0/0/1 20'), ...wan(1)),
    R('R2', ...up('g0/0/0', `10.1.0.3 ${M24}`, 'standby 1 ip 10.1.0.1', 'standby 1 preempt'), ...wan(2)),
    S('S1'), PC('A', '10.1.0.10', '10.1.0.1'), PC('X', '10.9.1.2', '10.9.1.1')],
  'R1:g0/0/0 S1:g0/1', 'R2:g0/0/0 S1:g0/2', 'S1:fa0/1 A:fa0', 'R1:g0/0/1 X:fa0')
  ping(net, 'A', '10.1.0.1')
  ping(net, 'A', 'X')
  assert.match(show(net, 'R1', 'standby brief'), /110 P Active +local +10\.1\.0\.3 +10\.1\.0\.1/)
  conf(net, 'R1', 'int g0/0/1', 'shutdown')
  assert.match(show(net, 'R2', 'standby brief'), /Active +local/)
  conf(net, 'R2', 'int g0/0/0', 'shutdown')
  ping(net, 'A', '10.1.0.1')
  conf(net, 'R1', 'int g0/0/0', 'shutdown')
  ping(net, 'A', '10.1.0.1', false)
})

test('standard, extended, named and IPv6 access lists', () => {
  const net = build([
    R('R1', ...up('g0/0/0', `10.1.0.1 ${M24}`), ...up('g0/0/1', `10.2.0.1 ${M24}`)), S('S1'),
    PC('A', '10.1.0.2', '10.1.0.1'), PC('B', '10.1.0.3', '10.1.0.1'), SRV('W', '10.2.0.2', '10.2.0.1', { services: ['http', 'ftp'] })],
  'R1:g0/0/0 S1:g0/1', 'S1:fa0/1 A:fa0', 'S1:fa0/2 B:fa0', 'R1:g0/0/1 W:fa0')
  tcp(net, 'A', 'W', 80)
  tcp(net, 'A', 'W', 22, false) // the service is off
  conf(net, 'R1', 'access-list 1 deny host 10.1.0.2', 'access-list 1 permit any', 'int g0/0/1', 'ip access-group 1 out')
  ping(net, 'A', 'W', false)
  ping(net, 'B', 'W')
  conf(net, 'R1', 'int g0/0/1', 'no ip access-group 1 out', 'ip access-list extended WEB', 'deny tcp 10.1.0.0 0.0.0.255 host 10.2.0.2 eq www', '5 permit tcp host 10.1.0.3 any eq 80', 'permit ip any any', 'int g0/0/0', 'ip access-group WEB in')
  tcp(net, 'A', 'W', 80, false)
  tcp(net, 'B', 'W', 80)
  tcp(net, 'A', 'W', 21)
  assert.match(show(net, 'R1', 'access-lists WEB'), / 5 permit tcp host 10\.1\.0\.3 any eq www\n +10 deny/)
  conf(net, 'R1', 'ip access-list extended WEB', 'no 10')
  tcp(net, 'A', 'W', 80)
  // Only replies may come back in.
  conf(net, 'R1', 'int g0/0/0', 'no ip access-group WEB in', 'access-list 101 permit tcp any any established', 'access-list 101 permit icmp any any echo-reply', 'int g0/0/1', 'ip access-group 101 in')
  tcp(net, 'A', 'W', 80)
  ping(net, 'A', 'W')
  ping(net, 'W', 'A', false)
  conf(net, 'R1', 'int g0/0/1', 'ip access-group 150 in') // a missing list filters nothing
  ping(net, 'W', 'A')
})

const natNet = (...cfg) => build([
  R('R1', ...up('g0/0/0', `192.168.1.1 ${M24}`, 'ip nat inside'), ...up('g0/0/1', '50.0.0.1 255.255.255.248', 'ip nat outside'), 'ip route 0.0.0.0 0.0.0.0 50.0.0.2', ...cfg),
  R('ISP', ...up('g0/0/1', '50.0.0.2 255.255.255.248'), ...up('g0/0/0', `60.0.0.1 ${M24}`)), S('S1'),
  PC('A', '192.168.1.10', '192.168.1.1'), PC('B', '192.168.1.11', '192.168.1.1'), SRV('W', '192.168.1.20', '192.168.1.1'), PC('X', '60.0.0.2', '60.0.0.1')],
'R1:g0/0/0 S1:g0/1', 'S1:fa0/1 A:fa0', 'S1:fa0/2 B:fa0', 'S1:fa0/3 W:fa0', 'R1:g0/0/1 ISP:g0/0/1', 'ISP:g0/0/0 X:fa0')

test('NAT: PAT, pools and static translations', () => {
  const none = natNet()
  ping(none, 'A', 'X', false)
  const pat = natNet('access-list 1 permit 192.168.1.0 0.0.0.255', 'ip nat inside source list 1 interface g0/0/1 overload')
  ping(pat, 'A', 'X')
  ping(pat, 'B', 'X')
  ping(pat, 'X', 'A', false)
  pat.exec('A', 'ping 60.0.0.2')
  assert.match(show(pat, 'R1', 'ip nat tr'), /icmp 50\.0\.0\.1:\d+ +192\.168\.1\.10:\d+ +60\.0\.0\.2/)
  const pool = natNet('access-list 1 permit 192.168.1.0 0.0.0.255', 'ip nat pool P 50.0.0.3 50.0.0.3 netmask 255.255.255.248', 'ip nat inside source list 1 pool P')
  pool.exec('A', 'ping 60.0.0.2')
  ping(pool, 'A', 'X')
  assert.match(ping(pool, 'B', 'X', false).detail, /pool/) // one address, no overload
  conf(pool, 'R1', 'no ip nat inside source list 1 pool P', 'ip nat inside source list 1 pool P overload')
  ping(pool, 'A', 'X')
  ping(pool, 'B', 'X')
  const stat = natNet('ip nat inside source static 192.168.1.20 50.0.0.4', 'ip nat inside source static tcp 192.168.1.20 80 50.0.0.1 8080')
  ping(stat, 'X', '50.0.0.4')
  tcp(stat, 'X', '50.0.0.4', 80)
  tcp(stat, 'X', '50.0.0.1', 8080)
  tcp(stat, 'X', '50.0.0.1', 80, false)
  conf(stat, 'R1', 'int g0/0/0', 'no ip nat inside')
  tcp(stat, 'X', '50.0.0.4', 80, false)
})

test('PPP with PAP and CHAP', () => {
  const s = (id, n) => R(id, `hostname ${id}`, ...up('s0/1/0', `10.0.0.${n} 255.255.255.252`))
  const net = build([s('R1', 1), s('R2', 2)], 'R1:s0/1/0 R2:s0/1/0')
  ping(net, 'R1', '10.0.0.2')
  conf(net, 'R1', 'int s0/1/0', 'encapsulation ppp')
  ping(net, 'R1', '10.0.0.2', false)
  conf(net, 'R2', 'int s0/1/0', 'encapsulation ppp', 'ppp authentication chap')
  ping(net, 'R1', '10.0.0.2', false)
  conf(net, 'R2', 'username R1 password secret1')
  conf(net, 'R1', 'username R2 password secret1')
  ping(net, 'R1', '10.0.0.2')
  conf(net, 'R2', 'int s0/1/0', 'ppp authentication pap')
  ping(net, 'R1', '10.0.0.2', false)
  conf(net, 'R1', 'int s0/1/0', 'ppp pap sent-username R1 password secret1')
  ping(net, 'R1', '10.0.0.2')
})

test('GRE tunnel with routing through it', () => {
  const end = (id, n, peer) => R(id, ...up('g0/0/0', `10.${n}.0.1 ${M24}`), ...up('g0/0/1', `50.0.${n}.1 ${M24}`), `ip route 0.0.0.0 0.0.0.0 50.0.${n}.2`, 'int tunnel 0', `ip address 172.16.0.${n} 255.255.255.252`, 'tunnel source g0/0/1', `tunnel destination 50.0.${peer}.1`, `ip route 10.${peer}.0.0 255.255.255.0 172.16.0.${peer}`)
  const net = build([end('R1', 1, 2), end('R2', 2, 1), R('ISP', ...up('g0/0/0', `50.0.1.2 ${M24}`), ...up('g0/0/1', `50.0.2.2 ${M24}`)), PC('A', '10.1.0.2', '10.1.0.1'), PC('B', '10.2.0.2', '10.2.0.1')],
    'R1:g0/0/0 A:fa0', 'R2:g0/0/0 B:fa0', 'R1:g0/0/1 ISP:g0/0/0', 'R2:g0/0/1 ISP:g0/0/1')
  ping(net, 'A', 'B')
  conf(net, 'R2', 'int tunnel 0', 'tunnel destination 50.0.1.9')
  ping(net, 'A', 'B', false)
})

test('layer 3 switch: SVIs, ip routing and routed ports', () => {
  const net = build([L3('M', 'vlan 10', 'vlan 20', 'int g1/0/1', 'sw mo acc', 'sw acc vlan 10', 'int g1/0/2', 'sw mo acc', 'sw acc vlan 20', 'int vlan 10', 'ip add 10.0.10.1 255.255.255.0', 'int vlan 20', 'ip add 10.0.20.1 255.255.255.0'),
    R('R1', ...up('g0/0/0', '10.0.0.1 255.255.255.252'), 'ip route 10.0.0.0 255.255.0.0 10.0.0.2'), PC('A', '10.0.10.2', '10.0.10.1'), PC('B', '10.0.20.2', '10.0.20.1')],
  'M:g1/0/1 A:fa0', 'M:g1/0/2 B:fa0', 'M:g1/0/3 R1:g0/0/0')
  ping(net, 'A', 'B', false)
  conf(net, 'M', 'ip routing')
  ping(net, 'A', 'B')
  net.exec('M', 'conf t')
  net.exec('M', 'int g1/0/3')
  assert.equal(net.exec('M', 'ip address 10.0.0.2 255.255.255.252').ok, false)
  conf(net, 'M', 'int g1/0/3', 'no switchport', 'ip address 10.0.0.2 255.255.255.252')
  ping(net, 'A', '10.0.0.1')
})

test('neighbour discovery, MAC and ARP tables, traceroute', () => {
  const net = build([R('R1', 'hostname R1', ...up('g0/0/0', `10.0.0.1 ${M24}`)), S('S1', 'hostname S1'), PC('A', '10.0.0.2', '10.0.0.1')], 'R1:g0/0/0 S1:g0/1', 'S1:fa0/1 A:fa0')
  assert.match(show(net, 'S1', 'cdp neighbors'), /R1 +Gig 0\/1 +150 +R +ISR4300 +Gig 0\/0\/0/)
  assert.match(show(net, 'S1', 'cdp neighbors detail'), /IP address : 10\.0\.0\.1/)
  assert.match(show(net, 'S1', 'lldp neighbors'), /not enabled/)
  conf(net, 'S1', 'lldp run')
  conf(net, 'R1', 'lldp run')
  assert.match(show(net, 'S1', 'lldp neighbors'), /R1 +Gi0\/1/)
  net.exec('A', 'ping 10.0.0.1')
  assert.match(show(net, 'S1', 'mac address-table'), /DYNAMIC +Fa0\/1/)
  assert.match(show(net, 'R1', 'arp'), /10\.0\.0\.2/)
  assert.match(net.exec('A', 'tracert 10.0.0.1').output, /10\.0\.0\.1[\s\S]*Trace complete/)
})
