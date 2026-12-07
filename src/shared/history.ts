// Long-term play history (2.5), pure. One small summary per day (kept HISTORY_DAYS in <userData>\activity-history.json,
// see src/main/history.ts) and the totals the weekly recap and the Rewind show. Dates are local 'YYYY-MM-DD'; every
// day step goes through the local calendar (new Date(y, m, d + n)), so daylight-saving days are 23 or 25 hours long
// and nothing drifts.
import type { GameSession } from './types'

/** How long day summaries are kept: a bit over a year, so December can show a whole year's Rewind. */
export const HISTORY_DAYS = 400
/** activity.json keeps this many days in full (screen time's 7-day view needs 7). */
export const RECENT_DAYS = 14
/** A day counts toward a streak with at least this much game time. */
const STREAK_MIN_SEC = 60

export interface DaySummary {
  /** Seconds with at least one tracked app open. */
  t: number
  /** Seconds per app (screen-time keys 'app:…' / 'exe:…'), only ≥ 60 s, the top 12. */
  apps?: Record<string, number>
  /**
   * Per game (screen-time key: 'game:<library key>', or 'exe:<path>' for a pinned game program): seconds played,
   * sessions started that day, the longest of them (seconds).
   */
  games?: Record<string, { s: number; n: number; long: number }>
  /** Focus timer: finished focus rounds and their minutes. */
  focus?: { n: number; m: number }
}

/** One day as activity.json keeps it. */
export interface DayInput {
  tracked: number
  apps: Record<string, number>
  focus?: { n: number; m: number }
}

const pad = (n: number): string => String(n).padStart(2, '0')

export function localDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const parts = (date: string): [number, number, number] => {
  const [y, m, d] = date.split('-').map(Number)
  return [y, m - 1, d]
}

/** Local midnight at the start of a date. */
export function dayStart(date: string): number {
  const [y, m, d] = parts(date)
  return new Date(y, m, d).getTime()
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = parts(date)
  return localDate(new Date(y, m, d + n).getTime())
}

/** The Monday of the week a date is in (weeks start on Monday). */
export function mondayOf(date: string): string {
  const [y, m, d] = parts(date)
  const dow = (new Date(y, m, d).getDay() + 6) % 7
  return addDays(date, -dow)
}

/** Every date from `from` to `to`, both included. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to && out.length < 1000; d = addDays(d, 1)) out.push(d)
  return out
}

export type PeriodKind = 'week' | 'month' | 'year'

/** First and last date of a month (month 1-12) / a year. */
export function monthRange(year: number, month: number): [string, string] {
  const from = `${year}-${pad(month)}-01`
  return [from, addDays(month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`, -1)]
}
export const yearRange = (year: number): [string, string] => [`${year}-01-01`, `${year}-12-31`]

/** A week counted back from the week `today` is in: 0 = this week, 1 = last week. */
export function weekRange(today: string, back: number): [string, string] {
  const from = addDays(mondayOf(today), -7 * back)
  return [from, addDays(from, 6)]
}

/** The period just before one (the "vs last week" numbers). */
export function previousRange(kind: PeriodKind, from: string): [string, string] {
  const [y, m] = parts(from)
  if (kind === 'week') return [addDays(from, -7), addDays(from, -1)]
  if (kind === 'month') return m === 0 ? monthRange(y - 1, 12) : monthRange(y, m)
  return yearRange(y - 1)
}

/** Seconds of a session that fall on a date (a session past midnight is split between the two days). */
function secondsOn(s: { start: number; end: number }, start: number, end: number): number {
  return Math.max(0, Math.min(s.end, end) - Math.max(s.start, start)) / 1000
}

/**
 * One day's summary from what activity.json has: screen time (apps and games by key) plus the game sessions. Game time
 * is the larger of the two (screen time may be switched off while sessions are still timed for the recap). Returns
 * null for a day with nothing in it. Pure and repeatable: the same input always gives the same summary.
 */
export function summarizeDay(
  date: string,
  day: DayInput | undefined,
  sessions: readonly Pick<GameSession, 'key' | 'start' | 'end'>[],
  isGame: (key: string) => boolean = (k) => k.startsWith('game:')
): DaySummary | null {
  const start = dayStart(date)
  const end = dayStart(addDays(date, 1))
  const games: NonNullable<DaySummary['games']> = {}
  const apps: Record<string, number> = {}
  for (const [key, sec] of Object.entries(day?.apps ?? {})) {
    if (isGame(key)) games[key] = { s: sec, n: 0, long: 0 }
    else if (sec >= 60) apps[key] = sec
  }
  const fromSessions: Record<string, number> = {}
  for (const s of sessions) {
    const sec = secondsOn(s, start, end)
    if (sec <= 0) continue
    const key = `game:${s.key}`
    fromSessions[key] = (fromSessions[key] ?? 0) + sec
    const g = (games[key] ??= { s: 0, n: 0, long: 0 })
    if (s.start >= start && s.start < end) {
      g.n += 1
      g.long = Math.max(g.long, (s.end - s.start) / 1000)
    }
  }
  for (const [key, g] of Object.entries(games)) {
    g.s = Math.round(Math.max(g.s, fromSessions[key] ?? 0))
    g.long = Math.round(g.long)
    if (g.s < 1 && !g.n) delete games[key]
  }
  const topApps = Object.entries(apps)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
  const t = Math.round(day?.tracked ?? 0)
  const focus = day?.focus && day.focus.n > 0 ? { n: day.focus.n, m: day.focus.m } : undefined
  if (!t && !topApps.length && !Object.keys(games).length && !focus) return null
  return {
    t,
    ...(topApps.length ? { apps: Object.fromEntries(topApps.map(([k, s]) => [k, Math.round(s)])) } : {}),
    ...(Object.keys(games).length ? { games } : {}),
    ...(focus ? { focus } : {})
  }
}

export const gameSecondsOf = (d: DaySummary | undefined): number =>
  Object.values(d?.games ?? {}).reduce((n, g) => n + g.s, 0)

export interface PeriodTotals {
  from: string
  to: string
  /** Every day of the period, in order (zeros for days without data). */
  days: { date: string; gameSec: number; trackedSec: number }[]
  gameSec: number
  trackedSec: number
  /** Games by time played, most first. */
  games: { key: string; sec: number; sessions: number; longest: number }[]
  /** Apps (not games) by time open, most first, top 5. */
  apps: { key: string; sec: number }[]
  sessions: number
  longest: { key: string; sec: number; date: string } | null
  /** The day with the most game time (else the most screen time). */
  bestDay: { date: string; sec: number } | null
  /** Longest run of days in a row with game time. */
  streak: number
  /** Days with anything recorded. */
  activeDays: number
  focus: { rounds: number; minutes: number }
  /** Games played in the period that history has never seen before it. */
  firstTime: string[]
}

/** Totals for a date range from the day summaries (`days` may hold more than the range; earlier days decide "first time"). */
export function periodTotals(days: Record<string, DaySummary>, from: string, to: string): PeriodTotals {
  const list = datesBetween(from, to).map((date) => ({ date, d: days[date] }))
  const games = new Map<string, { sec: number; sessions: number; longest: number }>()
  const apps = new Map<string, number>()
  let longest: PeriodTotals['longest'] = null
  let sessions = 0
  let rounds = 0
  let minutes = 0
  let run = 0
  let streak = 0
  let activeDays = 0
  for (const { date, d } of list) {
    if (!d) {
      run = 0
      continue
    }
    activeDays++
    for (const [key, g] of Object.entries(d.games ?? {})) {
      const cur = games.get(key) ?? { sec: 0, sessions: 0, longest: 0 }
      cur.sec += g.s
      cur.sessions += g.n
      cur.longest = Math.max(cur.longest, g.long)
      games.set(key, cur)
      sessions += g.n
      if (g.long > (longest?.sec ?? 0)) longest = { key, sec: g.long, date }
    }
    for (const [key, s] of Object.entries(d.apps ?? {})) apps.set(key, (apps.get(key) ?? 0) + s)
    rounds += d.focus?.n ?? 0
    minutes += d.focus?.m ?? 0
    run = gameSecondsOf(d) >= STREAK_MIN_SEC ? run + 1 : 0
    streak = Math.max(streak, run)
  }
  const dayRows = list.map(({ date, d }) => ({ date, gameSec: gameSecondsOf(d), trackedSec: d?.t ?? 0 }))
  const gameSec = dayRows.reduce((n, r) => n + r.gameSec, 0)
  const trackedSec = dayRows.reduce((n, r) => n + r.trackedSec, 0)
  const by = gameSec > 0 ? 'gameSec' : 'trackedSec'
  const best = dayRows.reduce<(typeof dayRows)[number] | null>(
    (b, r) => (r[by] > (b?.[by] ?? 0) ? r : b),
    null
  )
  // "First time" only means something when history reaches back before the period.
  const seenBefore = new Set<string>()
  let hasBefore = false
  for (const [date, d] of Object.entries(days))
    if (date < from) {
      hasBefore = true
      for (const [key, g] of Object.entries(d.games ?? {})) if (g.s > 0) seenBefore.add(key)
    }
  const gameList = [...games.entries()]
    .map(([key, g]) => ({ key, ...g }))
    .filter((g) => g.sec > 0)
    .sort((a, b) => b.sec - a.sec || a.key.localeCompare(b.key))
  return {
    from,
    to,
    days: dayRows,
    gameSec,
    trackedSec,
    games: gameList,
    apps: [...apps.entries()]
      .map(([key, sec]) => ({ key, sec }))
      .sort((a, b) => b.sec - a.sec || a.key.localeCompare(b.key))
      .slice(0, 5),
    sessions,
    longest,
    bestDay: best && best[by] > 0 ? { date: best.date, sec: best[by] } : null,
    streak,
    activeDays,
    focus: { rounds, minutes },
    firstTime: hasBefore ? gameList.filter((g) => !seenBefore.has(g.key)).map((g) => g.key) : []
  }
}
