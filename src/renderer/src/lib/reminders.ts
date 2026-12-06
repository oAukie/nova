// Reminders typed into search, turned into game events (src/shared/events.ts does the timing, main notifies):
//   "timer 5m", "5 min timer", "set a timer for 1h 30m"
//   "remind me in 20 min to check the oven", "remind me to stretch in an hour"
//   "remind me at 9pm to call mom", "remind me tomorrow at 9 to pay rent", "remind me saturday to …" (9:00)
//   "raid at 9pm", "raid saturday at 8pm", "pizza in 12 min"           (no "remind me": shown after your tiles)
//   "every tue, thu at 8pm weekly reset", "weekly reset every monday 9:00", "remind me every weekday at 7am to …"
// Pure: `now` comes in, so the same text always gives the same answer (tests, and render stays pure).
import type { EventWhen, GameEvent } from '@shared/types'

export interface ParsedReminder {
  /** The event to save (main gives it an id). */
  event: Omit<GameEvent, 'id'>
  /** When it first goes off (epoch ms). */
  at: number
  /** Typed with "remind me" / "timer": sure enough to go first in the results. */
  sure: boolean
}

const SECOND = 1000
const MINUTE = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000
const MAX_MS = 7 * DAY

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const DAY_WORD = /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/

const pad = (n: number): string => String(n).padStart(2, '0')
/** Local 'YYYY-MM-DDTHH:MM' (plus ':SS' when the seconds matter). */
export function localAt(t: number, seconds: boolean): string {
  const d = new Date(t)
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  return seconds ? `${base}:${pad(d.getSeconds())}` : base
}

/** "20 min", "1h30m", "1 hour and 30 minutes", "90 seconds", "an hour", "half an hour" → ms (null if not a duration). */
export function parseDuration(raw: string): number | null {
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/^half an? hour$/, '30 min')
    .replace(/\ban? (hour|minute|second)\b/g, '1 $1')
    .replace(/\band\b/g, ' ')
  if (!s) return null
  const re = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])\s*/gy
  let ms = 0
  let pos = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    const n = Number(m[1])
    const unit = m[2][0]
    ms += n * (unit === 'h' ? HOUR : unit === 'm' ? MINUTE : SECOND)
    pos = re.lastIndex
  }
  if (pos !== s.length || ms < SECOND || ms > MAX_MS) return null
  return Math.round(ms / SECOND) * SECOND
}

/** "5 min", "1 h 30 min", "45 s". */
export function durationLabel(ms: number): string {
  const s = Math.round(ms / SECOND)
  if (s < 60) return `${s} s`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return [h ? `${h} h` : '', m ? `${m} min` : '', sec && !h ? `${sec} s` : ''].filter(Boolean).join(' ')
}

interface Clock {
  h: number
  m: number
  /** "9" or "9:30" without am/pm: could be morning or evening. */
  loose: boolean
}

/** "9pm", "9:30 am", "21:30", "09:00", "9", "noon", "midnight". */
function parseClock(raw: string): Clock | null {
  const s = raw.trim().toLowerCase().replace(/\./g, '')
  if (s === 'noon') return { h: 12, m: 0, loose: false }
  if (s === 'midnight') return { h: 0, m: 0, loose: false }
  const r = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/.exec(s)
  if (!r) return null
  let h = Number(r[1])
  const m = Number(r[2] ?? 0)
  if (m > 59) return null
  if (r[3]) {
    if (h < 1 || h > 12) return null
    h = (h % 12) + (r[3][0] === 'p' ? 12 : 0)
    return { h, m, loose: false }
  }
  if (h > 23) return null
  // "21:30", "0:15", "09:00" are clearly 24-hour.
  return { h, m, loose: h >= 1 && h <= 12 && !(r[1].length === 2 && r[1][0] === '0') }
}

type DayWord = { kind: 'today' } | { kind: 'tonight' } | { kind: 'tomorrow' } | { kind: 'weekday'; day: number }

function parseDayWord(w: string): DayWord | null {
  if (w === 'today') return { kind: 'today' }
  if (w === 'tonight') return { kind: 'tonight' }
  if (w === 'tomorrow' || w === 'tmrw' || w === 'tmr') return { kind: 'tomorrow' }
  const d = DAY_WORD.exec(w)
  if (d && isDayName(w)) return { kind: 'weekday', day: DAYS.indexOf(d[1]) }
  return null
}

/** "tue", "tues", "tuesday", "tuesdays" (not "tuesdayish"). */
function isDayName(w: string): boolean {
  return /^(sun(day)?|mon(day)?|tue(s|sday)?|wed(s|nesday)?|thu(r|rs|rsday)?|fri(day)?|sat(urday)?)s?$/.test(w)
}

/**
 * "at 9pm", "tomorrow at 9", "saturday 8pm", "on fri at 21:00", "tonight at 10", "tomorrow" (9:00) → the next moment it
 * means after `now`. `needTime`: a bare day ("saturday") isn't enough.
 */
export function parseWhen(raw: string, now: number, needTime: boolean): number | null {
  const words = raw
    .trim()
    .toLowerCase()
    .replace(/,/g, ' ')
    .split(/\s+/)
    .filter((w) => w && w !== 'at' && w !== 'on' && w !== 'this' && w !== '@')
  if (!words.length || words.length > 3) return null
  let day: DayWord | null = null
  const rest: string[] = []
  for (const w of words) {
    const d = parseDayWord(w)
    if (d && !day) day = d
    else rest.push(w)
  }
  // "9 pm" arrives as two words.
  const clock = rest.length ? parseClock(rest.join(' ')) : null
  if (rest.length && !clock) return null
  if (!clock && (needTime || !day)) return null
  const c: Clock = clock ?? { h: 9, m: 0, loose: false }

  const base = new Date(now)
  base.setHours(0, 0, 0, 0)
  const dayStart = (offset: number): Date => {
    const d = new Date(base)
    d.setDate(d.getDate() + offset)
    return d
  }
  let days: Date[]
  if (!day) days = [dayStart(0), dayStart(1)]
  else if (day.kind === 'today' || day.kind === 'tonight') days = [dayStart(0)]
  else if (day.kind === 'tomorrow') days = [dayStart(1)]
  else {
    const ahead = (day.day - base.getDay() + 7) % 7
    days = [dayStart(ahead), dayStart(ahead + 7)]
  }
  // A loose "9": tonight → 9 PM; with a day named → morning first (except 1-6, which are almost always PM);
  // otherwise whichever comes first.
  let hours: number[]
  if (!c.loose) hours = [c.h]
  else if (day?.kind === 'tonight') hours = [c.h % 12 + 12]
  else if (day && c.h <= 6) hours = [c.h % 12 + 12]
  else if (day) hours = [c.h % 12, c.h % 12 + 12]
  else hours = [c.h % 12, c.h % 12 + 12]
  for (const d of days) {
    for (const h of hours) {
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, c.m).getTime()
      if (t > now) return t
    }
  }
  return null
}

/** "day", "weekdays", "weekend", "tue, thu", "mon and wed", "fridays" → days (0 = Sunday); null if not days. */
export function parseDays(raw: string): number[] | null {
  const s = raw.trim().toLowerCase()
  if (/^(day|days|night)$/.test(s)) return [0, 1, 2, 3, 4, 5, 6]
  if (/^week ?days?$/.test(s)) return [1, 2, 3, 4, 5]
  if (/^week ?ends?$/.test(s)) return [0, 6]
  const words = s.split(/\s*(?:,|&|\/|\band\b|\s)\s*/).filter(Boolean)
  if (!words.length) return null
  const out = new Set<number>()
  for (const w of words) {
    if (!isDayName(w)) return null
    out.add(DAYS.indexOf(w.slice(0, 3)))
  }
  return [...out].sort()
}

const tidyName = (s: string): string => {
  const t = s.trim().replace(/^(?:to|about|that)\s+/i, '').replace(/[.!]+$/, '').trim()
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 60)
}

const once = (
  name: string,
  at: number,
  reminder: GameEvent['reminder'],
  seconds: boolean,
  sure: boolean
): ParsedReminder => ({
  event: { name, when: { kind: 'once', at: localAt(at, seconds) }, headsUp: 0, ...(reminder ? { reminder } : {}) },
  at,
  sure
})

/** "8pm" / "20:00" → 'HH:MM' for weekly events (a loose "8" means 8 PM for 1-6, else as typed). */
function weeklyTime(raw: string): string | null {
  const c = parseClock(raw.replace(/^at\s+/i, ''))
  if (!c) return null
  const h = c.loose && c.h <= 6 ? c.h + 12 : c.h
  return `${pad(h)}:${pad(c.m)}`
}

function weekly(name: string, days: number[], time: string, reminder: boolean, now: number): ParsedReminder | null {
  const when: EventWhen = { kind: 'weekly', days, time }
  // First start, for the label.
  const [h, m] = time.split(':').map(Number)
  const base = new Date(now)
  base.setHours(0, 0, 0, 0)
  for (let i = 0; i < 8; i++) {
    const d = new Date(base)
    d.setDate(d.getDate() + i)
    if (!days.includes(d.getDay())) continue
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime()
    if (t > now)
      return { event: { name, when, headsUp: 0, ...(reminder ? { reminder: 'note' as const } : {}) }, at: t, sure: true }
  }
  return null
}

const TIME = String.raw`(?:noon|midnight|\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m?\.?)?)`

/** The reminder or timer `q` asks for, or null. */
export function parseReminder(q: string, now: number): ParsedReminder | null {
  const text = q.trim().replace(/\s+/g, ' ')
  if (!text || text.length > 120) return null
  const lower = text.toLowerCase()

  // ---- timers
  const t1 = /^(?:set (?:a |an )?)?timer (?:for )?(.+)$/i.exec(text) ?? /^(.+?) timer$/i.exec(text)
  if (t1) {
    const ms = parseDuration(t1[1])
    if (ms) return once(`${durationLabel(ms)} timer`, now + ms, 'timer', true, true)
  }

  // ---- every week
  const ev1 = new RegExp(String.raw`^(remind me )?(?:to )?(.+?) every (.+?) (?:at )?(${TIME})$`, 'i').exec(text)
  const ev2 = new RegExp(String.raw`^(remind me )?every (.+?) (?:at )?(${TIME}) (?:to )?(.+)$`, 'i').exec(text)
  for (const [m, nameAt, daysAt, timeAt] of [
    [ev1, 2, 3, 4],
    [ev2, 4, 2, 3]
  ] as const) {
    if (!m) continue
    const days = parseDays(m[daysAt])
    const time = weeklyTime(m[timeAt])
    if (days && time) {
      const r = weekly(tidyName(m[nameAt]), days, time, !!m[1], now)
      if (r) return r
    }
  }

  // ---- "remind me …"
  if (lower.startsWith('remind me')) {
    const rest = text.slice('remind me'.length).trim()
    // "in 20 min to X" / "in an hour"
    const inFirst = /^(?:in|after) (.+?)(?: (?:to|about|that) (.+))?$/i.exec(rest)
    if (inFirst) {
      const ms = parseDuration(inFirst[1])
      if (ms) return once(tidyName(inFirst[2] ?? '') || 'Reminder', now + ms, 'note', true, true)
    }
    // "to X in 20 min"
    const inLast = /^(?:to |about )?(.+) in (.+)$/i.exec(rest)
    if (inLast) {
      const ms = parseDuration(inLast[2])
      if (ms) return once(tidyName(inLast[1]), now + ms, 'note', true, true)
    }
    // "at 9pm to X", "tomorrow at 9 to X", "saturday to X"
    const whenFirst = /^((?:at |on )?[\w:. ]+?) (?:to|about|that) (.+)$/i.exec(rest)
    if (whenFirst) {
      const at = parseWhen(whenFirst[1], now, false)
      if (at) return once(tidyName(whenFirst[2]), at, 'note', false, true)
    }
    const whenOnly = parseWhen(rest, now, false)
    if (whenOnly) return once('Reminder', whenOnly, 'note', false, true)
    // "to X at 9pm", "to X tomorrow"
    const words = rest.split(' ')
    for (let k = Math.min(4, words.length - 1); k >= 1; k--) {
      const at = parseWhen(words.slice(-k).join(' '), now, false)
      if (at) return once(tidyName(words.slice(0, -k).join(' ')), at, 'note', false, true)
    }
    return null
  }

  // ---- "pizza in 12 min", "raid at 9pm", "raid saturday at 8pm" (needs a clear time; shown after your tiles)
  const inLast = /^(.+) in (.+)$/i.exec(text)
  // Not a conversion like "5 km in mi" / "90 min in h".
  if (inLast && !/^[\d.,]+\s*\S*$/.test(inLast[1])) {
    const ms = parseDuration(inLast[2])
    if (ms) return once(tidyName(inLast[1]), now + ms, 'note', true, false)
  }
  const atIdx = Math.max(lower.lastIndexOf(' at '), lower.lastIndexOf(' @ '))
  if (atIdx > 0) {
    const words = text.slice(0, atIdx).split(' ')
    let when = text.slice(atIdx + 1)
    // A day right before "at": "raid saturday at 8pm", "raid on sat at 8pm".
    const last = words[words.length - 1].toLowerCase()
    if (words.length > 1 && parseDayWord(last)) {
      when = `${words.pop()} ${when}`
      if (words.length > 1 && words[words.length - 1].toLowerCase() === 'on') words.pop()
    }
    const at = parseWhen(when, now, true)
    if (at) return once(tidyName(words.join(' ')), at, undefined, false, false)
  }
  return null
}
