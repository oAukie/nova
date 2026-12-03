// Live progress of launch groups ('group:progress' from main), for the tiles' progress rings.
import { useSyncExternalStore } from 'react'
import type { GroupProgress } from '@shared/types'

let progress = new Map<string, GroupProgress>()
const listeners = new Set<() => void>()
let subscribed = false

function start(): void {
  if (subscribed) return
  subscribed = true
  window.api.onGroupProgress((p) => {
    progress = new Map(progress).set(p.id, p)
    listeners.forEach((l) => l())
    if (p.finished) {
      // Let the full ring show for a moment, then clear it.
      setTimeout(() => {
        if (progress.get(p.id) !== p) return
        progress = new Map(progress)
        progress.delete(p.id)
        listeners.forEach((l) => l())
      }, 1200)
    }
  })
}

function subscribe(listener: () => void): () => void {
  start()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The group's progress while it is opening (and for a moment after), else undefined. */
export function useGroupProgress(id: string): GroupProgress | undefined {
  return useSyncExternalStore(subscribe, () => progress.get(id))
}
