// Weekly recap and Rewind (2.5), pure helpers: which period a command means, which cards are due, and the labels.
// The "now" readers (…Now) live here, not in components, so render stays pure (see the 2.3 lessons).
import { addDays, localDate, mondayOf } from '@shared/history'
import type { PeriodRecap, RecapAsk } from '@shared/types'

/** A period the story can show. */
export type RecapPeriod =
  | { kind: 'week'; back: number }
  | { kind: 'month'; year: number; month: number }
  | { kind: 'year'; year: number }

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]

const ym = (now: number): { year: number; month: number } => {
  const d = new Date(now)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

/** The month before `now`'s. */
export function lastMonth(now: number): { year: number; month: number } {
  const { year, month } = ym(now)
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
}

/**
 * A search command → a period: no month = last month; a month without a year = the latest one that has started
 * ("rewind december" in December = this December so far, in March = last December).
 */
export function resolveAsk(ask: RecapAsk, now: number): RecapPeriod {
  if (ask.kind === 'week') return ask
  if (ask.kind === 'year') return ask
  if (!ask.month) return { kind: 'month', ...lastMonth(now) }
  const cur = ym(now)
  const year = ask.year ?? (ask.month <= cur.month ? cur.year : cur.year - 1)
  return { kind: 'month', year, month: ask.month }
}
export const resolveAskNow = (ask: RecapAsk): RecapPeriod => resolveAsk(ask, Date.now())

export interface DueCards {
  /** This week's Monday ('YYYY-MM-DD'): what dismissing the week card saves. */
  monday: string
  /** This month ('YYYY-MM'): what dismissing the Rewind card saves. */
  monthKey: string
  /** The weekly card (last week) may show. */
  week: boolean
  /** The Rewind card (last month) may show. */
  rewind: { year: number; month: number } | null
  /** December: the year's Rewind may show too. */
  year: number | null
}

interface DueSettings {
  showWeekly?: boolean
  showRewind?: boolean
  weekSeen?: string
  rewindSeen?: string
}

/** Which cards are due (the data check, "had any play", happens after loading). */
export function dueCards(s: DueSettings, now: number): DueCards {
  const today = localDate(now)
  const monday = mondayOf(today)
  const { year, month } = ym(now)
  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const rewindOn = s.showRewind !== false && s.rewindSeen !== monthKey
  return {
    monday,
    monthKey,
    week: s.showWeekly !== false && s.weekSeen !== monday,
    rewind: rewindOn ? lastMonth(now) : null,
    year: rewindOn && month === 12 ? year : null
  }
}
export const dueCardsNow = (s: DueSettings): DueCards => dueCards(s, Date.now())

/** Months that have anything recorded (a year's Rewind needs two). */
export function monthsWithData(r: PeriodRecap): number {
  return new Set(r.days.filter((d) => d.gameSec > 0 || d.trackedSec > 0).map((d) => d.date.slice(0, 7))).size
}

const dateOf = (date: string): Date => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** "Nov 24", "Dec 1". */
export const shortDate = (date: string): string =>
  dateOf(date).toLocaleDateString([], { month: 'short', day: 'numeric' })

/** "Tuesday, Nov 25". */
export const longDate = (date: string): string =>
  dateOf(date).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })

/** "Tue". */
export const weekdayShort = (date: string): string => dateOf(date).toLocaleDateString([], { weekday: 'short' })

export const monthName = (month: number): string => MONTH_NAMES[month - 1] ?? ''

/** "Nov 24 – 30", "Nov 24 – Dec 1"; "November 2026"; "2026". */
export function periodLabel(r: Pick<PeriodRecap, 'kind' | 'from' | 'to'>): string {
  if (r.kind === 'year') return r.from.slice(0, 4)
  if (r.kind === 'month') return `${monthName(Number(r.from.slice(5, 7)))} ${r.from.slice(0, 4)}`
  const sameMonth = r.from.slice(0, 7) === r.to.slice(0, 7)
  return `${shortDate(r.from)} – ${sameMonth ? Number(r.to.slice(8)) : shortDate(r.to)}`
}

/** The story's opening line: "Your week", "Your week so far", "Your November", "Your 2026". */
export function periodTitle(r: Pick<PeriodRecap, 'kind' | 'from' | 'to'>, today: string): string {
  if (r.kind === 'year') return `Your ${r.from.slice(0, 4)}`
  if (r.kind === 'month') return `Your ${monthName(Number(r.from.slice(5, 7)))}`
  return r.to >= today ? 'Your week so far' : 'Your week'
}
export const periodTitleNow = (r: Pick<PeriodRecap, 'kind' | 'from' | 'to'>): string =>
  periodTitle(r, localDate(Date.now()))

/** "the week before" / "October" / "2025": what the change is measured against. */
export function previousLabel(r: Pick<PeriodRecap, 'kind' | 'from'>): string {
  if (r.kind === 'week') return 'the week before'
  if (r.kind === 'year') return String(Number(r.from.slice(0, 4)) - 1)
  const m = Number(r.from.slice(5, 7))
  return monthName(m === 1 ? 12 : m - 1)
}

/** A big number and its unit: 12.5 "hours", 45 "minutes" (under an hour). */
export function bigTime(sec: number): { value: number; unit: string; decimals: number } {
  if (sec >= 3600) {
    const h = sec / 3600
    const decimals = h < 10 ? 1 : 0
    const value = Number(h.toFixed(decimals))
    return { value, unit: value === 1 ? 'hour' : 'hours', decimals }
  }
  const m = Math.round(sec / 60)
  return { value: m, unit: m === 1 ? 'minute' : 'minutes', decimals: 0 }
}

/** "12.5 h", "45 min", "<1 min". */
export function hoursShort(sec: number): string {
  if (sec < 60) return '<1 min'
  if (sec < 3600) return `${Math.round(sec / 60)} min`
  const h = sec / 3600
  return `${h < 10 ? Number(h.toFixed(1)) : Math.round(h)} h`
}

/** The change in game time vs the period before, or null when there's nothing to compare. */
export function changeOf(cur: number, prev: number | null): { text: string; up: boolean } | null {
  if (prev === null || (prev < 60 && cur < 60)) return null
  const diff = cur - prev
  if (Math.abs(diff) < 60) return { text: 'Same as', up: true }
  return { text: `${diff > 0 ? '+' : '−'}${hoursShort(Math.abs(diff))} vs`, up: diff > 0 }
}

/** Bars for the rhythm card: a week or month = one per day, a year = one per month (summed). */
export function rhythmBars(r: Pick<PeriodRecap, 'kind' | 'days'>): { label: string; title: string; sec: number }[] {
  const useGames = r.days.some((d) => d.gameSec > 0)
  const secOf = (d: PeriodRecap['days'][number]): number => (useGames ? d.gameSec : d.trackedSec)
  if (r.kind !== 'year')
    return r.days.map((d) => ({
      label: r.kind === 'week' ? weekdayShort(d.date) : String(Number(d.date.slice(8))),
      title: `${longDate(d.date)}: ${hoursShort(secOf(d))}`,
      sec: secOf(d)
    }))
  const months = new Map<string, number>()
  for (const d of r.days) months.set(d.date.slice(0, 7), (months.get(d.date.slice(0, 7)) ?? 0) + secOf(d))
  return [...months.entries()].map(([k, sec]) => ({
    label: monthName(Number(k.slice(5))).slice(0, 3),
    title: `${monthName(Number(k.slice(5)))}: ${hoursShort(sec)}`,
    sec
  }))
}

/** The picture's file name: "Nova Rewind November 2026", "Nova week Nov 24 – 30". */
export function pictureName(r: Pick<PeriodRecap, 'kind' | 'from' | 'to'>): string {
  return r.kind === 'week' ? `Nova week ${periodLabel(r)}` : `Nova Rewind ${periodLabel(r)}`
}

/** Week n back from `now`'s week, as dates (for the card's label before the data arrives). */
export function weekDates(now: number, back: number): [string, string] {
  const from = addDays(mondayOf(localDate(now)), -7 * back)
  return [from, addDays(from, 6)]
}
