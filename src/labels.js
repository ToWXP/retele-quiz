export const STAGE_LABEL = { locala: 'Locală', judeteana: 'Județeană', nationala: 'Națională' }
export const MODULE_LABEL = {
  1: 'Modulul 1 · Introducere în rețele',
  2: 'Modulul 2 · Switching și rutare',
  3: 'Modulul 3 · Enterprise, WAN, automatizare',
  4: 'Modulul 4 · Securitate',
}
export const DIFFICULTY_LABEL = { 1: 'Ușor', 2: 'Mediu', 3: 'Greu' }
export const TYPE_LABEL = { single: 'Un răspuns', multi: 'Mai multe răspunsuri', order: 'Ordonare', match: 'Asociere', numeric: 'Număr', text: 'Răspuns scris' }

export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)
export function duration(sec) {
  const s = Math.max(0, Math.floor(sec))
  const pad = (n) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  return (h ? `${h}:${pad(Math.floor((s % 3600) / 60))}` : `${Math.floor(s / 60)}`) + `:${pad(s % 60)}`
}
export const dateTime = (t) => new Date(t).toLocaleString('ro-RO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
// Romanian plural: "1 întrebare", "5 întrebări", "20 de întrebări"
export function count(n, one, many) {
  if (n === 1) return `1 ${one}`
  const r = n % 100
  return n === 0 || (r > 0 && r < 20) ? `${n} ${many}` : `${n} de ${many}`
}
export const shortIf = (name) => name
  .replace(/^TenGigabitEthernet/, 'Te').replace(/^GigabitEthernet/, 'Gi').replace(/^FastEthernet/, 'Fa')
  .replace(/^Serial/, 'Se').replace(/^Ethernet/, 'Eth').replace(/^Port-channel/, 'Po').replace(/^Loopback/, 'Lo')
