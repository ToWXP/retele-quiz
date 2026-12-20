// Robustness: no input may cause an internal exception, and states must survive replay and reload.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNetwork, replay } from '../src/ios/index.js'

const random = (seed) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const TOPOLOGY = {
  devices: [
    { id: 'R1', kind: 'router', startup: ['interface g0/0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'ipv6 address 2001:db8::1/64', 'ipv6 unicast-routing'] },
    { id: 'R2', kind: 'router' }, { id: 'S1', kind: 'switch' }, { id: 'M1', kind: 'l3switch' },
    { id: 'PC', kind: 'pc', config: { ip: '10.0.0.2', mask: '255.255.255.0', gateway: '10.0.0.1' } }, { id: 'SRV', kind: 'server', config: { dhcp: { enabled: true, pools: [] } } },
  ],
  links: [['R1:GigabitEthernet0/0/0', 'S1:GigabitEthernet0/1'], ['R1:GigabitEthernet0/0/1', 'M1:GigabitEthernet1/0/1'], ['R1:Serial0/1/0', 'R2:Serial0/1/0'], ['S1:GigabitEthernet0/2', 'M1:GigabitEthernet1/0/2'], ['S1:FastEthernet0/3', 'M1:GigabitEthernet1/0/3'], ['S1:FastEthernet0/1', 'PC:FastEthernet0'], ['S1:FastEthernet0/2', 'SRV:FastEthernet0'], ['R2:GigabitEthernet0/0/0', 'M1:GigabitEthernet1/0/4']].map(([a, b]) => ({ a, b })),
}
const IFS = ['g0/0/0', 'g0/0/1', 'g0/0/0.10', 's0/1/0', 'g0/1', 'g0/2', 'fa0/1', 'fa0/3', 'g1/0/1', 'g1/0/2', 'g1/0/3', 'vlan 1', 'vlan 10', 'lo0', 'port-channel 1', 'tunnel 0', 'range fa0/1-3', 'range g1/0/1-3']
const IPS = ['10.0.0.1', '10.0.0.2', '10.0.1.1', '172.16.0.1', '192.168.1.1', '10.0.0.0', '0.0.0.0', '224.0.0.5', '255.255.255.255']
const MASKS = ['255.255.255.0', '255.255.255.252', '0.0.0.255', '0.0.0.0', '255.0.0.0']
const V6 = ['2001:db8::1', '2001:db8:1::/64', 'fe80::1', '::/0', '2001:db8::2/64']
const N = ['0', '1', '2', '5', '10', '20', '100', '4096', '99999']
const MODES = ['access', 'trunk', 'active', 'passive', 'on', 'auto', 'desirable', 'dynamic auto']
// I = interface, A = address, M = mask, 6 = IPv6, # = number, ~ = mode word
const LINES = `enable;configure terminal;end;exit;interface I;ip address A M;ip address dhcp;no ip address;no shutdown;shutdown;no switchport;switchport;switchport mode ~;switchport access vlan #;switchport trunk allowed vlan #;switchport trunk native vlan #;channel-group # mode ~;switchport port-security;switchport port-security maximum #;switchport port-security mac-address sticky;spanning-tree vlan # priority #;spanning-tree bpduguard enable;vlan #;name X;no vlan #;vtp domain D;vtp mode client;vtp mode server;encapsulation dot1q #;encapsulation ppp;ppp authentication chap;router ospf #;router eigrp #;router rip;no router ospf #;router-id A;network A M area #;network A M;network A;redistribute ospf # subnets;redistribute eigrp # metric 1000 1 255 1 1500;redistribute connected;default-information originate always;passive-interface default;area # stub;area # range A M;ip ospf # area #;ip ospf cost #;ip ospf hello-interval #;ip route A M A;ip route A M I #;ipv6 unicast-routing;ipv6 address 6;ipv6 address 6 link-local;ipv6 address autoconfig;ipv6 route 6 6;ipv6 ospf # area #;ipv6 router ospf #;ipv6 router eigrp #;ipv6 eigrp #;no shutdown;ip dhcp pool P;default-router A;dns-server A;ip dhcp excluded-address A A;ip helper-address A;ip dhcp snooping;ip dhcp snooping vlan #;ip dhcp snooping trust;standby # ip A;standby # priority #;standby # preempt;standby # track I;access-list # permit A M;access-list # deny tcp any host A eq #;ip access-list extended E;permit ip any any;deny icmp any any;no #;ip access-group E in;ip access-group # out;ip nat inside;ip nat outside;ip nat pool P A A netmask M;ip nat inside source list # interface I overload;ip nat inside source list # pool P;ip nat inside source static A A;tunnel source I;tunnel destination A;ip routing;no ip routing;hostname H;banner motd #x#;line vty 0 #;password x;login;login local;transport input ssh;access-class # in;username u password p;enable secret s;service password-encryption;crypto key generate rsa general-keys modulus 1024;ip domain-name x.y;write;copy running-config startup-config;erase startup-config;reload;yes;clear ip ospf process;ping A;ping 6;traceroute A;telnet A;ssh -l u A;show running-config;show ip route;show ipv6 route;show vlan brief;show interfaces trunk;show spanning-tree;show etherchannel summary;show ip ospf neighbor;show ip ospf interface;show ip eigrp topology;show ip nat translations;show standby brief;show cdp neighbors detail;show mac address-table;show port-security;show ip protocols;show interfaces;show ip interface;show ip dhcp binding;ip dhcp;ip A M A;ipv6 auto;ipconfig /all;ipconfig /renew;dhcp pool P gateway A dns A start A mask M max #;dhcp on;service http off;arp -a;nslookup x;tracert A;?;show ?;ip ?;!power-cycle;confreg 0x2142;reset;`.split(';')

// The submode in which a line makes sense, so that most of them do something.
const CONTEXT = [
  [/^(no )?(ip (address|access-group|nat (in|out)side$|ospf|helper|dhcp snooping trust)|ipv6 (address|ospf|eigrp)|shutdown|switchport|channel|spanning-tree bpdu|encaps|ppp|standby|tunnel)/, ['interface I']],
  [/^(no )?(network|redistribute|router-id|passive|area|default-info)/, ['router ospf 1', 'router eigrp 1', 'router rip']],
  [/^(no )?(default-router|dns-server)/, ['ip dhcp pool P']],
  [/^(no )?(permit|deny)/, ['ip access-list extended E']],
  [/^(no )?(login|transport|password|access-class)/, ['line vty 0 4', 'line con 0']],
  [/^name/, ['vlan 10']],
]

const HOST = /^(ip dhcp$|ip [\d.]+ [\d.]+ [\d.]+$|ipv6 auto|ipconfig|dhcp |service http|arp|nslookup|tracert |ping )/

function line(next, fixed) {
  const pick = (list) => list[Math.floor(next() * list.length)]
  let l = (fixed ?? pick(LINES)).replace(/\bI\b|\bA\b|\bM\b|\b6\b|#(?!x)(?=\s|$)|~/g, (k) => pick({ I: IFS, A: IPS, M: MASKS, 6: V6, '#': N, '~': MODES }[k]))
  const r = fixed ? 1 : next()
  if (r < 0.08) l = 'no ' + l
  else if (r < 0.12) l = 'do ' + l
  else if (r < 0.16) l = l.slice(0, Math.floor(next() * l.length)) // cut short
  else if (r < 0.2) l = l.split(' ').map((w) => w.slice(0, 1 + Math.floor(next() * 5))).join(' ')
  else if (r < 0.22) l = l.split('').reverse().join('')
  else if (r < 0.23) l = ` ${l} | include [(`
  return l
}

for (let seed = 1; seed <= 8; seed++) {
  test(`fuzz ${seed}: no exceptions, same state after replay, configuration survives a reload`, () => {
    const next = random(seed * 7919)
    const net = createNetwork(TOPOLOGY)
    const ids = net.devices.map((d) => d.id)
    let accepted = 0
    for (let i = 0; i < 1500; i++) {
      const id = next() < 0.8 ? ids[Math.floor(next() * 4)] : ids[4 + Math.floor(next() * 2)]
      const host = id === 'PC' || id === 'SRV'
      let l = line(next)
      for (let k = 0; k < 20 && HOST.test(l) !== host; k++) l = line(next)
      if (!host && !net.prompt(id).includes('(') && next() < 0.4) {
        net.exec(id, '!console-reset')
        net.exec(id, 'conf t')
      }
      if (net.prompt(id).includes('(') && /^(show|ping|traceroute|clear|write|copy|erase|telnet|ssh|reload)\b/.test(l)) l = 'do ' + l
      const home = CONTEXT.find(([re]) => re.test(l))
      if (home && !host && next() < 0.7) net.exec(id, line(next, home[1][Math.floor(next() * home[1].length)]))
      accepted += net.exec(id, l).ok
      if (i % 25 === 0) {
        net.linkStatus()
        net.interfacesOf(id)
        net.complete(id, l)
        net.help(id, l)
        net.check({ type: 'ping', from: 'PC', to: 'R1' })
      }
      assert.equal(net.lastError, null, `${id} "${l}": ${net.lastError?.stack}`)
    }
    assert.ok(accepted > 500, `only ${accepted} lines were accepted`)
    const again = replay(TOPOLOGY, net.history)
    for (const d of net.devices) {
      assert.equal(again.runningConfig(d.id), net.runningConfig(d.id))
      assert.equal(again.prompt(d.id), net.prompt(d.id))
    }
    for (const d of net.devices.filter((x) => x.kind !== 'pc' && x.kind !== 'server')) {
      const before = net.runningConfig(d.id)
      const fresh = createNetwork({ ...TOPOLOGY, devices: TOPOLOGY.devices.map((x) => (x.id === d.id ? { ...x, startup: ['ipv6 unicast-routing', ...(x.kind === 'l3switch' ? ['ip routing'] : [])] } : x)) })
      fresh.exec(d.id, '!console-reset')
      const dev = fresh.byId(d.id)
      dev.startup = before
      dev.confreg = '0x2102'
      fresh.exec(d.id, 'reload')
      if (/Save/.test(fresh.prompt(d.id))) fresh.exec(d.id, 'no')
      fresh.exec(d.id, '')
      assert.equal(fresh.runningConfig(d.id), before, `reload ${d.id}`)
      assert.equal(fresh.lastError, null, fresh.lastError?.stack)
    }
  })
}

test('odd inputs', () => {
  const net = createNetwork(TOPOLOGY)
  for (const l of ['', '   ', '?', '\t', 'no', 'do', 'do ', '|', 'show |', 'show run |', 'show run | inc', '!', '"', '\\', 'a'.repeat(5000), 'interface', 'interface range', 'int range fa0/1-', 'ăîșț', '__proto__', 'constructor x', 'ip route 1.1.1.1', null, undefined, 5]) {
    for (const d of net.devices) {
      for (const before of [[], ['en', 'conf t'], ['int g0/1']]) {
        for (const b of before) net.exec(d.id, b)
        const r = net.exec(d.id, l)
        assert.equal(typeof r.output, 'string')
        assert.equal(net.lastError, null, `${d.id} "${l}": ${net.lastError?.stack}`)
      }
    }
  }
})
