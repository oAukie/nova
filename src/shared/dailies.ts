// Dailies & resets (3.0), pure. A game's dailies reset every day at rule.dayTime and its weeklies every week on
// rule.weekDay at rule.weekTime, in local time or UTC. A daily is done while it was ticked after the last reset.
// Local times walk calendar days (new Date(y, m, d, h, mi)), so a reset stays at the same wall-clock time across
// daylight-saving changes; a time that doesn't exist that night (spring forward) lands where Date puts it.
import type { Dailies, DailyItem, ResetRule } from './types'
import { countdownLabel } from './events'

export const DAILIES_MAX = 20
export const DAILY_TEXT_MAX = 80
/** Most games reset at a fixed UTC hour; midnight UTC and a Monday weekly is a common default. */
export const DEFAULT_RULE: ResetRule = { dayTime: '00:00', weekDay: 1, weekTime: '00:00', utc: true }

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/
const ID = /^[\w-]{1,40}$/

function hm(t: string): [number, number] {
  const m = TIME.exec(t)
  return m ? [Number(m[1]), Number(m[2])] : [0, 0]
}

/** The rule's time on calendar day (y, m, d) — d may run past the month, Date rolls it over. */
function instant(y: number, m: number, d: number, h: number, mi: number, utc: boolean): number {
  return utc ? Date.UTC(y, m, d, h, mi) : new Date(y, m, d, h, mi).getTime()
}

function weekdayOf(y: number, m: number, d: number, utc: boolean): number {
  return utc ? new Date(Date.UTC(y, m, d)).getUTCDay() : new Date(y, m, d).getDay()
}

function today(now: number, utc: boolean): [number, number, number] {
  const t = new Date(now)
  return utc
    ? [t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()]
    : [t.getFullYear(), t.getMonth(), t.getDate()]
}

/** The latest reset at or before now (-Infinity if the rule never applies, which a clean rule can't do). */
export function lastReset(rule: ResetRule, every: DailyItem['every'], now: number): number {
  const [h, mi] = hm(every === 'day' ? rule.dayTime : rule.weekTime)
  const [y, m, d] = today(now, rule.utc)
  for (let back = 0; back <= 8; back++) {
    if (every === 'week' && weekdayOf(y, m, d - back, rule.utc) !== rule.weekDay) continue
    const t = instant(y, m, d - back, h, mi, rule.utc)
    if (t <= now) return t
  }
  return -Infinity
}

/** The first reset after now. */
export function nextReset(rule: ResetRule, every: DailyItem['every'], now: number): number {
  const [h, mi] = hm(every === 'day' ? rule.dayTime : rule.weekTime)
  const [y, m, d] = today(now, rule.utc)
  for (let ahead = -1; ahead <= 8; ahead++) {
    if (every === 'week' && weekdayOf(y, m, d + ahead, rule.utc) !== rule.weekDay) continue
    const t = instant(y, m, d + ahead, h, mi, rule.utc)
    if (t > now) return t
  }
  return Infinity
}

export function isDone(item: DailyItem, rule: ResetRule, now: number): boolean {
  return typeof item.doneAt === 'number' && item.doneAt >= lastReset(rule, item.every, now)
}

export interface DailyStatus {
  left: number
  total: number
  /** The next reset of any item that has one (Infinity with no items). */
  next: number
  /** The next reset of the dailies (not the weeklies), for the "reset in 1 h" alert. */
  nextDaily: number
  dailyLeft: number
}

export function dailyStatus(d: Dailies | undefined, now: number): DailyStatus {
  const out: DailyStatus = { left: 0, total: 0, next: Infinity, nextDaily: Infinity, dailyLeft: 0 }
  if (!d) return out
  let hasDay = false
  let hasWeek = false
  for (const item of d.items) {
    out.total++
    const done = isDone(item, d.rule, now)
    if (!done) out.left++
    if (item.every === 'day') {
      hasDay = true
      if (!done) out.dailyLeft++
    } else hasWeek = true
  }
  if (hasDay) out.nextDaily = nextReset(d.rule, 'day', now)
  out.next = Math.min(out.nextDaily, hasWeek ? nextReset(d.rule, 'week', now) : Infinity)
  return out
}

export function cleanRule(raw: unknown): ResetRule {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const time = (v: unknown, fallback: string): string => (typeof v === 'string' && TIME.test(v) ? v : fallback)
  return {
    dayTime: time(r.dayTime, DEFAULT_RULE.dayTime),
    weekDay:
      typeof r.weekDay === 'number' && Number.isInteger(r.weekDay) && r.weekDay >= 0 && r.weekDay <= 6
        ? r.weekDay
        : DEFAULT_RULE.weekDay,
    weekTime: time(r.weekTime, DEFAULT_RULE.weekTime),
    utc: typeof r.utc === 'boolean' ? r.utc : DEFAULT_RULE.utc
  }
}

export function cleanDailyText(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, DAILY_TEXT_MAX) : ''
}

/** Valid items (≤ 20, each id once); null when none are left. */
export function cleanDailies(raw: unknown): Dailies | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.items)) return null
  const items: DailyItem[] = []
  const seen = new Set<string>()
  for (const x of r.items) {
    if (!x || typeof x !== 'object') continue
    const i = x as Record<string, unknown>
    const text = cleanDailyText(i.text)
    if (typeof i.id !== 'string' || !ID.test(i.id) || seen.has(i.id) || !text) continue
    seen.add(i.id)
    const item: DailyItem = { id: i.id, text, every: i.every === 'week' ? 'week' : 'day' }
    if (typeof i.doneAt === 'number' && Number.isFinite(i.doneAt) && i.doneAt > 0) item.doneAt = i.doneAt
    items.push(item)
    if (items.length >= DAILIES_MAX) break
  }
  return items.length ? { rule: cleanRule(r.rule), items } : null
}

/** 3.1: the dailies reminder's title with the real time left (a check after sleep or unlock can run late). */
export function dailiesAlertTitle(resetAt: number, now: number): string {
  return resetAt > now ? `Dailies reset in ${countdownLabel(resetAt - now)}` : 'Dailies reset now'
}
