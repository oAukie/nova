// Game events: a Windows notification when an event starts, and an optional heads-up before it (the Events widget
// sets them up). Timing lives in main, so alerts come while Nova is hidden or in the tray. Notification only (the
// user's choice): Windows' own notification sound, no chime. One-time events are removed an hour after they start.
import { ipcMain, powerMonitor } from 'electron'
import { randomBytes } from 'crypto'
import { alertsBetween, EVENTS_MAX, keepAfterStart, nextAlertAt, onceAt } from '@shared/events'
import type { GameEvent } from '@shared/types'
import { getConfig, saveConfig } from './store'
import { broadcast, isNovaSender } from './windows'
import { showNotification } from './notify'
import { FAST_EVENTS, QUIET } from './dev'
import { log } from './log'

/** Look again at least this often (a new event, the clock changing, a missed timer). */
const MAX_WAIT_MS = 60_000
/** After sleep, alerts are still sent if they're at most this late; older ones are skipped. */
const LATE_OK_MS = 5 * 60_000
const UNIT_MS = FAST_EVENTS ? 1000 : 60_000
const keepMs = (e: GameEvent): number => (FAST_EVENTS ? 60_000 : keepAfterStart(e))

/** Alerts due up to here were handled. Starts at launch, so Nova never sends alerts from before it started. */
let lastCheck = Date.now()
let timer: ReturnType<typeof setTimeout> | null = null

const events = (): GameEvent[] => getConfig().events ?? []

function notify(event: GameEvent, body: string): void {
  log('event alert:', JSON.stringify(event.name), body)
  if (!QUIET) showNotification(event.name, body, false)
}

/** Removes one-time events that started more than an hour ago (reminders and timers after 10 minutes). */
function pruneFinished(now: number): void {
  const all = events()
  const keep = all.filter((e) => e.when.kind !== 'once' || onceAt(e.when.at) + keepMs(e) > now)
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
    const start =
      a.event.reminder === 'timer' ? 'Time’s up' : a.event.reminder ? 'Reminder' : 'Starting now'
    notify(a.event, a.kind === 'start' ? start : `Starts in ${mins} min`)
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

/**
 * Adds an event from another window (the Quick bar's "remind me …" / "timer 5m"). The config's own checks decide
 * whether it's valid; every window then gets the new list. False when it was refused or the list is full.
 */
async function addEvent(raw: unknown): Promise<boolean> {
  if (!raw || typeof raw !== 'object') return false
  const list = events()
  if (list.length >= EVENTS_MAX) return false
  const id = `ev-${randomBytes(6).toString('hex')}`
  const saving = saveConfig({ ...getConfig(), events: [...list, { ...(raw as object), id }] })
  broadcast('config:changed', getConfig())
  await saving
  const added = events().find((e) => e.id === id)
  if (added) log('event added:', JSON.stringify(added.name), JSON.stringify(added.when))
  return !!added
}

/**
 * An event edited on a page that doesn't own the config (the side screen, 3.0): replaces the one with its id, else
 * is added. The config save checks it like any other.
 */
async function saveEvent(raw: unknown): Promise<boolean> {
  if (!raw || typeof raw !== 'object') return false
  const id = (raw as { id?: unknown }).id
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return false
  const list = events()
  const at = list.findIndex((e) => e.id === id)
  if (at < 0 && list.length >= EVENTS_MAX) return false
  const next =
    at >= 0
      ? list.map((e, i) => (i === at ? ({ ...(raw as object), id } as typeof e) : e))
      : [...list, { ...(raw as object), id }]
  const saving = saveConfig({ ...getConfig(), events: next })
  broadcast('config:changed', getConfig())
  await saving
  return events().some((e) => e.id === id)
}

async function removeEvent(id: unknown): Promise<boolean> {
  if (typeof id !== 'string') return false
  const list = events()
  if (!list.some((e) => e.id === id)) return false
  const saving = saveConfig({ ...getConfig(), events: list.filter((e) => e.id !== id) })
  broadcast('config:changed', getConfig())
  await saving
  return true
}

export function initEvents(): void {
  ipcMain.handle('events:add', (e, event: unknown) =>
    isNovaSender(e.sender) ? addEvent(event) : false
  )
  ipcMain.handle('events:save', (e, event: unknown) =>
    isNovaSender(e.sender) ? saveEvent(event) : false
  )
  ipcMain.handle('events:remove', (e, id: unknown) =>
    isNovaSender(e.sender) ? removeEvent(id) : false
  )
  lastCheck = Date.now()
  pruneFinished(lastCheck)
  planEvents()
  // Timers stop while the PC sleeps: catch up (alerts at most 5 minutes late) when it wakes or is unlocked.
  powerMonitor.on('resume', checkEvents)
  powerMonitor.on('unlock-screen', checkEvents)
}
