// Habit tracker (3.0), pure: habits with the days they're meant for, the dates they were done, streaks that only
// count those days, and which reminders are due. main/checkins.ts keeps checkins.json; the Habits widget and smart
// search ("done workout") use the same rules. Dates are local 'YYYY-MM-DD'; days are 0 = Sunday … 6 = Saturday.
import type { Checkins, Habit } from './types'

export const HABITS_MAX = 20
export const HABIT_NAME_MAX = 40
/** Dates kept per habit (newest first): a bit over a year. */
export const HABIT_DATES_MAX = 400
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
export const HABIT_GLYPHS = [
  'check',
  'dumbbell',
  'book',
  'droplet',
  'moon',
  'music',
  'brain',
  'footprints',
  'leaf',
  'pencil',
  'heart',
  'gamepad'
] as const

const ID = /^[\w-]{1,40}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/

const pad = (n: number): string => String(n).padStart(2, '0')
export const dateOf = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** Noon of a local date (safe for day arithmetic across DST). */
const noon = (date: string): Date => new Date(`${date}T12:00:00`)
export function addDays(date: string, n: number): string {
  const d = noon(date)
  d.setDate(d.getDate() + n)
  return dateOf(d.getTime())
}
export const weekdayOf = (date: string): number => noon(date).getDay()
/** Today's local date (reads the clock: call it from handlers, not while drawing). */
export const todayNow = (): string => dateOf(Date.now())

export function cleanHabit(raw: unknown): Habit | null {
  if (!raw || typeof raw !== 'object') return null
  const h = raw as Record<string, unknown>
  if (typeof h.id !== 'string' || !ID.test(h.id)) return null
  const name = typeof h.name === 'string' ? h.name.replace(/\s+/g, ' ').trim().slice(0, HABIT_NAME_MAX) : ''
  if (!name) return null
  const days = Array.isArray(h.days)
    ? [...new Set(h.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : []
  const out: Habit = { id: h.id, name, days: days.length ? days : [...ALL_DAYS] }
  if (typeof h.glyph === 'string' && (HABIT_GLYPHS as readonly string[]).includes(h.glyph)) out.glyph = h.glyph
  if (typeof h.remindAt === 'string' && TIME.test(h.remindAt)) out.remindAt = h.remindAt
  return out
}

export function cleanCheckins(raw: unknown): Checkins {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const habits: Habit[] = []
  for (const x of Array.isArray(r.habits) ? r.habits : []) {
    const h = cleanHabit(x)
    if (h && !habits.some((o) => o.id === h.id) && habits.length < HABITS_MAX) habits.push(h)
  }
  const done: Record<string, string[]> = {}
  const rawDone = r.done && typeof r.done === 'object' ? (r.done as Record<string, unknown>) : {}
  for (const h of habits) {
    const list = rawDone[h.id]
    if (!Array.isArray(list)) continue
    const dates = [...new Set(list.filter((d): d is string => typeof d === 'string' && DATE.test(d)))]
      .sort()
      .reverse()
      .slice(0, HABIT_DATES_MAX)
    if (dates.length) done[h.id] = dates
  }
  const reminded: Record<string, string> = {}
  const rawRem = r.reminded && typeof r.reminded === 'object' ? (r.reminded as Record<string, unknown>) : {}
  for (const h of habits) {
    const d = rawRem[h.id]
    if (typeof d === 'string' && DATE.test(d)) reminded[h.id] = d
  }
  return { version: 1, habits, done, ...(Object.keys(reminded).length ? { reminded } : {}) }
}

export const isScheduled = (habit: Habit, date: string): boolean => habit.days.includes(weekdayOf(date))
export const isDone = (c: Checkins, id: string, date: string): boolean => !!c.done[id]?.includes(date)

/** The same checkins with one habit done / not done on a date (dates stay newest first, capped). */
export function withCheck(c: Checkins, id: string, date: string, done: boolean): Checkins {
  if (!c.habits.some((h) => h.id === id) || !DATE.test(date) || isDone(c, id, date) === done) return c
  const cur = c.done[id] ?? []
  const next = done
    ? [...cur, date].sort().reverse().slice(0, HABIT_DATES_MAX)
    : cur.filter((d) => d !== date)
  const all = { ...c.done }
  if (next.length) all[id] = next
  else delete all[id]
  return { ...c, done: all }
}

/**
 * The streak: scheduled days in a row that were done, ending today. Today counts once it's done; until then it
 * doesn't break the streak (the day isn't over). Days the habit isn't meant for are skipped.
 */
export function streakOf(habit: Habit, done: readonly string[] | undefined, today: string): number {
  const set = new Set(done ?? [])
  let n = 0
  let date = today
  for (let i = 0; i < HABIT_DATES_MAX; i++, date = addDays(date, -1)) {
    if (!isScheduled(habit, date)) continue
    if (set.has(date)) n++
    else if (date !== today) break
  }
  return n
}

export interface HabitCell {
  date: string
  scheduled: boolean
  done: boolean
  today: boolean
  future: boolean
}

/** `weeks` rows of 7 days (Monday first) ending with this week: the L widget's dots. */
export function habitGrid(habit: Habit, done: readonly string[] | undefined, today: string, weeks = 5): HabitCell[][] {
  const set = new Set(done ?? [])
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7))
  const rows: HabitCell[][] = []
  for (let w = weeks - 1; w >= 0; w--) {
    const start = addDays(monday, -7 * w)
    rows.push(
      Array.from({ length: 7 }, (_, i) => {
        const date = addDays(start, i)
        return {
          date,
          scheduled: isScheduled(habit, date),
          done: set.has(date),
          today: date === today,
          future: date > today
        }
      })
    )
  }
  return rows
}

/** Habits whose reminder time has come today, that are meant for today, not done yet and not reminded today. */
export function dueReminders(c: Checkins, today: string, time: string): Habit[] {
  return c.habits.filter(
    (h) =>
      !!h.remindAt &&
      h.remindAt <= time &&
      isScheduled(h, today) &&
      !isDone(c, h.id, today) &&
      c.reminded?.[h.id] !== today
  )
}

/** The habit a smart-search "done <name>" means: an exact name first, then one starting with the text. */
export function habitByName(habits: readonly Habit[], text: string): Habit | null {
  const q = text.trim().toLowerCase()
  if (!q) return null
  return (
    habits.find((h) => h.name.toLowerCase() === q) ??
    habits.find((h) => h.name.toLowerCase().startsWith(q)) ??
    null
  )
}

/** "Every day", "Weekdays", "Mon, Wed, Fri". */
export function habitDaysLabel(days: readonly number[]): string {
  const set = [...new Set(days)].sort()
  if (set.length === 7) return 'Every day'
  if (set.join() === '1,2,3,4,5') return 'Weekdays'
  if (set.join() === '0,6') return 'Weekends'
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return [...set.filter((d) => d !== 0), ...set.filter((d) => d === 0)].map((d) => names[d]).join(', ')
}
