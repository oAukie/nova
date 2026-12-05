// Profile schedules: "use School on weekdays 8:00-15:00". Pure helpers shared by main (src/main/schedule.ts does the
// switching) and the renderer (Settings → Profiles, the title-bar menu).
import type { NovaConfig, ProfileSchedule } from './types'

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/**
 * Is `at` inside the window? A window whose end is before its start runs past midnight and belongs to the day it
 * started on (Fri 22:00-02:00 covers Friday night and early Saturday). Start = end means the whole day.
 */
export function inSchedule(s: ProfileSchedule | undefined, at: Date): boolean {
  if (!s?.on || !s.days.length) return false
  const now = at.getHours() * 60 + at.getMinutes()
  const start = minutes(s.start)
  const end = minutes(s.end)
  const today = at.getDay()
  if (start === end) return s.days.includes(today)
  if (start < end) return s.days.includes(today) && now >= start && now < end
  const yesterday = (today + 6) % 7
  return (s.days.includes(today) && now >= start) || (s.days.includes(yesterday) && now < end)
}

/** The profile whose schedule covers `at` (the first one, if several overlap), or null. */
export function scheduledProfile(config: NovaConfig, at: Date): string | null {
  return config.profiles.find((p) => inSchedule(p.schedule, at))?.id ?? null
}

const clock = (hhmm: string): string => hhmm.replace(/^0(\d)/, '$1')

/** "Every day", "Weekdays", "Weekends", or "Mon, Thu" (week order, Monday first). */
export function daysLabel(days: number[]): string {
  const d = [...days].sort().join(',')
  if (d === '0,1,2,3,4,5,6') return 'Every day'
  if (d === '1,2,3,4,5') return 'Weekdays'
  if (d === '0,6') return 'Weekends'
  return [...days]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((x) => DAY_NAMES[x])
    .join(', ')
}

/** "Weekdays 8:00–15:00", "Every day 9:00–17:00", "Mon, Wed 18:00–20:00". Empty when it's off. */
export function scheduleLabel(s: ProfileSchedule | undefined): string {
  if (!s?.on || !s.days.length) return ''
  const days = daysLabel(s.days)
  return s.start === s.end ? `${days}, all day` : `${days} ${clock(s.start)}–${clock(s.end)}`
}

/** A sensible first schedule for the editor: weekdays, school/work hours. */
export const DEFAULT_SCHEDULE: ProfileSchedule = {
  on: true,
  days: [1, 2, 3, 4, 5],
  start: '08:00',
  end: '15:00'
}
