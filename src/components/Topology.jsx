import { shortIf } from '../labels.js'

const W = 74
const H = 40
const COLORS = { router: 'var(--accent)', switch: 'var(--green)', l3switch: 'var(--purple)', pc: 'var(--muted)', server: 'var(--orange)' }
const KIND = { router: 'Router', switch: 'Switch', l3switch: 'Switch L3', pc: 'PC', server: 'Server' }

const split = (end) => {
  const i = end.indexOf(':')
  return [end.slice(0, i), end.slice(i + 1)]
}

// Point on the border of the device box, towards the other end, so labels sit next to the port.
function edge(from, to, extra) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const t = Math.min(W / 2 / (Math.abs(dx) || 1e-6), H / 2 / (Math.abs(dy) || 1e-6), 0.5)
  const k = Math.min(t + extra / len, 0.5)
  return { x: from.x + dx * k, y: from.y + dy * k }
}

export function Topology({ topology, net, active, onSelect }) {
  const devices = topology.devices
  const at = new Map(devices.map((d) => [d.id, d]))
  const status = net.linkStatus()
  const names = new Map(net.devices.map((d) => [d.id, d]))
  const minX = Math.min(...devices.map((d) => d.x)) - 60
  const minY = Math.min(...devices.map((d) => d.y)) - 45
  const width = Math.max(...devices.map((d) => d.x)) + 60 - minX
  const height = Math.max(...devices.map((d) => d.y)) + 50 - minY
  // Parallel links between the same two devices are fanned out.
  const seen = new Map()
  const links = topology.links.map((l, i) => {
    const [aDev, aIf] = split(l.a)
    const [bDev, bIf] = split(l.b)
    const key = [aDev, bDev].sort().join('|')
    const n = seen.get(key) ?? 0
    seen.set(key, n + 1)
    return { i, aDev, aIf, bDev, bIf, key, n, up: status[i]?.up }
  })
  return (
    <svg className="topology" viewBox={`${minX} ${minY} ${width} ${height}`} role="group" aria-label="Topologia rețelei">
      {links.map((l) => {
        const off = (l.n - (seen.get(l.key) - 1) / 2) * 13
        const p = at.get(l.aDev)
        const r = at.get(l.bDev)
        const len = Math.hypot(r.x - p.x, r.y - p.y) || 1
        // Same perpendicular for every link of the pair, whichever end is written first.
        const sign = l.aDev < l.bDev ? 1 : -1
        const nx = (-(r.y - p.y) / len) * off * sign
        const ny = ((r.x - p.x) / len) * off * sign
        const a = { x: p.x + nx, y: p.y + ny }
        const b = { x: r.x + nx, y: r.y + ny }
        const la = edge(a, b, 16)
        const lb = edge(b, a, 16)
        return (
          <g key={l.i}>
            <title>{`${names.get(l.aDev)?.label ?? l.aDev} ${l.aIf} ↔ ${names.get(l.bDev)?.label ?? l.bDev} ${l.bIf}: ${l.up ? 'activă' : 'inactivă'}`}</title>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={l.up ? 'up' : 'down'} strokeDasharray={/^Se/.test(l.aIf) ? '7 4' : undefined} />
            <text x={la.x} y={la.y} className="port">{shortIf(l.aIf)}</text>
            <text x={lb.x} y={lb.y} className="port">{shortIf(l.bIf)}</text>
          </g>
        )
      })}
      {devices.map((d) => {
        const label = d.label ?? d.id
        const info = net.interfacesOf(d.id).filter((x) => x.up || x.ip).slice(0, 14)
        return (
          <g key={d.id} className={'device' + (active === d.id ? ' active' : '')} role="button" tabIndex={0} aria-label={`${KIND[d.kind]} ${label}`} aria-pressed={active === d.id}
            onClick={() => onSelect(d.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(d.id))}>
            <title>{[`${KIND[d.kind]} ${label}`, ...info.map((x) => `${shortIf(x.name)}  ${x.ip ?? ''} ${x.vlan ? 'VLAN ' + x.vlan : ''} ${x.mode ?? ''} ${x.up ? 'up' : 'down'}`.replace(/ +/g, ' '))].join('\n')}</title>
            <rect x={d.x - W / 2} y={d.y - H / 2} width={W} height={H} rx={8} style={{ stroke: COLORS[d.kind] }} />
            <text x={d.x} y={d.y - 4} className="kind" style={{ fill: COLORS[d.kind] }}>{KIND[d.kind]}</text>
            <text x={d.x} y={d.y + 11} className="name" textLength={label.length > 11 ? W - 8 : undefined} lengthAdjust="spacingAndGlyphs">{label}</text>
          </g>
        )
      })}
    </svg>
  )
}
