// Device state: plain mutable objects. Everything operational (routes, STP, leases...) is computed elsewhere.
import { eui64 } from './ip.js'
import { splitIf } from './grammar.js'

const DEFAULT_IFS = {
  router: ['GigabitEthernet0/0/0', 'GigabitEthernet0/0/1', 'Serial0/1/0', 'Serial0/1/1'],
  switch: [...Array.from({ length: 24 }, (_, i) => `FastEthernet0/${i + 1}`), 'GigabitEthernet0/1', 'GigabitEthernet0/2'],
  l3switch: [...Array.from({ length: 24 }, (_, i) => `GigabitEthernet1/0/${i + 1}`), ...Array.from({ length: 4 }, (_, i) => `GigabitEthernet1/1/${i + 1}`)],
  pc: ['FastEthernet0'],
  server: ['FastEthernet0'],
}
// [bandwidth kbit, delay in usec]
const METRIC = { FastEthernet: [100000, 100], GigabitEthernet: [1000000, 10], TenGigabitEthernet: [10000000, 10], Ethernet: [10000, 1000], Serial: [1544, 20000], Loopback: [8000000, 5000], Vlan: [1000000, 10], Tunnel: [100, 50000], 'Port-channel': [1000000, 10], Null: [10000000, 0], Wireless: [54000, 100] }

export const isSwitch = (d) => d.kind === 'switch' || d.kind === 'l3switch'
export const isHost = (d) => d.kind === 'pc' || d.kind === 'server'
export const isIos = (d) => !isHost(d)

const hex = (n, w) => n.toString(16).padStart(w, '0')
// Stable, unique and realistic-looking: OUI, device index, interface index.
const macFor = (d, i) => {
  const s = '00d0' + hex(0x9700 + (d & 0xff), 4) + hex(((d >> 8) << 12) | i, 4)
  return s.match(/.{4}/g).join('.')
}

export function makeIf(dev, name) {
  const [type, num] = splitIf(name)
  const sub = num.includes('.')
  const kind = sub ? 'sub' : { Vlan: 'svi', Loopback: 'lo', 'Port-channel': 'po', Tunnel: 'tun', Null: 'null' }[type] ?? 'phys'
  const parent = sub ? dev.ifs.get(name.slice(0, name.indexOf('.'))) : null
  const l2 = isSwitch(dev) && (kind === 'phys' || kind === 'po')
  const index = dev.ifCount++
  return {
    dev, name, type, num, kind, parent, index,
    mac: kind === 'svi' || kind === 'lo' ? dev.mac : parent ? parent.mac : macFor(dev.index, index + 1),
    link: null, err: null,
    desc: '', shutdown: (dev.kind === 'router' && kind === 'phys') || name === 'Vlan1',
    speed: null, duplex: null, bandwidth: null, delay: null, mtu: null, ipMtu: null, clock: null,
    encap: null, vid: null, native802: false, ppp: {},
    l2, sw: { mode: null, access: 1, voice: null, native: 1, allowed: null, nonegotiate: false, encap: null },
    ps: { on: false, max: 1, violation: 'shutdown', aging: 0, agingType: null, agingStatic: false, sticky: false, macs: [], learned: [], count: 0, last: null },
    stp: { portfast: null, bpduguard: null, bpdufilter: null, guard: null, cost: null, prio: null, vlanCost: {}, vlanPrio: {} },
    ch: null, inherit: false,
    ip: null, secondary: [], dhcp: false, dhcpSeq: 0, helper: [],
    acl: { in: null, out: null }, acl6: { in: null, out: null }, nat: null,
    ip6: { enable: false, ll: null, addrs: [], autoconfig: false, dhcp: false, pool: null, managed: false, other: false, raSuppress: false },
    ospf: { pid: null, area: null, cost: null, hello: null, dead: null, prio: null, net: null, auth: null, key: null, md5: {}, mtuIgnore: false },
    ospf6: { pid: null, area: null, cost: null, hello: null, dead: null, prio: null, net: null, passive: false },
    eigrp6: new Set(), eigrp: {}, rip: {}, rip6: new Set(),
    hsrp: {}, hsrpVersion: 1, tun: { src: null, dst: null, mode: null },
    snoopTrust: false, extra: [], cdp: true, lldp: true, gw: null,
  }
}

const newLine = () => ({ password: null, login: 'line', transport: null, exec: null, sync: false, aclIn: null, aclOut: null, privilege: null, extra: [] })

// Configuration part of an IOS device: everything that an erase + reload resets.
export function blankConfig(dev) {
  Object.assign(dev, {
    hostname: dev.kind === 'router' ? 'Router' : 'Switch',
    domainLookup: true, domainName: null, encrypt: false, enablePw: null, enableSecret: null,
    users: new Map(), banners: {}, aaa: false, sshVersion: null, sshExtra: [],
    ipRouting: dev.kind === 'router', ip6Routing: false, defaultGw: null,
    lines: { con: [{ ...newLine(), login: 'none' }], aux: [{ ...newLine(), login: 'none' }], vty: Array.from({ length: 16 }, newLine) }, vtyCount: 5,
    statics: [], statics6: [], routers: new Map(), acls: new Map(), acls6: new Map(),
    nat: { pools: new Map(), rules: [], statics: [] }, natTable: [],
    dhcp: { pools: new Map(), excluded: [], on: true }, dhcp6: new Map(), tracks: new Map(),
    snoop: { on: false, vlans: new Set(), option82: true }, stp: { mode: 'pvst', prio: {}, off: new Set(), portfast: false, bpduguard: false },
    cdp: true, lldp: false, blocks: new Map(), extra: [], confreg: dev.confreg ?? '0x2102', bootConfreg: dev.confreg ?? '0x2102',
  })
  const keep = dev.ifs ? [...dev.ifs.values()].filter((i) => i.kind === 'phys') : []
  dev.ifs = new Map()
  for (const old of keep) {
    const fresh = makeIf(dev, old.name)
    Object.assign(fresh, { index: old.index, mac: old.mac, link: old.link })
    Object.assign(old, fresh)
    dev.ifs.set(old.name, old)
  }
  if (isSwitch(dev)) dev.ifs.set('Vlan1', makeIf(dev, 'Vlan1'))
}

export function makeDevice(spec, index) {
  const dev = {
    id: spec.id, kind: spec.kind, label: spec.label ?? spec.id, index, ifCount: 0, mac: macFor(index, 0), ifs: new Map(),
    startup: null, rsa: null, arp: new Map(), macTable: new Map(), boots: 0, clock: null,
    vlans: new Map([[1, { name: 'default' }]]), vtp: { mode: 'server', domain: null, password: null, version: 1, rev: 0 },
  }
  const names = spec.interfaces ?? DEFAULT_IFS[spec.kind]
  if (!names) throw new Error(`unknown device kind "${spec.kind}"`)
  if (isHost(dev)) {
    const c = spec.config ?? {}
    Object.assign(dev, {
      hostname: spec.label ?? spec.id, dns: c.dns ?? null,
      services: new Set(c.services ?? (spec.kind === 'server' ? ['http', 'https', 'ftp', 'dns'] : [])),
      dhcpd: { on: !!c.dhcp?.enabled, pools: new Map() }, natTable: [], acls: new Map(), acls6: new Map(), records: c.records ?? {},
    })
  }
  for (const n of names) dev.ifs.set(n, makeIf(dev, n))
  if (isIos(dev)) blankConfig(dev)
  return dev
}

export const llOf = (ifc) => ifc.ip6.ll ?? (0xfe80n << 112n) | eui64(ifc.mac)
export const bwOf = (ifc) => {
  if (ifc.bandwidth) return ifc.bandwidth
  if (ifc.kind === 'sub') return bwOf(ifc.parent)
  if (ifc.kind === 'phys' && ifc.type !== 'Serial' && ifc.speed) return ifc.speed * 1000
  return (METRIC[ifc.type] ?? [100000])[0]
}
export const delayOf = (ifc) => (ifc.delay ? ifc.delay * 10 : (METRIC[ifc.type] ?? [0, 100])[1])
