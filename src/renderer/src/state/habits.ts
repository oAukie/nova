// The tiles you usually open at this time of the week (2.5, main/habits.ts): fetched when shown and every 15 minutes
// (a slot is 4 hours long). "Jump back in" (hub and dock) passes them to recentItems as a boost.
import { useEffect, useState } from 'react'

export type Habits = Readonly<Record<string, { boost: number; label: string }>>

const EMPTY: Habits = {}
const REFRESH_MS = 15 * 60_000

export function useHabits(enabled: boolean): Habits {
  const [habits, setHabits] = useState<Habits>(EMPTY)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const load = (): void => {
      if (document.hidden) return
      window.api
        .getHabits()
        .then((h) => {
          if (alive) setHabits((cur) => (JSON.stringify(cur) === JSON.stringify(h.items) ? cur : h.items))
        })
        .catch(() => {})
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    const onVisible = (): void => {
      if (!document.hidden) load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled])
  return enabled ? habits : EMPTY
}
