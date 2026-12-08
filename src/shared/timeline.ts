// Day timeline (3.0), pure. main/activity.ts adds the time the program in front was used into hour buckets
// (days[date].hours[0–23][key] = seconds); the widget folds them into the top few programs plus "Other".

/** Keys that aren't screen time keys. */
export const NOVA_KEY = 'nova'
export const OTHER_KEY = 'other'
/** How many programs get their own color; the rest fold into Other. */
export const TIMELINE_TOP = 4

type HoursHolder = { hours?: Record<string, number>[] }

/** A day's 24 hour buckets, repaired when broken (wrong length, non-objects, bad numbers). */
function hoursOf(day: HoursHolder): Record<string, number>[] {
  const raw = day.hours
  const ok =
    Array.isArray(raw) && raw.length === 24 && raw.every((h) => !!h && typeof h === 'object' && !Array.isArray(h))
  if (!ok) day.hours = Array.from({ length: 24 }, (_, i) => cleanHour(Array.isArray(raw) ? raw[i] : undefined))
  return day.hours!
}

function cleanHour(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (raw && typeof raw === 'object' && !Array.isArray(raw))
    for (const [k, v] of Object.entries(raw as Record<string, unknown>))
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.min(v, 3600)
  return out
}

/**
 * Adds the span [from, to) for `key`, split at local hour boundaries (and so at midnight). `dayOf(date)` returns the
 * day record to write into (created when missing); `localDate(ms)` is the caller's 'YYYY-MM-DD'.
 */
export function addTimelineSpan(
  from: number,
  to: number,
  key: string,
  dayOf: (date: string) => HoursHolder,
  localDate: (ms: number) => string
): void {
  if (!key || !(to > from)) return
  let t = from
  for (let guard = 0; t < to && guard < 48; guard++) {
    const d = new Date(t)
    const next = new Date(t)
    next.setMinutes(60, 0, 0) // the start of the next local hour
    const end = Math.min(to, next.getTime() > t ? next.getTime() : to)
    const hours = hoursOf(dayOf(localDate(t)))
    const h = hours[d.getHours()]
    h[key] = Math.min(3600, (h[key] ?? 0) + (end - t) / 1000)
    t = end
  }
}

/** A day's hours as sent to the page: 24 buckets of whole seconds (≥ 1 s), whatever was stored. */
export function timelineHours(raw: unknown): Record<string, number>[] {
  return Array.from({ length: 24 }, (_, i) => {
    const h = cleanHour(Array.isArray(raw) ? raw[i] : undefined)
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(h)) if (Math.round(v) >= 1) out[k] = Math.round(v)
    return out
  })
}

/**
 * The programs that get their own color: the most used across these days, at most TIMELINE_TOP, never Other
 * (it always comes last). Ties keep the key order stable.
 */
export function timelineTop(days: Record<string, number>[][], n = TIMELINE_TOP): string[] {
  const total = new Map<string, number>()
  for (const day of days)
    for (const h of day) for (const [k, v] of Object.entries(h)) total.set(k, (total.get(k) ?? 0) + v)
  return [...total.entries()]
    .filter(([k, v]) => k !== OTHER_KEY && v >= 60)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, n)
    .map(([k]) => k)
}

export interface TimelineSegment {
  key: string
  sec: number
}

/** One hour's stacked bar: the top programs in their order, then Other (everything else). Empty parts are left out. */
export function hourSegments(hour: Record<string, number>, top: string[]): TimelineSegment[] {
  const out: TimelineSegment[] = []
  let other = 0
  for (const [k, v] of Object.entries(hour)) if (!top.includes(k)) other += v
  for (const k of top) if (hour[k]) out.push({ key: k, sec: hour[k] })
  if (other > 0) out.push({ key: OTHER_KEY, sec: other })
  return out
}

/** Seconds per key over a whole day (for the legend and the tooltip's day line). */
export function dayTotals(day: Record<string, number>[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const h of day) for (const [k, v] of Object.entries(h)) out[k] = (out[k] ?? 0) + v
  return out
}

/** "3 h 5 min", "42 min", "under a minute". */
export function spanLabel(sec: number): string {
  const m = Math.round(sec / 60)
  if (m < 1) return 'under a minute'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${r} min` : `${h} h`
}

/** "9 AM" / "21:00" for an hour of the day. */
export function hourName(h: number, hourCycle: 'h12' | 'h23'): string {
  if (hourCycle === 'h23') return `${String(h).padStart(2, '0')}:00`
  const n = h % 12 === 0 ? 12 : h % 12
  return `${n} ${h < 12 ? 'AM' : 'PM'}`
}
