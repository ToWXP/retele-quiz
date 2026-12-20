// localStorage wrapper. All keys are prefixed. If storage is unavailable or full the app keeps working
// from memory for the rest of the visit.
export const PREFIX = 'rq.'
const memory = new Map()

export function load(key, fallback) {
  if (memory.has(key)) return memory.get(key)
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : (JSON.parse(raw) ?? fallback)
  } catch {
    return fallback
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
    memory.delete(key)
    return true
  } catch {
    memory.set(key, value)
    return false
  }
}

export function remove(key) {
  memory.delete(key)
  try {
    localStorage.removeItem(PREFIX + key)
  } catch { /* storage unavailable */ }
}

function keys() {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k.startsWith(PREFIX))
}

export function exportAll() {
  const data = Object.fromEntries(keys().map((k) => [k, localStorage.getItem(k)]))
  return JSON.stringify({ app: 'retele-quiz', version: 1, data }, null, 1)
}

// Parses and checks everything before touching storage, so a bad file cannot destroy progress.
export function importAll(text) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Fișierul nu este JSON valid.')
  }
  if (parsed?.app !== 'retele-quiz' || typeof parsed.data !== 'object' || !parsed.data) throw new Error('Fișierul nu este un backup retele-quiz.')
  const entries = Object.entries(parsed.data)
  for (const [k, v] of entries) {
    if (!k.startsWith(PREFIX) || typeof v !== 'string') throw new Error('Backup corupt.')
    try {
      JSON.parse(v)
    } catch {
      throw new Error('Backup corupt.')
    }
  }
  clearAll()
  for (const [k, v] of entries) localStorage.setItem(k, v)
  return entries.length
}

export function clearAll() {
  memory.clear()
  keys().forEach((k) => localStorage.removeItem(k))
}
