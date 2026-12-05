// Game events: a Windows notification when an event starts, and an optional heads-up before it (the Events widget
// sets them up). Timing lives in main, so alerts come while Nova is hidden or in the tray. Notification only (the
// user's choice): Windows' own notification sound, no chime. One-time events are removed an hour after they start.
import { powerMonitor } from 'electron'
import { alertsBetween, nextAlertAt, onceAt, ONCE_KEEP_MS } from '@shared/events'
import type { GameEvent } from '@shared/types'
import { getConfig, saveConfig } from './store'
import { broadcast } from './windows'
import { showNotification } from './notify'
import { FAST_EVENTS, QUIET } from './dev'
import { log } from './log'

/** Look again at least this often (a new event, the clock changing, a missed timer). */
const MAX_WAIT_MS = 60_000
/** After sleep, alerts are still sent if they're at most this late; older ones are skipped. */
const LATE_OK_MS = 5 * 60_000
const UNIT_MS = FAST_EVENTS ? 1000 : 60_000
const KEEP_MS = FAST_EVENTS ? 60_000 : ONCE_KEEP_MS

/** Alerts due up to here were handled. Starts at launch, so Nova never sends alerts from before it started. */
let lastCheck = Date.now()
let timer: ReturnType<typeof setTimeout> | null = null

const events = (): GameEvent[] => getConfig().events ?? []

function notify(event: GameEvent, body: string): void {
  log('event alert:', JSON.stringify(event.name), body)
  if (!QUIET) showNotification(event.name, body, false)
}

/** Removes one-time events that started more than an hour ago. */
function pruneFinished(now: number): void {
  const all = events()
  const keep = all.filter((e) => e.when.kind !== 'once' || onceAt(e.when.at) + KEEP_MS > now)
  if (keep.length === all.length) return
  saveConfig({ ...getConfig(), events: keep }).catch((err) =>
    log('events: save failed', String(err))
  )
  broadcast('config:changed', getConfig())
  log(`events: removed ${all.length - keep.length} finished one-time event(s)`)
}

/** Sends what's due, then waits for the next alert (or a minute, whichever comes first). */
export function checkEvents(): void {
  const now = Date.now()
  for (const a of alertsBetween(events(), Math.max(lastCheck, now - LATE_OK_MS), now, UNIT_MS)) {
    const mins = Math.round((a.start - a.at) / UNIT_MS)
    notify(a.event, a.kind === 'start' ? 'Starting now' : `Starts in ${mins} min`)
  }
  lastCheck = now
  pruneFinished(now)
  planEvents()
}

/** Re-plans the timer (after a config save: an event was added, moved or removed). Sends nothing itself. */
export function planEvents(): void {
  if (timer) clearTimeout(timer)
  const now = Date.now()
  const next = nextAlertAt(events(), now, UNIT_MS)
  const wait = next === null ? MAX_WAIT_MS : Math.min(MAX_WAIT_MS, Math.max(200, next - now + 25))
  timer = setTimeout(checkEvents, wait)
}

export function initEvents(): void {
  lastCheck = Date.now()
  pruneFinished(lastCheck)
  planEvents()
  // Timers stop while the PC sleeps: catch up (alerts at most 5 minutes late) when it wakes or is unlocked.
  powerMonitor.on('resume', checkEvents)
  powerMonitor.on('unlock-screen', checkEvents)
}
