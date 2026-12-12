// Recent searches (3.1): kept in Nova's own localStorage, which the hub and the Quick bar share (same page origin).
// Never in config.json or backups, never sent anywhere. The setting off → nothing is kept and the list is emptied.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { addRecent, cleanRecent, removeRecent } from '../lib/recentSearches'

const KEY = 'nova.recentSearches'
/** Same-window changes (the 'storage' event only reaches the OTHER windows). */
const CHANGED = 'nova:recent-searches'

function read(): string[] {
  try {
    return cleanRecent(localStorage.getItem(KEY))
  } catch {
    return []
  }
}

function write(list: string[]): void {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list))
    else localStorage.removeItem(KEY)
  } catch {
    /* storage full or blocked: the list just isn't kept */
  }
  window.dispatchEvent(new Event(CHANGED))
}

/** Empties the list (Settings' Clear button, and turning the setting off). */
export function clearRecentSearches(): void {
  write([])
}

export interface RecentSearches {
  list: string[]
  add: (query: string) => void
  remove: (query: string) => void
  clear: () => void
}

export function useRecentSearches(enabled: boolean): RecentSearches {
  const [list, setList] = useState(read)
  useEffect(() => {
    const sync = (e?: Event): void => {
      if (e instanceof StorageEvent && e.key !== KEY && e.key !== null) return
      setList(read())
    }
    window.addEventListener('storage', sync)
    window.addEventListener(CHANGED, sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener(CHANGED, sync)
    }
  }, [])
  // Turned off: forget what was kept (no setState here; the 'changed' event updates the list).
  useEffect(() => {
    if (!enabled) write([])
  }, [enabled])
  const add = useCallback(
    (query: string) => {
      if (enabled) write(addRecent(read(), query))
    },
    [enabled]
  )
  const remove = useCallback((query: string) => write(removeRecent(read(), query)), [])
  const clear = useCallback(() => write([]), [])
  return useMemo(
    () => ({ list: enabled ? list : [], add, remove, clear }),
    [enabled, list, add, remove, clear]
  )
}
