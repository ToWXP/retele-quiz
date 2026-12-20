import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { load, PREFIX, save } from './lib/storage.js'

const subscribeHash = (cb) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}
// '#/practic/2024-judeteana' -> ['practic', '2024-judeteana']
export function useRoute() {
  const hash = useSyncExternalStore(subscribeHash, () => location.hash)
  return hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
}
export const go = (path) => { location.hash = '#/' + path }

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const id = setInterval(tick, intervalMs)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [intervalMs])
  return now
}

// State mirrored in localStorage. `update(fn)` always starts from what is stored now, so two open tabs
// do not overwrite each other's progress.
export function usePersistent(key, fallback) {
  const [value, setValue] = useState(() => load(key, fallback))
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === PREFIX + key || e.key === null) setValue(load(key, fallback))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [key, fallback])
  const update = useCallback((fn) => {
    const next = fn(load(key, fallback))
    save(key, next)
    setValue(next)
    return next
  }, [key, fallback])
  return [value, update]
}
