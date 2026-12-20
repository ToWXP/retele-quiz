// Exerciții de viteză: fapte scurte, scrise din memorie.
//
// Set: { id, title, description, topic, kind, items: [{ q, accept, note?, unit? }] }
//   kind 'command': accept = comenzi IOS complete; se acceptă și prescurtările (matchCommand).
//   kind 'text': se compară fără majuscule, diacritice și spații în plus; MAC și IPv6 după valoare.
//   unit: unitatea cerută în întrebare; „10 s” este acceptat la fel ca „10”.

import { parseIPv6, parseMac } from './ipcalc.js'

// ---------------------------------------------------------------- comenzi prescurtate

/**
 * Cea mai scurtă formă acceptată pentru fiecare cuvânt cheie IOS folosit mai jos. Este cel puțin
 * lungimea fără ambiguitate din contextul comenzii. Cuvintele care lipsesc sunt argumente
 * (adrese, nume, numere) și trebuie scrise exact.
 */
export const MIN_ABBREVIATION = Object.fromEntries(`
  aaa:aaa access-class:access-c access-group:access-g access-list:access-l access-lists:access-l access:acc
  active:ac address-table:addr address:ad allowed:al area:ar arp:ar attempts:at authentication:au
  auto-cost:auto-c auto-summary:au autoconfig:au binding:bi block-for:bl bpduguard:bpdug brief:br cdp:cd
  channel-group:channel-g chap:ch clear:cl clock:clo community:com configure:conf copy:cop cost:co crypto:cr
  default-gateway:default-g default-information:default-i default-router:def desirable:des detail:det dhcp:dh
  domain-lookup:domain-l domain-name:domain-n domain:dom eigrp:ei enable:en encapsulation:enc erase:er
  etherchannel:etherc ethernet:e excluded-address:ex exec-timeout:exec-t extended:ex fastethernet:f generate:ge
  gigabitethernet:g helper-address:he host:ho hostname:ho in:in input:in inside:ins inspection:ins interface:int
  interfaces:int ip:ip ipv6:ipv key:k line:lin link-local:li list:li lldp:ll local:lo logging:logg login:logi
  lookup:loo loopback:lo mac-address-table:mac- mac-address:mac mac:ma maximum:max memory:me min-length:min
  mode:mo name:na nat:nat native:na neighbor:ne neighbors:ne network:ne new-model:new no:no nonegotiate:non
  ntp:nt originate:o ospf:os overload:ov passive-interface:pas password-encryption:pas passwords:pas permit:per
  pool:po port-channel:po port-security:port-s portfast:portf ppp:pp preempt:pre primary:pri priority:prio
  process:pro protocols:prot range:ra rapid-pvst:r rate:ra reference-bandwidth:ref reload:rel restrict:r ro:ro
  root:ro route:ro router-id:router-i router:router routing:routi rsa:rs run:ru running-config:ru secret:sec
  security:secu serial:s server:se service:ser show:sh shutdown:shut snmp-server:sn snooping:sn source:so
  spanning-tree:sp ssh:ss standby:stan startup-config:st static:sta sticky:st summary:su switchport:sw terminal:t
  topology:to translations:tr transport:tr trunk:tr trust:tr tunnel:tu unicast-routing:uni username:us
  variance:var version:ver violation:vi vlan:vl voice:vo vty:vt within:wi write:wr
`.trim().split(/\s+/).map(entry => entry.split(':')))

const INTERFACES = ['gigabitethernet', 'fastethernet', 'ethernet', 'serial', 'loopback', 'tunnel', 'port-channel', 'vlan']

function commandTokens(text) {
  return String(text ?? '').trim().toLowerCase()
    .replace(/^do\s+/, '')
    .replace(/\s*,\s*/g, ',').replace(/(\d)\s*-\s*(\d)/g, '$1-$2')
    .split(/\s+/).filter(Boolean)
    .flatMap(token => {
      // „g0/1” și „GigabitEthernet 0/1” sunt aceeași interfață.
      const match = /^([a-z][a-z-]*)(\d[\d/.,-]*)$/.exec(token)
      return match && INTERFACES.some(name => isAbbreviation(match[1], name)) ? [match[1], match[2]] : [token]
    })
}

const isAbbreviation = (word, full) => full.startsWith(word) && word.length >= (MIN_ABBREVIATION[full] ?? full).length

/** Compară o comandă scrisă (eventual prescurtată) cu forma completă, cuvânt cu cuvânt. */
export function matchCommand(input, full) {
  const typed = commandTokens(input)
  const wanted = commandTokens(full)
  return typed.length === wanted.length && typed.every((word, i) => isAbbreviation(word, wanted[i]))
}

// ---------------------------------------------------------------- verificare

const UNITS = {
  s: ['s', 'sec', 'secunda', 'secunde'],
  min: ['m', 'min', 'minut', 'minute'],
  h: ['h', 'ore', 'ora'],
  ms: ['ms', 'milisecunde'],
  'biți': ['b', 'bit', 'biti', 'bits'],
  MHz: ['mhz'],
  GHz: ['ghz'],
  W: ['w', 'wati'],
  '%': ['%'],
}

const normalize = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .trim().toLowerCase().replace(/\s+/g, ' ')

function matchText(input, answer, unit) {
  let typed = normalize(input)
  const number = unit && /^([\d.,]+)(?: ?de)? ?([a-z%]+)$/.exec(typed)
  if (number && UNITS[unit].includes(number[2])) typed = number[1]
  if (!typed) return false
  if (typed === normalize(answer)) return true
  if (/^\d+,\d+$/.test(typed) && typed.replace(',', '.') === answer) return true
  const mac = parseMac(answer)
  if (mac !== null) return parseMac(typed) === mac
  const ip = parseIPv6(answer)
  return ip !== null && parseIPv6(typed) === ip
}

export function checkDrillItem(drill, item, input) {
  return item.accept.some(answer =>
    (drill.kind === 'command' ? matchCommand(input, answer) : matchText(input, answer, item.unit)))
}

// ---------------------------------------------------------------- date

/** Construiește item-uri din [întrebare, răspuns | [răspunsuri], notă?]. */
const items = (rows, extra = {}) => rows.map(([q, accept, note]) => ({
  q, accept: [accept].flat().map(String), ...(note && { note }), ...extra,
}))

const ports = [
  ['FTP, conexiunea de date (mod activ)', 20], ['FTP, conexiunea de control', 21], ['SSH', 22, 'SCP și SFTP folosesc tot portul 22.'],
  ['Telnet', 23], ['SMTP între servere de mail', 25], ['TACACS+', 49, 'TCP; criptează tot corpul pachetului.'],
  ['DNS', 53, 'UDP pentru interogări obișnuite, TCP pentru transferuri de zonă și răspunsuri mari.'],
  ['DHCPv4, portul serverului', 67], ['DHCPv4, portul clientului', 68], ['TFTP', 69, 'UDP.'], ['HTTP', 80], ['Kerberos', 88],
  ['POP3', 110], ['NTP', 123, 'UDP.'], ['IMAP', 143], ['SNMP, interogări către agent', 161, 'UDP.'],
  ['SNMP trap', 162, 'UDP, de la agent către manager.'], ['BGP', 179, 'TCP.'], ['LDAP', 389], ['HTTPS', 443],
  ['SMB direct peste TCP', 445], ['IKE (ISAKMP)', 500, 'UDP.'], ['Syslog', 514, 'UDP.'], ['RIP v1/v2', 520, 'UDP.'], ['RIPng', 521, 'UDP.'],
  ['DHCPv6, portul clientului', 546], ['DHCPv6, portul serverului', 547], ['SMTP, trimiterea mesajelor de către client (submission, STARTTLS)', 587],
  ['LDAPS', 636], ['IMAPS', 993], ['POP3S', 995], ['RADIUS, autentificare și autorizare (portul standard IETF)', 1812, 'Varianta veche: 1645.'],
  ['RADIUS, accounting (portul standard IETF)', 1813, 'Varianta veche: 1646.'], ['HSRP pentru IPv4', 1985, 'UDP.'], ['RDP', 3389],
  ['IPsec NAT-Traversal', 4500, 'UDP.'], ['CAPWAP, control', 5246, 'UDP, criptat cu DTLS.'], ['CAPWAP, date', 5247, 'UDP.'], ['L2TP', 1701, 'UDP.'],
  ['SIP necriptat', 5060],
].map(([name, port, note]) => [`Ce port folosește implicit: ${name}?`, port, note])

const portsReverse = [
  [21, 'FTP'], [22, ['SSH', 'SCP', 'SFTP']], [23, 'Telnet'], [25, 'SMTP'], [53, 'DNS'], [69, 'TFTP'], [80, 'HTTP'], [110, ['POP3', 'POP']],
  [123, 'NTP'], [143, ['IMAP', 'IMAP4']], [161, 'SNMP'], [179, 'BGP'], [389, 'LDAP'], [443, 'HTTPS'], [514, 'Syslog'], [3389, 'RDP'],
].map(([port, name]) => [`Ce protocol folosește portul ${port}?`, name])

const numbers = [
  ...[['ICMP', 1], ['IGMP', 2], ['TCP', 6], ['UDP', 17], ['GRE', 47], ['ESP', 50], ['AH', 51], ['ICMPv6', 58], ['EIGRP', 88], ['OSPF', 89], ['VRRP', 112]]
    .map(([name, number]) => [`Numărul de protocol IP pentru ${name}`, number]),
  ...[['IPv4', '0800'], ['ARP', '0806'], ['IPv6', '86DD'], ['802.1Q (TPID)', '8100'], ['MPLS unicast', '8847'], ['802.1X (EAPOL)', '888E'], ['LLDP', '88CC']]
    .map(([name, type]) => [`EtherType (hexazecimal) pentru ${name}`, [`0x${type}`, type]]),
]

const distances = [
  ['rută direct conectată', 0], ['rută statică', 1], ['rută sumarizată EIGRP', 5], ['eBGP', 20], ['EIGRP intern', 90], ['OSPF', 110], ['IS-IS', 115],
  ['RIP', 120], ['EIGRP extern', 170], ['iBGP', 200], ['rută implicită primită prin DHCP', 254], ['rută neutilizabilă (nu intră în tabelă)', 255],
].map(([name, distance]) => [`Distanța administrativă: ${name}`, distance])

const multicast = [
  ['Toate stațiile IPv4 din segment', '224.0.0.1'], ['Toate routerele IPv4 din segment', '224.0.0.2'], ['Toate routerele OSPFv2', '224.0.0.5'],
  ['Routerele DR și BDR OSPFv2', '224.0.0.6'], ['RIPv2', '224.0.0.9'], ['EIGRP pentru IPv4', '224.0.0.10'], ['VRRP pentru IPv4', '224.0.0.18'],
  ['HSRP versiunea 1', '224.0.0.2'], ['HSRP versiunea 2 (IPv4)', '224.0.0.102', 'Și GLBP folosește aceeași adresă.'],
  ['Toate nodurile IPv6 din segment', 'ff02::1'], ['Toate routerele IPv6 din segment', 'ff02::2'], ['Toate routerele OSPFv3', 'ff02::5'],
  ['Routerele DR și BDR OSPFv3', 'ff02::6'], ['RIPng', 'ff02::9'], ['EIGRP pentru IPv6', 'ff02::a'],
  ['Servere și agenți relay DHCPv6 din segment', 'ff02::1:2'],
].map(([name, address, note]) => [`Adresa multicast: ${name}`, address, note]).concat([
  ['Adresa MAC destinație a cadrelor BPDU STP (IEEE)', '0180.c200.0000'],
  ['Adresa MAC multicast pentru CDP, VTP și DTP', '0100.0ccc.cccc'],
  ['Adresa MAC multicast pentru BPDU PVST+', '0100.0ccc.cccd'],
  ['Adresa MAC broadcast', 'ffff.ffff.ffff'],
  ['Primii 24 de biți ai MAC-ului pentru multicast IPv4 (aa:bb:cc)', ['01:00:5e', '01-00-5e', '0100.5e', '01005e']],
  ['Primii 16 biți ai MAC-ului pentru multicast IPv6 (aa:bb)', ['33:33', '33-33', '3333']],
])

const timers = [
  ...items([
    ['STP: hello', 2], ['STP: forward delay', 15], ['STP: max age', 20],
    ['STP clasic: timpul maxim de la căderea unei legături indirecte până la forwarding', 50, 'max age 20 + listening 15 + learning 15.'],
    ['RSTP: după cât timp fără BPDU-uri se consideră pierdut vecinul', 6, '3 intervale hello.'],
    ['OSPF hello pe Ethernet și point-to-point', 10], ['OSPF dead pe Ethernet și point-to-point', 40, '4 x hello.'],
    ['OSPF hello pe NBMA', 30], ['OSPF dead pe NBMA', 120],
    ['EIGRP hello pe Ethernet', 5], ['EIGRP hold pe Ethernet', 15, '3 x hello.'],
    ['HSRP hello', 3], ['HSRP hold', 10], ['VRRP: intervalul de anunț', 1], ['GLBP hello', 3],
    ['RIP update', 30], ['RIP invalid', 180], ['RIP flush (Cisco)', 240],
    ['CDP: intervalul de trimitere', 60], ['CDP holdtime', 180], ['LLDP: intervalul de trimitere', 30], ['LLDP holdtime', 120],
    ['Tabela MAC: aging time', 300], ['LACP: intervalul rapid', 1], ['LACP: intervalul lent', 30],
    ['errdisable recovery: intervalul implicit', 300], ['BGP keepalive (Cisco)', 60], ['BGP hold (Cisco)', 180], ['HDLC Cisco: keepalive', 10],
  ].map(([q, ...rest]) => [`${q} (secunde)`, ...rest]), { unit: 's' }),
  ...items([
    ['Cache-ul ARP pe un router Cisco (ore)', 4], ['DHCP pe IOS: durata implicită a închirierii (ore)', 24],
  ], { unit: 'h' }),
  ...items([
    ['exec-timeout implicit pe liniile IOS (minute)', 10], ['OSPF: LSA refresh (minute)', 30], ['OSPF: MaxAge al unui LSA (minute)', 60],
  ], { unit: 'min' }),
]

const ospf = [
  ['Ce tip de LSA: Router LSA, generat de fiecare router', 1], ['Ce tip de LSA: Network LSA, generat de DR', 2],
  ['Ce tip de LSA: Summary, generat de ABR pentru rețelele din alte arii', 3], ['Ce tip de LSA: ASBR Summary, arată drumul către ASBR', 4],
  ['Ce tip de LSA: AS External, generat de ASBR', 5], ['Ce tip de LSA: rute externe într-o arie NSSA', 7],
  ['OSPFv3: ce tip de LSA este Link LSA', 8], ['OSPFv3: ce tip de LSA este Intra-Area Prefix', 9],
  ['Ce tip de pachet OSPF: Hello', 1], ['Ce tip de pachet OSPF: DBD', 2], ['Ce tip de pachet OSPF: LSR', 3], ['Ce tip de pachet OSPF: LSU', 4],
  ['Ce tip de pachet OSPF: LSAck', 5],
  ['Codul din tabela de rutare: rută din altă arie', ['O IA', 'IA']], ['Codul din tabela de rutare: rută externă de tip implicit', ['O E2', 'E2'], 'E2 păstrează doar costul extern; E1 adaugă și costul intern.'],
  ['Codul din tabela de rutare: rută externă NSSA de tip 2', ['O N2', 'N2']],
  ['Starea finală a adiacenței cu DR', 'Full'], ['Starea normală între două routere DROTHER', ['2-Way', '2way', 'two-way', '2 way']],
  ['Prioritatea OSPF implicită a unei interfețe', 1], ['Prioritatea cu care routerul nu poate deveni DR', 0],
  ['Metrica implicită a rutelor redistribuite în OSPF (nu din BGP)', 20], ['Numărul ariei backbone', [0, '0.0.0.0']],
  ['Câte adiacențe Full sunt între 5 routere pe Ethernet (DR + BDR)', 7, '2n - 3 = 7: DR cu toate celelalte 4, BDR cu cele 3 DROTHER.'],
]

const LAYERS = { 1: ['fizic', 'physical'], 2: ['legătură de date', 'legătura de date', 'data link'], 3: ['rețea', 'network'], 4: ['transport'], 5: ['sesiune', 'session'], 6: ['prezentare', 'presentation'], 7: ['aplicație', 'application'] }
const osi = [
  ['Hub', 1], ['Repeater', 1], ['Conectorul RJ-45', 1], ['Codificarea biților în semnale', 1], ['Switch (clasic, fără rutare)', 2], ['Adresa MAC', 2],
  ['Cadru (frame)', 2], ['Subnivelul LLC', 2], ['802.1Q', 2], ['STP', 2], ['PPP', 2], ['FCS / CRC din Ethernet', 2], ['Router', 3], ['Adresa IP', 3],
  ['ICMP', 3], ['Pachet (packet)', 3], ['Alegerea celui mai bun drum', 3], ['TCP', 4], ['UDP', 4], ['Numere de port', 4], ['Segment', 4],
  ['Controlul fluxului prin fereastră (window)', 4], ['Deschiderea și închiderea dialogului dintre aplicații', 5], ['Formatarea, comprimarea și criptarea datelor', 6],
  ['JPEG și ASCII', 6], ['HTTP', 7], ['DNS', 7], ['SMTP', 7], ['DHCP', 7], ['SNMP', 7],
].map(([name, layer]) => [`La ce nivel OSI (număr): ${name}`, [layer, ...LAYERS[layer]]])

const wifi = [
  ...items([
    ['802.11a: banda (GHz)', 5], ['802.11b: banda (GHz)', '2.4'], ['802.11g: banda (GHz)', '2.4'], ['802.11ac: banda (GHz)', 5], ['802.11ad: banda (GHz)', 60],
  ], { unit: 'GHz' }),
  ...items([
    ['802.11a: viteza maximă (Mbps)', 54], ['802.11b: viteza maximă (Mbps)', 11], ['802.11g: viteza maximă (Mbps)', 54], ['802.11n: viteza maximă teoretică (Mbps)', 600],
    ['Ce număr Wi-Fi are 802.11n', [4, 'Wi-Fi 4', 'wifi 4']], ['Ce număr Wi-Fi are 802.11ac', [5, 'Wi-Fi 5', 'wifi 5']],
    ['Ce număr Wi-Fi are 802.11ax', [6, 'Wi-Fi 6', 'wifi 6']], ['Ce număr Wi-Fi are 802.11be', [7, 'Wi-Fi 7', 'wifi 7']],
    ['Primul standard 802.11 cu MIMO', ['802.11n', 'n']], ['Standardul 802.11 care stă la baza WPA2', ['802.11i', 'i']],
    ['Standardul 802.11 pentru roaming rapid', ['802.11r', 'r']], ['Standardul 802.11 pentru QoS', ['802.11e', 'e']],
    ['Cele 3 canale care nu se suprapun în 2.4 GHz (cu virgulă)', ['1,6,11', '1, 6, 11', '1 6 11']],
    ['Metoda de acces la mediu în WLAN', 'CSMA/CA'], ['Algoritmul de criptare folosit de WEP', 'RC4'], ['Protocolul de criptare introdus de WPA', 'TKIP'],
    ['Algoritmul de criptare folosit de WPA2', ['AES', 'AES-CCMP', 'CCMP']], ['Metoda WPA3-Personal care înlocuiește PSK', 'SAE', 'Simultaneous Authentication of Equals.'],
    ['Adresa MAC a unui AP care identifică BSS-ul', 'BSSID'], ['Protocolul dintre un AP lightweight și WLC', 'CAPWAP'],
  ]),
  ...items([['Lățimea de bază a unui canal 802.11 OFDM (MHz)', 20]], { unit: 'MHz' }),
]

const ieee = [
  ['Trunking, etichetarea VLAN', '802.1Q'], ['STP original', '802.1D'], ['RSTP', '802.1w'], ['MSTP', '802.1s'], ['Controlul accesului pe port', '802.1X'],
  ['Prioritate CoS în eticheta de VLAN', '802.1p'], ['LLDP', '802.1AB'], ['LACP (oricare dintre cele două standarde)', ['802.3ad', '802.1AX']],
  ['Subnivelul LLC', '802.2'], ['Ethernet', '802.3'], ['Fast Ethernet', '802.3u'], ['Gigabit Ethernet pe UTP (1000BASE-T)', '802.3ab'],
  ['10 Gigabit Ethernet pe cupru (10GBASE-T)', '802.3an'], ['PoE, 15,4 W', '802.3af'], ['PoE+, 30 W', '802.3at'], ['WLAN', '802.11'], ['WPAN, Bluetooth', '802.15.1', 'Familia WPAN este 802.15.'],
].map(([name, standard, note]) => [`Standardul IEEE pentru: ${name}`, [standard].flat().flatMap(s => [s, `IEEE ${s}`]), note])

const qos = [
  ...items([
    ['EF', 46, 'Voce.'], ['CS0 (Best Effort)', 0], ['CS1', 8], ['CS2', 16], ['CS3', 24], ['CS4', 32], ['CS5', 40], ['CS6', 48], ['CS7', 56],
    ...[1, 2, 3, 4].flatMap(x => [1, 2, 3].map(y => [`AF${x}${y}`, 8 * x + 2 * y, `AFxy = 8x + 2y = ${8 * x} + ${2 * y}.`])),
  ].map(([name, ...rest]) => [`Valoarea DSCP (zecimal): ${name}`, ...rest])),
  ...items([
    ['Câți biți are câmpul DSCP', 6], ['Câți biți are IP Precedence', 3], ['Câți biți are CoS (802.1p)', 3], ['Câți biți are ECN', 2],
  ], { unit: 'biți' }),
  ...items([['Valoarea CoS recomandată pentru voce', 5]]),
  ...items([['Voce: întârzierea maximă recomandată într-un sens (ms)', 150], ['Voce: jitter maxim recomandat (ms)', 30]], { unit: 'ms' }),
  ...items([['Voce: pierderea maximă recomandată (%)', 1]], { unit: '%' }),
]

const crypto = [
  ...items([
    ['MD5: lungimea rezumatului', 128], ['SHA-1: lungimea rezumatului', 160], ['SHA-256: lungimea rezumatului', 256], ['SHA-512: lungimea rezumatului', 512],
    ['DES: lungimea efectivă a cheii', 56], ['DES: dimensiunea blocului', 64], ['3DES: lungimea totală a celor 3 chei', 168, 'Puterea efectivă este de circa 112 biți.'],
    ['AES: dimensiunea blocului', 128], ['AES: cea mai mică lungime de cheie', 128], ['AES: cea mai mare lungime de cheie', 256], ['SEAL: lungimea cheii', 160],
    ['WEP: lungimea vectorului de inițializare (IV)', 24], ['Diffie-Hellman grupul 1', 768], ['Diffie-Hellman grupul 2', 1024], ['Diffie-Hellman grupul 5', 1536],
    ['Diffie-Hellman grupul 14', 2048], ['Diffie-Hellman grupul 19 (curbă eliptică)', 256], ['SSH versiunea 2 pe IOS: cheia RSA minimă', 768],
  ].map(([q, ...rest]) => [`${q} (biți)`, ...rest]), { unit: 'biți' }),
  ...items([
    ['Tipul de parolă IOS: MD5 (enable secret clasic)', 5], ['Tipul de parolă IOS: cifrul Vigenère de la service password-encryption', 7],
    ['Tipul de parolă IOS: PBKDF2 cu SHA-256', 8], ['Tipul de parolă IOS: scrypt', 9],
    ['Protocolul IPsec care oferă doar autentificare și integritate, fără criptare', ['AH', 'Authentication Header']],
    ['Protocolul IPsec care oferă și criptare', ['ESP', 'Encapsulating Security Payload']],
    ['RSA este simetric sau asimetric?', 'asimetric'], ['AES este simetric sau asimetric?', 'simetric'],
    ['Varianta de hash cu cheie secretă, care adaugă autentificarea originii', 'HMAC'],
  ]),
]

const commandsBase = [
  ['intră în modul privilegiat', 'enable'], ['intră în configurarea globală', 'configure terminal'], ['setează numele R1', 'hostname R1'],
  ['setează parola criptată „cisco” pentru modul privilegiat', 'enable secret cisco'], ['criptează toate parolele în clar din configurație', 'service password-encryption'],
  ['oprește căutarea DNS pentru comenzile greșite', ['no ip domain-lookup', 'no ip domain lookup']],
  ['salvează configurația curentă', ['copy running-config startup-config', 'write', 'write memory']],
  ['șterge configurația de pornire', ['erase startup-config', 'write erase']], ['repornește dispozitivul', 'reload'],
  ['arată configurația curentă', 'show running-config'], ['arată configurația de pornire', 'show startup-config'],
  ['arată pe scurt interfețele, adresele IPv4 și starea lor', 'show ip interface brief'], ['arată pe scurt interfețele și adresele IPv6', 'show ipv6 interface brief'],
  ['arată versiunea IOS, uptime-ul și registrul de configurare', 'show version'], ['intră în configurarea interfeței GigabitEthernet0/1', 'interface GigabitEthernet0/1'],
  ['configurează simultan interfețele FastEthernet0/1 - 24', 'interface range FastEthernet0/1-24'], ['pornește o interfață', 'no shutdown'],
  ['pune pe interfață adresa 10.0.0.1/24', 'ip address 10.0.0.1 255.255.255.0'], ['obține adresa IPv4 a interfeței prin DHCP', 'ip address dhcp'],
  ['pune pe interfață adresa 2001:db8:1::1/64', 'ipv6 address 2001:db8:1::1/64'], ['pune pe interfață adresa link-local fe80::1', 'ipv6 address fe80::1 link-local'],
  ['obține adresa IPv6 a interfeței prin SLAAC', 'ipv6 address autoconfig'], ['setează pe un switch gateway-ul 192.168.1.1', 'ip default-gateway 192.168.1.1'],
  ['setează clock rate 64000 pe capătul DCE', 'clock rate 64000'], ['arată vecinii CDP, pe scurt', 'show cdp neighbors'],
  ['arată vecinii CDP cu adresele IP', 'show cdp neighbors detail'], ['oprește CDP pe tot dispozitivul', 'no cdp run'], ['pornește LLDP pe tot dispozitivul', 'lldp run'],
]

const commandsSwitching = [
  ['creează VLAN 10', 'vlan 10'], ['dă numele ELEVI VLAN-ului curent', 'name ELEVI'], ['arată pe scurt VLAN-urile și porturile lor', 'show vlan brief'],
  ['pune portul în mod access', 'switchport mode access'], ['pune portul în VLAN 10', 'switchport access vlan 10'], ['setează VLAN-ul de voce 20', 'switchport voice vlan 20'],
  ['pune portul în mod trunk', 'switchport mode trunk'], ['setează VLAN-ul nativ 99 pe trunk', 'switchport trunk native vlan 99'],
  ['permite pe trunk doar VLAN-urile 10 și 20', 'switchport trunk allowed vlan 10,20'], ['oprește negocierea DTP', 'switchport nonegotiate'],
  ['arată porturile trunk', 'show interfaces trunk'], ['arată tabela MAC', ['show mac address-table', 'show mac-address-table']],
  ['asociază subinterfața cu VLAN 10', 'encapsulation dot1Q 10'], ['pornește rutarea IPv4 pe un switch de nivel 3', 'ip routing'],
  ['transformă portul unui switch de nivel 3 în port rutat', 'no switchport'], ['activează Rapid PVST+', 'spanning-tree mode rapid-pvst'],
  ['face switch-ul root principal în VLAN 10 (macro)', 'spanning-tree vlan 10 root primary'], ['setează prioritatea STP 4096 în VLAN 10', 'spanning-tree vlan 10 priority 4096'],
  ['activează PortFast pe port', 'spanning-tree portfast'], ['activează BPDU Guard pe port', 'spanning-tree bpduguard enable'], ['arată starea STP', 'show spanning-tree'],
  ['pune portul în EtherChannel 1, LACP activ', 'channel-group 1 mode active'], ['pune portul în EtherChannel 1, PAgP desirable', 'channel-group 1 mode desirable'],
  ['arată pe scurt grupurile EtherChannel', 'show etherchannel summary'], ['activează port security', 'switchport port-security'],
  ['permite cel mult 2 adrese MAC pe port', 'switchport port-security maximum 2'], ['învață MAC-urile și le pune în configurație', 'switchport port-security mac-address sticky'],
  ['la violare aruncă traficul și numără, fără să închidă portul', 'switchport port-security violation restrict'], ['pornește global DHCP snooping', 'ip dhcp snooping'],
  ['marchează portul ca de încredere pentru DHCP snooping', 'ip dhcp snooping trust'], ['activează DAI în VLAN 10', 'ip arp inspection vlan 10'],
  ['marchează portul ca de încredere pentru DAI', 'ip arp inspection trust'],
]

const commandsRouting = [
  ['arată tabela de rutare IPv4', 'show ip route'], ['arată tabela de rutare IPv6', 'show ipv6 route'], ['pornește rutarea IPv6', 'ipv6 unicast-routing'],
  ['adaugă o rută implicită IPv4 prin 10.0.0.2', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2'], ['adaugă o rută implicită IPv6 prin 2001:db8::1', 'ipv6 route ::/0 2001:db8::1'],
  ['adaugă o rută statică spre 172.16.5.0/24 prin 10.0.0.2', 'ip route 172.16.5.0 255.255.255.0 10.0.0.2'],
  ['pornește procesul OSPF 1', 'router ospf 1'], ['setează router ID-ul 1.1.1.1 în OSPF', 'router-id 1.1.1.1'],
  ['anunță 192.168.1.0/24 în aria 0 (din procesul OSPF)', 'network 192.168.1.0 0.0.0.255 area 0'], ['activează OSPF 1, aria 0, direct pe interfață', 'ip ospf 1 area 0'],
  ['nu mai trimite mesaje de rutare pe GigabitEthernet0/0', 'passive-interface GigabitEthernet0/0'], ['distribuie ruta implicită în OSPF', 'default-information originate'],
  ['setează referința de cost OSPF la 1000 Mbps', 'auto-cost reference-bandwidth 1000'], ['setează costul OSPF 10 pe interfață', 'ip ospf cost 10'],
  ['setează prioritatea OSPF 255 pe interfață', 'ip ospf priority 255'], ['arată vecinii OSPF', 'show ip ospf neighbor'], ['repornește procesele OSPF', 'clear ip ospf process'],
  ['arată protocoalele de rutare active și setările lor', 'show ip protocols'], ['pornește EIGRP cu AS 100', 'router eigrp 100'],
  ['oprește sumarizarea automată', 'no auto-summary'], ['arată tabela de topologie EIGRP', 'show ip eigrp topology'], ['arată vecinii EIGRP', 'show ip eigrp neighbors'],
  ['permite EIGRP echilibrare cu rute de până la 2 ori FD', 'variance 2'], ['setează adresa virtuală HSRP 192.168.1.254, grupul 1', 'standby 1 ip 192.168.1.254'],
  ['setează prioritatea HSRP 150, grupul 1', 'standby 1 priority 150'], ['activează preluarea rolului activ, grupul 1', 'standby 1 preempt'],
  ['trece la HSRP versiunea 2', 'standby version 2'], ['arată pe scurt starea HSRP', 'show standby brief'],
]

const commandsServices = [
  ['exclude din DHCP adresele 192.168.1.1 - 192.168.1.10', 'ip dhcp excluded-address 192.168.1.1 192.168.1.10'], ['creează pool-ul DHCP cu numele LAN', 'ip dhcp pool LAN'],
  ['dă clienților DHCP gateway-ul 192.168.1.1', 'default-router 192.168.1.1'], ['trimite cererile DHCP către serverul 10.0.0.5', 'ip helper-address 10.0.0.5'],
  ['arată adresele închiriate prin DHCP', 'show ip dhcp binding'], ['creează ACL-ul standard 10 care permite 192.168.1.0/24', 'access-list 10 permit 192.168.1.0 0.0.0.255'],
  ['creează ACL-ul extins cu numele FILTRU', 'ip access-list extended FILTRU'], ['aplică ACL-ul 100 pe interfață, la intrare', 'ip access-group 100 in'],
  ['aplică ACL-ul 10 pe liniile vty, la intrare', 'access-class 10 in'], ['arată toate ACL-urile și numărul de potriviri', 'show access-lists'],
  ['marchează interfața ca fiind în interior pentru NAT', 'ip nat inside'],
  ['configurează PAT pentru ACL 1 pe interfața GigabitEthernet0/1', 'ip nat inside source list 1 interface GigabitEthernet0/1 overload'],
  ['traduce static (NAT) 192.168.1.10 în 203.0.113.5', 'ip nat inside source static 192.168.1.10 203.0.113.5'], ['arată translatările NAT', 'show ip nat translations'],
  ['setează domeniul acadnet.ro', ['ip domain-name acadnet.ro', 'ip domain name acadnet.ro']], ['generează cheile RSA pentru SSH', 'crypto key generate rsa'],
  ['permite doar SSH versiunea 2', 'ip ssh version 2'], ['creează utilizatorul admin cu parola criptată „retele”', 'username admin secret retele'],
  ['intră pe liniile vty de la 0 la 4', 'line vty 0 4'], ['permite doar SSH pe liniile vty', 'transport input ssh'], ['autentifică pe linii cu utilizatorii locali', 'login local'],
  ['închide sesiunile inactive după 5 minute (și 0 secunde)', 'exec-timeout 5 0'], ['cere parole de minimum 10 caractere', 'security passwords min-length 10'],
  ['blochează login-ul 120 s după 3 eșecuri în 60 s', 'login block-for 120 attempts 3 within 60'], ['activează AAA', 'aaa new-model'],
  ['trimite syslog către 10.0.0.9', ['logging host 10.0.0.9', 'logging 10.0.0.9']], ['sincronizează ceasul cu serverul NTP 10.0.0.1', 'ntp server 10.0.0.1'],
  ['setează comunitatea SNMP „public”, doar citire', 'snmp-server community public ro'], ['trece interfața serială pe PPP', 'encapsulation ppp'],
  ['cere autentificare CHAP pe PPP', 'ppp authentication chap'],
]

const commands = rows => items(rows.map(([what, ...rest]) => [`Comanda care ${what}`, ...rest]))

export const drills = [
  { id: 'ports', title: 'Porturi', topic: 'm1-transport', kind: 'text', description: 'De la protocol la port și invers.', items: items([...ports, ...portsReverse]) },
  { id: 'protocol-numbers', title: 'Numere de protocol și EtherType', topic: 'm1-modele', kind: 'text', description: 'Câmpul Protocol din IPv4 și tipul din cadrul Ethernet.', items: items(numbers) },
  { id: 'osi', title: 'Niveluri OSI', topic: 'm1-modele', kind: 'text', description: 'La ce nivel se află fiecare.', items: items(osi) },
  { id: 'admin-distance', title: 'Distanțe administrative', topic: 'm2-rutare', kind: 'text', description: 'Valorile implicite Cisco.', items: items(distances) },
  { id: 'multicast', title: 'Adrese multicast', topic: 'm1-ipv4', kind: 'text', description: 'IPv4, IPv6 și MAC.', items: items(multicast) },
  { id: 'timers', title: 'Temporizatoare', topic: 'm2-stp', kind: 'text', description: 'STP, OSPF, EIGRP, HSRP, CDP și altele.', items: timers },
  { id: 'ospf', title: 'OSPF: LSA, pachete, stări', topic: 'm3-ospf-multi', kind: 'text', description: 'Tipuri de LSA și de pachete, coduri de rute.', items: items(ospf) },
  { id: 'wifi', title: 'Standarde 802.11', topic: 'm3-wlan', kind: 'text', description: 'Benzi, viteze, securitate.', items: wifi },
  { id: 'ieee', title: 'Standarde 802.1 și 802.3', topic: 'm2-switching', kind: 'text', description: 'Switching, Ethernet, PoE.', items: items(ieee) },
  { id: 'dscp', title: 'DSCP și QoS', topic: 'm3-qos', kind: 'text', description: 'Valori DSCP și cerințele pentru voce.', items: qos },
  { id: 'crypto', title: 'Criptografie: lungimi și tipuri', topic: 'm4-cripto', kind: 'text', description: 'Rezumate, chei, grupuri DH, parole IOS.', items: crypto },
  { id: 'ios-base', title: 'Comenzi IOS: de bază', topic: 'm1-config-baza', kind: 'command', description: 'Configurare inițială, interfețe, verificare.', items: commands(commandsBase) },
  { id: 'ios-switching', title: 'Comenzi IOS: switching', topic: 'm2-vlan', kind: 'command', description: 'VLAN, trunk, STP, EtherChannel, securitate pe port.', items: commands(commandsSwitching) },
  { id: 'ios-routing', title: 'Comenzi IOS: rutare', topic: 'm2-rutare', kind: 'command', description: 'Rute statice, OSPF, EIGRP, HSRP.', items: commands(commandsRouting) },
  { id: 'ios-services', title: 'Comenzi IOS: servicii și securitate', topic: 'm3-acl', kind: 'command', description: 'DHCP, ACL, NAT, SSH, AAA, administrare.', items: commands(commandsServices) },
]
