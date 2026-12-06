// Game events (2.2): moments in games to be reminded of, once ("Saturday 14:00: live event") or every week ("Tuesday
// 9:00: weekly reset"). Pure, shared by main (src/main/events.ts sends the alerts) and the widget (countdowns).
// All times are local wall-clock times, so a daylight-saving change keeps "9:00" at 9:00.
import type { EventWhen, GameEvent } from './types'

/** Heads-up choices in minutes (0 = none). */
export const EVENT_HEADS_UP = [0, 5, 15, 30, 60]
export const EVENTS_MAX = 30
/** An event counts as "Now" this long after it starts (then a weekly one moves on to next week). */
export const LIVE_MS = 10 * 60_000
/** One-time events are removed this long after they start (reminders and timers sooner: REMINDER_KEEP_MS). */
export const ONCE_KEEP_MS = 60 * 60_000
export const REMINDER_KEEP_MS = LIVE_MS
/** A one-time event's local date and time (seconds only for timers). */
export const EVENT_AT = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/

/** How long after its start a one-time event is kept (main removes it then). */
export function keepAfterStart(ev: GameEvent): number {
  return ev.reminder ? REMINDER_KEEP_MS : ONCE_KEEP_MS
}

const MINUTE = 60_000
const DAY = 86_400_000

const hm = (hhmm: string): [number, number] => {
  const [h, m] = hhmm.split(':').map(Number)
  return [h, m]
}

/** A one-time event's moment (epoch ms; NaN when malformed). */
export function onceAt(at: string): number {
  if (!EVENT_AT.test(at)) return NaN
  const [date, time] = at.split('T')
  const [y, mo, d] = date.split('-').map(Number)
  const [h, m, s = 0] = time.split(':').map(Number)
  const t = new Date(y, mo - 1, d, h, m, s)
  // new Date rolls Feb 30 over to March: that's not a real date.
  return t.getDate() === d ? t.getTime() : NaN
}

/** Every start of `when` in (from, to]. */
export function startsBetween(when: EventWhen, from: number, to: number): number[] {
  if (when.kind === 'once') {
    const t = onceAt(when.at)
    return t > from && t <= to ? [t] : []
  }
  if (!when.days.length) return []
  const [h, m] = hm(when.time)
  const out: number[] = []
  const day = new Date(from)
  day.setHours(0, 0, 0, 0)
  for (; day.getTime() <= to; day.setDate(day.getDate() + 1)) {
    if (!when.days.includes(day.getDay())) continue
    const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime()
    if (t > from && t <= to) out.push(t)
  }
  return out
}

/** The start to show for `ev`: the current one while it's "Now" (up to LIVE_MS after), else the next. null = over. */
export function nextStart(ev: GameEvent, now: number): number | null {
  // A one-time event can be weeks away; a weekly one always starts within the next 8 days.
  const to = ev.when.kind === 'once' ? Infinity : now + 8 * DAY
  return startsBetween(ev.when, now - LIVE_MS, to)[0] ?? null
}

export interface EventAlert {
  event: GameEvent
  kind: 'heads-up' | 'start'
  /** When the alert is due (epoch ms). */
  at: number
  /** The event's start this alert is about. */
  start: number
}

/**
 * Alerts due in (from, to]: each start, plus a heads-up `headsUp` minutes before it. `unitMs` is how long a heads-up
 * "minute" is (dev's NOVA_FAST_EVENTS makes it a second).
 */
export function alertsBetween(
  events: GameEvent[],
  from: number,
  to: number,
  unitMs = MINUTE
): EventAlert[] {
  const out: EventAlert[] = []
  for (const event of events) {
    for (const start of startsBetween(event.when, from, to))
      out.push({ event, kind: 'start', at: start, start })
    const lead = event.headsUp * unitMs
    if (lead > 0)
      for (const start of startsBetween(event.when, from + lead, to + lead))
        out.push({ event, kind: 'heads-up', at: start - lead, start })
  }
  return out.sort((a, b) => a.at - b.at)
}

/** When the next alert after `now` is due (looks 8 days ahead), or null. */
export function nextAlertAt(events: GameEvent[], now: number, unitMs = MINUTE): number | null {
  return alertsBetween(events, now, now + 8 * DAY, unitMs)[0]?.at ?? null
}

/** "Now", "12 min", "2 h 15 min", "3 d 4 h". */
export function countdownLabel(ms: number): string {
  if (ms <= 0) return 'Now'
  const min = Math.ceil(ms / MINUTE)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`
}
