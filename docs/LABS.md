# Labs and the IOS simulator

`src/ios/` is a dependency-free Cisco IOS simulator (pure JS: no React, no JSON imports, no Node APIs, so
it runs in the browser and under `node --test`). `src/data/labs/<id>.json` are the graded practical labs.

## Lab format
```jsonc
{
  "id": "2024-judeteana",
  "title": "Practic - Etapa județeană 2024",
  "source": "acadnet",                 // "acadnet" (reconstructed from a past edition) | "original"
  "stage": "judeteana",                // locala | judeteana | nationala
  "year": 2024,                        // only for acadnet labs
  "difficulty": 2,                     // 1..3
  "durationMin": 60,
  "topics": ["m1-ipv4", "m2-vlan"],
  "intro": "Scenario, in Romanian. Markdown-light: paragraphs, '- ' bullets, `code`.",
  "topology": {
    "devices": [
      { "id": "R1", "kind": "router", "x": 200, "y": 80,
        "interfaces": ["GigabitEthernet0/0/0", "GigabitEthernet0/0/1", "Serial0/1/0"],
        "startup": ["hostname Router", "interface GigabitEthernet0/0/0", "ip address 10.0.0.1 255.255.255.0"] },
      { "id": "SW1", "kind": "switch", "x": 200, "y": 200 },            // default: Fa0/1-24, Gi0/1-2
      { "id": "MLS1", "kind": "l3switch", "x": 0, "y": 0 },             // default: Gi1/0/1-24, Gi1/1/1-4
      { "id": "PC1", "kind": "pc", "x": 100, "y": 320, "label": "PC_HR",
        "config": { "mac": "0001.0001.0001", "ip": "10.0.0.10", "mask": "255.255.255.0", "gateway": "10.0.0.1" } },
      { "id": "SRV1", "kind": "server", "x": 0, "y": 0, "config": { "ip": "...", "services": ["http","ftp","telnet","ssh"] } }
    ],
    "links": [ { "a": "R1:GigabitEthernet0/0/0", "b": "SW1:GigabitEthernet0/1" }, { "a": "SW1:FastEthernet0/1", "b": "PC1:FastEthernet0" } ]
  },
  "tasks": [
    { "id": "t1", "title": "Hostname", "points": 5,
      "text": "What to do, in Romanian.",
      "hints": ["..."],
      "checks": [ /* ALL must pass for the points: no partial credit, as in the contest */ ],
      "solution": { "R1": ["enable", "configure terminal", "hostname R1", "end"], "PC1": ["ip 10.0.0.10 255.255.255.0 10.0.0.1"] } }
  ]
}
```
x/y canvas: 0..1000 wide, 0..600 high; keep devices at least 90 apart.
Task points of one lab sum to 100. Solutions are applied in task order.
`validateLab(lab)` returns error strings; it requires each task to FAIL before its solution is applied
(so nothing is graded for free) and PASS after, and all tasks to still pass at the end.

## Checks
Graded on resulting state, never on the literal commands typed, so every valid way of solving is accepted.
Any check may have `"desc"` (Romanian, shown to the user when it fails).
```jsonc
{ "type": "config", "device": "R1", "section": "interface GigabitEthernet0/0/0", "has": "ip address 10.0.0.1 255.255.255.0" }
{ "type": "config", "device": "R1", "has": "hostname R1" }                 // global line, exact running-config line
{ "type": "config", "device": "R1", "matches": "^enable secret " }         // regex on a single line
{ "type": "config", "device": "R1", "section": "...", "lacks": "shutdown" }// absent line
// has, matches and lacks all work with "section" and may be combined (and each may be an array); all must hold:
{ "type": "config", "device": "R1", "section": "line vty 0 4", "has": "login local", "matches": "^transport input (ssh|telnet ssh)$", "lacks": "password cisco" }
{ "type": "ping", "from": "PC1", "to": "10.0.0.1", "expect": true }        // `to` = IPv4/IPv6 address or device id
{ "type": "connect", "from": "PC1", "to": "SRV1", "proto": "tcp", "port": 80, "expect": false }
{ "type": "pcip", "device": "PC1", "inSubnet": "10.0.0.0/24", "gateway": "10.0.0.1" } // current address, static or DHCP
{ "type": "neighbor", "device": "R1", "proto": "ospf", "with": "R2" }      // ospf | ospfv3 | eigrp; state FULL/up
{ "type": "route", "device": "R1", "prefix": "10.1.0.0/16", "source": "O" }// source optional: C S O O*E2 D ...
{ "type": "etherchannel", "device": "SW1", "group": 1, "ports": ["FastEthernet0/1","FastEthernet0/2"] } // bundled on both ends
{ "type": "stpRoot", "vlan": 10, "device": "SW1" }
{ "type": "saved", "device": "R1" }                                        // startup-config equals running-config
```

`section` is any running-config header: `interface X`, `vlan N`, `line con 0`, `line vty 0 4` (checked on each of
those lines, however they are grouped), `router ospf 1`, `ip dhcp pool X`, `ip access-list extended X`...
Without `section` the global lines and the headers are searched. A missing section fails `has` and `matches`.
`has` and `lacks` compare canonical forms (write interface names in full; `eq 80` = `eq www`, plain = encrypted passwords,
VLAN lists in any notation); `matches` sees the line exactly as the running-config prints it.

## Server DHCP
Servers have a DHCP service, off by default. The form fields of Packet Tracer are console lines:
```
dhcp pool LAN gateway 10.0.0.1 dns 10.0.0.2 start 10.0.0.10 mask 255.255.255.0 max 50
dhcp on | dhcp off | dhcp show
no dhcp pool LAN
```
The keywords may come in any order; `start` and `mask` are required, `max` defaults to 512, and `0.0.0.0` means "not set".
Repeating a name replaces that pool. Clients use the pool whose subnet holds the server's own address, or the relay's
(`ip helper-address`). Initial state: `"config": { "dhcp": { "enabled": true, "pools": [ { "name": "LAN", "gateway": "10.0.0.1",
"dns": "10.0.0.2", "start": "10.0.0.10", "mask": "255.255.255.0", "max": 50 } ] } }`.
To grade it, use `pcip` on a client, or `config` on the server: `{ "type": "config", "device": "SRV1", "has": "dhcp on" }`
and `"matches": "^dhcp pool LAN gateway 10\\.0\\.0\\.1 "`. The stored line always has the order shown above.

## Engine API: `src/ios/index.js`
```js
const net = createNetwork(topology)      // boots devices with their startup config
net.devices                              // [{id, kind, label, hostname}]
net.prompt(deviceId)                     // "R1(config-if)#"; PCs: "C:\\>"
net.exec(deviceId, line)                 // -> { output: string, prompt: string }; never throws on user input
net.complete(deviceId, partial)          // Tab: -> completed line (or the same string)
net.help(deviceId, partial)              // '?': -> string
net.runningConfig(deviceId)              // string
net.check(check)                         // -> { ok: boolean, detail: string }   (detail in Romanian)
net.gradeTask(task)                      // -> { ok, results: [{ok, detail}] }
net.linkStatus()                         // [{ a, b, up: boolean }] in topology order, for the diagram
net.interfacesOf(deviceId)               // [{ name, up, ip, vlan, mode }] for tooltips
net.history                              // [[deviceId, line], ...] every accepted exec
replay(topology, history)                // -> net with the same state (used for save/restore; deterministic)
validateLab(lab)                         // src/ios/validateLab.js -> string[]
```
