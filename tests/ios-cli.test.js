// Command line behaviour: modes, abbreviations, errors, help, logins, saving, show output.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNetwork, replay } from '../src/ios/index.js'
import { validateLab } from '../src/ios/validateLab.js'

const one = (kind = 'router', startup) => createNetwork({ devices: [{ id: 'D', kind, startup }], links: [] })
const run = (net, id, ...lines) => lines.map((l) => {
  const r = net.exec(id, l)
  assert.equal(net.lastError, null, `${l}: ${net.lastError?.stack}`)
  return r
}).pop()
const ok = (net, id, ...lines) => lines.map((l) => {
  const r = run(net, id, l)
  assert.ok(r.ok, `${id} "${l}" -> ${r.output}`)
  return r
}).pop()
const has = (net, id, line) => net.runningConfig(id).split('\n').includes(line)

test('modes and prompts', () => {
  const net = one()
  assert.equal(net.prompt('D'), 'Router>')
  const steps = [['en', 'Router#'], ['conf t', 'Router(config)#'], ['hostname R1', 'R1(config)#'], ['int g0/0/0', 'R1(config-if)#'], ['int g0/0/0.10', 'R1(config-subif)#'], ['int range g0/0/0-1', 'R1(config-if-range)#'],
    ['router ospf 1', 'R1(config-router)#'], ['line vty 0 4', 'R1(config-line)#'], ['ip dhcp pool X', 'R1(dhcp-config)#'], ['ip access-list standard A', 'R1(config-std-nacl)#'], ['ip access-list extended B', 'R1(config-ext-nacl)#'], ['exit', 'R1(config)#'], ['end', 'R1#'], ['disable', 'R1>']]
  for (const [line, prompt] of steps) assert.equal(ok(net, 'D', line).prompt, prompt, line)
})

test('errors look like IOS errors', () => {
  const net = one()
  ok(net, 'D', 'en')
  assert.match(run(net, 'D', 'show ip rout x').output, / {19}\^\n% Invalid input detected at '\^' marker\./)
  assert.match(run(net, 'D', 'show').output, /% Incomplete command/)
  assert.match(run(net, 'D', 'c').output, /% Ambiguous command: {2}"c"/)
  assert.match(run(net, 'D', 'shw').output, /Unknown command/)
  ok(net, 'D', 'conf t')
  assert.equal(run(net, 'D', 'ip address 1.1.1.1 255.0.0.0').ok, false)
  ok(net, 'D', 'int g0/0/0')
  assert.match(run(net, 'D', 'ip address 10.0.0.0 255.255.255.0').output, /Bad mask/)
  assert.match(run(net, 'D', 'ip address 10.0.0.1 255.0.255.0').output, /Bad mask/i)
  assert.equal(run(net, 'D', 'ip address 10.0.0.300 255.255.255.0').ok, false)
  ok(net, 'D', 'ip address 10.0.0.1 255.255.255.0', 'int g0/0/1')
  assert.match(run(net, 'D', 'ip address 10.0.0.2 255.255.255.0').output, /overlaps/)
})

test('abbreviations from the past keys', () => {
  const net = one('switch')
  ok(net, 'D', 'en', 'conf t', 'int range fa0/1-2, gig0/1 - 2', 'sw mo tr', 'sw tr native vlan 99', 'sw tr all vlan 10,20', 'int fa0/3', 'sw mo acc', 'sw acc vlan 10', 'do wr', 'do sh run')
  const cfg = net.runningConfig('D')
  assert.match(cfg, /interface GigabitEthernet0\/2\n switchport trunk native vlan 99\n switchport trunk allowed vlan 10,20\n switchport mode trunk/)
  assert.match(cfg, /interface FastEthernet0\/3\n switchport access vlan 10\n switchport mode access/)
})

test('Tab and ? are driven by the same grammar', () => {
  const net = one()
  assert.equal(net.complete('D', 'ena'), 'enable ')
  ok(net, 'D', 'en')
  assert.equal(net.complete('D', 'sh ip int br'), 'sh ip int brief ')
  assert.match(net.help('D', 'show ip ro'), /route/)
  assert.match(net.help('D', 'conf '), /terminal/)
  ok(net, 'D', 'conf t')
  assert.match(net.help('D', 'ip '), /route .*\n/)
  assert.match(net.help('D', ''), /hostname/)
  assert.match(run(net, 'D', 'ip route ?').output, /A\.B\.C\.D/)
  assert.equal(net.history.some(([, l]) => l.endsWith('?')), false)
})

test('banner with any delimiter, single and multi line', () => {
  const net = one()
  ok(net, 'D', 'en', 'conf t', 'banner motd #ACADNET2025#')
  assert.ok(has(net, 'D', 'banner motd ^CACADNET2025^C'))
  ok(net, 'D', 'banner motd @###Strict interzis!###@')
  assert.ok(has(net, 'D', 'banner motd ^C###Strict interzis!###^C'))
  ok(net, 'D', 'banner motd $', 'linia 1', 'linia 2$')
  assert.match(net.runningConfig('D'), /banner motd \^C\n?linia 1\nlinia 2\^C/)
  ok(net, 'D', 'no banner motd')
  assert.doesNotMatch(net.runningConfig('D'), /banner/)
})

test('passwords protect the console, enable and are encrypted', () => {
  const net = one()
  ok(net, 'D', 'en', 'conf t', 'enable secret class', 'line con 0', 'password cisco', 'login', 'exit', 'service password-encryption', 'end')
  assert.match(net.runningConfig('D'), /enable secret 5 \$1\$mERr\$/)
  assert.ok(has(net, 'D', ' password 7 0822455D0A16'))
  run(net, 'D', 'exit')
  assert.equal(net.prompt('D'), 'Password: ')
  assert.equal(run(net, 'D', 'gresit').prompt, 'Password: ')
  assert.equal(run(net, 'D', 'cisco').prompt, 'Router>')
  assert.equal(run(net, 'D', 'en').prompt, 'Password: ')
  assert.equal(run(net, 'D', 'class').prompt, 'Router#')
})

test('password recovery through ROMMON', () => {
  const net = one('router', ['hostname X', 'enable secret uitata', 'interface g0/0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown'])
  run(net, 'D', 'en')
  assert.equal(net.prompt('D'), 'Password: ')
  assert.match(run(net, 'D', '!power-cycle').prompt, /rommon 1 >/)
  ok(net, 'D', 'confreg 0x2142', 'reset')
  assert.equal(net.prompt('D'), 'Router>')
  ok(net, 'D', 'en', 'copy startup-config running-config', '')
  assert.equal(net.prompt('D'), 'X#')
  ok(net, 'D', 'conf t', 'no enable secret', 'enable secret acadnet2024', 'config-register 0x2102', 'do wr', 'end', 'reload', '')
  assert.equal(net.prompt('D'), 'X>')
  run(net, 'D', 'en')
  assert.equal(run(net, 'D', 'acadnet2024').prompt, 'X#')
})

test('saving, reloading and erasing', () => {
  const net = one()
  ok(net, 'D', 'en', 'conf t', 'hostname A', 'end')
  assert.equal(net.check({ type: 'saved', device: 'D' }).ok, false)
  ok(net, 'D', 'copy run start', '')
  assert.equal(net.check({ type: 'saved', device: 'D' }).ok, true)
  ok(net, 'D', 'conf t', 'hostname B', 'end')
  assert.equal(net.check({ type: 'saved', device: 'D' }).ok, false)
  assert.match(run(net, 'D', 'reload').prompt, /Save\?/)
  ok(net, 'D', 'no', '')
  assert.equal(net.prompt('D'), 'A>')
  ok(net, 'D', 'en', 'erase startup-config', '')
  assert.match(run(net, 'D', 'sh start').output, /not present/)
  ok(net, 'D', 'reload')
  run(net, 'D', 'no')
  run(net, 'D', '')
  assert.equal(net.prompt('D'), 'Router>')
})

test('output filters', () => {
  const net = one('router', ['interface g0/0/0', 'ip address 10.0.0.1 255.255.255.0', 'router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0'])
  ok(net, 'D', 'en')
  assert.equal(run(net, 'D', 'sh run | include ip address 10').output, ' ip address 10.0.0.1 255.255.255.0\n')
  assert.equal(run(net, 'D', 'sh run | section router').output, 'router ospf 1\n network 10.0.0.0 0.0.0.255 area 0\n')
  assert.match(run(net, 'D', 'sh run | begin router').output, /^router ospf 1\n/)
})

test('telnet and ssh between devices', () => {
  const net = createNetwork({
    devices: [{ id: 'R1', kind: 'router', startup: ['hostname R1', 'interface g0/0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'enable secret s'] }, { id: 'PC', kind: 'pc', config: { ip: '10.0.0.2', mask: '255.255.255.0' } }],
    links: [{ a: 'R1:g0/0/0', b: 'PC:FastEthernet0' }],
  })
  assert.equal(run(net, 'PC', 'telnet 10.0.0.1').ok, false)
  ok(net, 'R1', 'en')
  ok(net, 'R1', 's', 'conf t', 'line vty 0 4', 'password p', 'login')
  assert.equal(run(net, 'PC', 'telnet 10.0.0.1').prompt, 'Password: ')
  assert.equal(run(net, 'PC', 'p').prompt, 'R1>')
  run(net, 'PC', 'exit')
  assert.equal(net.prompt('PC'), 'C:\\>')
  assert.equal(run(net, 'PC', 'ssh -l ana 10.0.0.1').ok, false)
  ok(net, 'R1', 'ip domain-name x.ro', 'crypto key generate rsa general-keys modulus 1024', 'username ana privilege 15 secret a', 'line vty 0 4', 'login local', 'transport input ssh')
  assert.equal(run(net, 'PC', 'telnet 10.0.0.1').ok, false)
  run(net, 'PC', 'ssh -l ana 10.0.0.1')
  assert.equal(run(net, 'PC', 'a').prompt, 'R1#')
  ok(net, 'R1', 'access-list 5 permit 10.9.9.9', 'line vty 0 4', 'access-class 5 in')
  run(net, 'PC', 'exit')
  assert.equal(net.check({ type: 'connect', from: 'PC', to: '10.0.0.1', proto: 'tcp', port: 22 }).ok, false)
})

test('crypto keys need a hostname and a domain', () => {
  const net = one()
  ok(net, 'D', 'en', 'conf t')
  assert.match(run(net, 'D', 'crypto key generate rsa').output, /hostname|domain/)
  ok(net, 'D', 'hostname R', 'ip domain-name a.b', 'crypto key generate rsa')
  assert.match(net.prompt('D'), /How many bits/)
  ok(net, 'D', '1024', 'ip ssh version 2')
  assert.match(run(net, 'D', 'do sh ip ssh').output, /SSH Enabled - version 2/)
})

test('config checks combine section with has, matches and lacks', () => {
  const net = createNetwork({
    devices: [{ id: 'R', kind: 'router', startup: ['interface g0/0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'router ospf 1', 'router-id 1.1.1.1', 'ip dhcp pool P', 'network 10.0.0.0 255.255.255.0', 'ip access-list extended A', 'deny tcp any any eq 80', 'permit ip any any', 'line con 0', 'password x', 'login', 'line vty 0 4', 'login local', 'transport input ssh'] },
      { id: 'S', kind: 'switch', startup: ['vlan 10', 'name ELEVI', 'interface range fa0/1-2', 'switchport trunk allowed vlan 10,11,12', 'spanning-tree vlan 10,20 priority 4096'] }],
    links: [],
  })
  const c = (device, section, rest) => net.check({ type: 'config', device, section, ...rest }).ok
  for (const [d, s, yes, re, no] of [
    ['R', 'interface GigabitEthernet0/0/0', 'ip address 10.0.0.1 255.255.255.0', '^ip address 10\\.', 'shutdown'],
    ['R', 'int g0/0/0'.replace('int', 'interface'), 'ip address 10.0.0.1 255.255.255.0', '^ip', 'shutdown'],
    ['R', 'router ospf 1', 'router-id 1.1.1.1', '^router-id', 'passive-interface default'],
    ['R', 'ip dhcp pool P', 'network 10.0.0.0 255.255.255.0', '^network', 'dns-server 1.1.1.1'],
    ['R', 'ip access-list extended A', 'deny tcp any any eq 80', 'eq (80|www)', 'permit icmp any any'],
    ['R', 'line con 0', 'password x', '^login', 'login local'],
    ['R', 'line vty 0 4', 'transport input ssh', '^login local$', 'transport input telnet'],
    ['S', 'vlan 10', 'name ELEVI', '^name', 'shutdown'],
    ['S', 'interface FastEthernet0/1', 'switchport trunk allowed vlan 10-12', 'allowed', 'switchport mode access'],
  ]) {
    assert.ok(c(d, s, { has: yes, matches: re, lacks: no }), `${s}`)
    assert.ok(!c(d, s, { has: no }), `${s} has`)
    assert.ok(!c(d, s, { matches: '^nimic$' }), `${s} matches`)
    assert.ok(!c(d, s, { lacks: yes }), `${s} lacks`)
    assert.ok(!c(d, s, { has: yes, lacks: yes }), `${s} has + lacks`)
  }
  assert.ok(c('S', undefined, { has: 'spanning-tree vlan 20 priority 4096' }))
  assert.ok(!c('R', 'router ospf 9', { has: 'router-id 1.1.1.1' }))
  assert.ok(c('R', 'router ospf 9', { lacks: 'router-id 1.1.1.1' }))
  assert.match(net.check({ type: 'config', device: 'R', has: 'hostname Z' }).detail, /R: lipsește „hostname Z”/)
})

test('recognised but unsimulated commands are kept in the configuration', () => {
  const net = one()
  ok(net, 'D', 'en', 'conf t', 'ntp server 10.0.0.9', 'logging host 10.0.0.8', 'snmp-server community public RO', 'lldp run',
    'crypto isakmp policy 10', 'encryption aes 256', 'hash sha', 'authentication pre-share', 'group 5', 'exit', 'crypto isakmp key K address 1.1.1.1', 'crypto ipsec transform-set TS esp-aes 256 esp-sha-hmac', 'crypto map CM 10 ipsec-isakmp', 'set peer 1.1.1.1', 'set transform-set TS', 'match address 100')
  const cfg = net.runningConfig('D')
  for (const l of ['ntp server 10.0.0.9', 'lldp run', 'crypto isakmp policy 10', ' set peer 1.1.1.1']) assert.ok(cfg.split('\n').includes(l), l)
  ok(net, 'D', 'no ntp server 10.0.0.9', 'no crypto isakmp policy 10')
  assert.doesNotMatch(net.runningConfig('D'), /ntp server|isakmp policy/)
})

test('replay rebuilds the same network', () => {
  const topology = { devices: [{ id: 'S', kind: 'switch' }, { id: 'PC', kind: 'pc', config: { ip: '10.0.0.2', mask: '255.255.255.0' } }], links: [{ a: 'S:fa0/1', b: 'PC:FastEthernet0' }] }
  const net = createNetwork(topology)
  ok(net, 'S', 'en', 'conf t', 'int vlan 1', 'ip add 10.0.0.1 255.255.255.0', 'no sh', 'int fa0/1', 'sw mo acc', 'sw port-sec', 'sw port-sec mac-address sticky', 'end', 'ping 10.0.0.2', 'copy run start', '')
  const again = replay(topology, JSON.parse(JSON.stringify(net.history)))
  assert.equal(again.runningConfig('S'), net.runningConfig('S'))
  assert.equal(again.prompt('S'), net.prompt('S'))
  assert.match(again.runningConfig('S'), /mac-address sticky [0-9a-f.]{14}/)
})

test('validateLab finds broken labs', () => {
  const lab = (over) => ({
    id: 'x', topology: { devices: [{ id: 'R1', kind: 'router' }], links: [] },
    tasks: [{ id: 't1', points: 100, checks: [{ type: 'config', device: 'R1', has: 'hostname R1' }], solution: { R1: ['en', 'conf t', 'hostname R1', 'end'] }, ...over }],
  })
  assert.deepEqual(validateLab(lab()), [])
  assert.match(validateLab(lab({ points: 90 })).join(), /90, nu 100/)
  assert.match(validateLab(lab({ solution: { R1: ['en', 'conf t', 'hostnam R2'] } })).join(), /pică după soluție/)
  assert.match(validateLab(lab({ checks: [{ type: 'config', device: 'R1', has: 'hostname Router' }] })).join(), /deja rezolvată/)
  assert.match(validateLab(lab({ checks: [{ type: 'config', device: 'R9', has: 'x' }] })).join(), /dispozitiv necunoscut/)
  assert.match(validateLab(lab({ solution: { R1: ['en', 'conf t', 'hostname R1', 'blabla x'] } })).join(), /Invalid input/)
})
