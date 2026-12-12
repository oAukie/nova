// Smart search: what the search box can answer or do by itself, shown as the first result.
//   math         "12*(3+4)", "2^10", "sqrt(81)", "15% of 80", "120 + 15%"
//   conversions  "5 km in mi", "100f to c", "2.5 gb in mb", "90 min in h", "60 mph in km/h"
//   actions      "settings", "edit", "dock", "screen time", "profile work", "timer start", "focus 50",
//                "todo buy milk", "note call mom", "group work mode", "work mode" (on/off for this profile),
//                "shortcuts", "seconds" / "show seconds" / "hide seconds" (the big clock),
//                "my week" / "last week", "rewind" / "rewind november" / "rewind 2026", "copy last screenshot"
//   reminders    "remind me in 20 min to …", "timer 5m", "raid at 9pm", "every tue 8pm reset" (lib/reminders.ts)
//   shortcuts    "yt lofi", "w black holes" (3.0, Settings → Behavior → Search shortcuts; shared/searchKeys.ts)
// Pure (no window.api): App runs the action it returns. Math is parsed by hand; nothing is ever eval'd.
import type { GameEvent, RecapAsk, SearchShortcut } from '@shared/types'
import { matchSearchShortcut } from '@shared/searchKeys'
import { daysLabel } from '@shared/schedule'
import { parseReminder } from './reminders'

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december'
]

export type SmartAction =
  | { type: 'event'; event: Omit<GameEvent, 'id'>; at: number }
  | { type: 'shortcuts' }
  | { type: 'settings' }
  | { type: 'storage' }
  | { type: 'edit' }
  | { type: 'dock' }
  | { type: 'panel' }
  | { type: 'controller' }
  | { type: 'game'; key: string }
  | { type: 'side'; on?: boolean }
  | { type: 'screen-time' }
  | { type: 'profile'; id: string; name: string }
  /** 3.0: one of the active profile's pages ("page play"). */
  | { type: 'page'; id: string; name: string }
  | { type: 'timer'; command: 'start' | 'pause' | 'reset' | 'skip' }
  | { type: 'focus'; preset: '25/5' | '50/10' | '90/15' }
  | { type: 'todo'; text: string }
  | { type: 'note'; text: string }
  | { type: 'group'; id: string; name: string }
  | { type: 'work-mode'; on: boolean }
  | { type: 'clock-seconds'; on: boolean }
  | { type: 'recap'; period: RecapAsk }
  | { type: 'copy-shot' }
  /** 3.0: a search shortcut. Main matches the same text again and opens the site. */
  | { type: 'web-shortcut'; query: string; name: string }
  /** 3.0: a game's notebook or dailies ("notebook valorant", "dailies genshin"). */
  | { type: 'notebook'; key: string; name: string; part: 'notebook' | 'dailies' }
  /** 3.0: a habit done today ("done workout"). */
  | { type: 'habit'; id: string; name: string }

export type SmartResult = (
  | { kind: 'calc'; copy: string }
  | { kind: 'convert'; copy: string }
  | { kind: 'action'; action: SmartAction }
) & {
  title: string
  detail: string
  /**
   * First in the results (Enter runs it). Bare one-word commands ("settings", "edit", "dock") come after your
   * tiles instead, so a tile with that name still opens on Enter.
   */
  top: boolean
}

export interface SmartContext {
  profiles: { id: string; name: string }[]
  activeProfile: string
  /** The current profile has Work Mode on. */
  workMode: boolean
  /** The big clock shows seconds (Settings → Look). */
  clockSeconds?: boolean
  groups: { id: string; name: string }[]
  /** Commands that only make sense when that feature is on. */
  hasDock: boolean
  hasScreenTime: boolean
  hasTimer: boolean
  /** When the query was typed (reminders count from here). */
  now: number
  /** The clock's format, for the times reminders show (none = the language's own). */
  hourCycle?: 'h12' | 'h23'
  /** Search shortcuts (3.0): "yt lofi". */
  searchShortcuts?: SearchShortcut[]
  /** Games and programs that can have a notebook (3.0, lib/library bookTargets). */
  books?: { key: string; name: string }[]
  /** Habits (3.0 habit tracker): "done workout". */
  habits?: { id: string; name: string }[]
  /** The active profile's pages (3.0): "page play". */
  pages?: { id: string; name: string }[]
  /** The page on screen. */
  activePage?: string
}

/** "3:42 PM" / "15:42" (with seconds for short timers). */
function timeText(t: number, hourCycle: SmartContext['hourCycle'], seconds = false): string {
  return new Date(t).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    ...(hourCycle ? { hourCycle } : {})
  })
}

/** "Today", "Tomorrow", "Sat", "Dec 12". */
function dayText(t: number, now: number): string {
  const days = Math.round(
    (new Date(t).setHours(12, 0, 0, 0) - new Date(now).setHours(12, 0, 0, 0)) / 86_400_000
  )
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  const d = new Date(t)
  return days > 1 && days < 7
    ? d.toLocaleDateString([], { weekday: 'short' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function reminderResult(q: string, ctx: SmartContext): SmartResult | null {
  const r = parseReminder(q, ctx.now)
  if (!r) return null
  const { event, at } = r
  const action: SmartAction = { type: 'event', event, at }
  const when = event.when
  if (when.kind === 'weekly') {
    const [h, m] = when.time.split(':').map(Number)
    const time = timeText(new Date(2000, 0, 1, h, m).getTime(), ctx.hourCycle)
    return {
      kind: 'action',
      action,
      title: `Every ${daysLabel(when.days)} at ${time}: ${event.name}`,
      detail: `${event.reminder ? 'Weekly reminder' : 'Weekly event'} · Next: ${dayText(at, ctx.now)} · Windows notification`,
      top: r.sure
    }
  }
  const soon = at - ctx.now < 10 * 60_000
  const time = `${dayText(at, ctx.now)} · ${timeText(at, ctx.hourCycle, event.reminder === 'timer' && soon)}`
  if (event.reminder === 'timer')
    return {
      kind: 'action',
      action,
      title: `Start a ${event.name}`,
      detail: `Goes off ${time} · Windows notification`,
      top: true
    }
  return {
    kind: 'action',
    action,
    title: event.reminder ? `Remind me: ${event.name}` : `Add event: ${event.name}`,
    detail: `${time} · Windows notification`,
    top: r.sure
  }
}

/**
 * When Enter is pressed on a reminder: parse the query again from this moment ("in 20 min" counts from now, not from
 * when it was typed). Falls back to what was shown.
 */
export function reminderNow(
  query: string,
  shown: { event: Omit<GameEvent, 'id'>; at: number }
): { event: Omit<GameEvent, 'id'>; at: number; now: number } {
  const now = Date.now()
  const fresh = query.trim() ? parseReminder(query.trim(), now) : null
  return { event: fresh?.event ?? shown.event, at: fresh?.at ?? shown.at, now }
}

/** The confirmation after a reminder / timer / event was added: "Timer set: goes off at 3:42:10 PM". */
export function eventConfirmation(
  event: Omit<GameEvent, 'id'>,
  at: number,
  now: number,
  hourCycle?: SmartContext['hourCycle']
): string {
  const when = event.when
  if (when.kind === 'weekly') {
    const [h, m] = when.time.split(':').map(Number)
    const time = timeText(new Date(2000, 0, 1, h, m).getTime(), hourCycle)
    return `${event.reminder ? 'Weekly reminder' : 'Weekly event'} set: every ${daysLabel(when.days)} at ${time}`
  }
  const soon = at - now < 10 * 60_000
  const day = dayText(at, now)
  const time = timeText(at, hourCycle, event.reminder === 'timer' && soon)
  if (event.reminder === 'timer') return `Timer set: goes off at ${time}`
  const label = `${day === 'Today' ? '' : `${day} `}${time}`
  return event.reminder
    ? `Reminder set for ${label}: ${event.name}`
    : `Added ${event.name}: ${label}`
}

// ---------------------------------------------------------------- numbers

/** 12 significant digits, no float noise ("0.1+0.2" → 0.3), thousands separators for display. */
export function formatNumber(v: number, decimals = 10): string {
  if (!Number.isFinite(v)) return String(v)
  const clean = Number(v.toPrecision(12))
  if (Math.abs(clean) >= 1e15 || (clean !== 0 && Math.abs(clean) < 1e-9))
    return clean.toExponential(6).replace(/\.?0+e/, 'e')
  return clean.toLocaleString('en-US', { maximumFractionDigits: decimals })
}

const plain = (v: number, decimals = 10): string =>
  String(Number(Number(v.toPrecision(12)).toFixed(decimals)))

// ---------------------------------------------------------------- math

type Tok = { t: 'num'; v: number } | { t: 'op'; v: string } | { t: 'id'; v: string }

const FUNCS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log
}
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E }

function tokenize(src: string): Tok[] | null {
  const s = src
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
  const out: Tok[] = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (c === ' ') {
      i++
    } else if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i))
      if (!m) return null
      out.push({ t: 'num', v: Number(m[0]) })
      i += m[0].length
    } else if ('+-*/^%()'.includes(c)) {
      out.push({ t: 'op', v: c })
      i++
    } else if (/[a-z]/i.test(c)) {
      const m = /^[a-z]+/i.exec(s.slice(i))!
      const id = m[0].toLowerCase()
      if (id === 'x')
        out.push({ t: 'op', v: '*' }) // "3 x 4"
      else out.push({ t: 'id', v: id })
      i += m[0].length
    } else {
      return null
    }
  }
  return out
}

/** Recursive descent: expr → term (± term)*, term → unary (*|/ unary)*, unary → -unary | power, power → postfix (^ unary)? */
function parse(tokens: Tok[]): number | null {
  let pos = 0
  const peek = (): Tok | undefined => tokens[pos]
  const isOp = (v: string): boolean => peek()?.t === 'op' && peek()!.v === v

  function expr(): number {
    let v = term()
    while (isOp('+') || isOp('-')) {
      const op = tokens[pos++].v
      // "120 + 15%" means 120 plus 15% of 120.
      const pct = percentAhead()
      const r = term()
      v = pct ? (op === '+' ? v * (1 + r) : v * (1 - r)) : op === '+' ? v + r : v - r
    }
    return v
  }
  /** True when the next term is a bare "<number>%" (then + and - work on percentages of the left side). */
  function percentAhead(): boolean {
    const a = tokens[pos]
    const b = tokens[pos + 1]
    const c = tokens[pos + 2]
    return (
      a?.t === 'num' &&
      b?.t === 'op' &&
      b.v === '%' &&
      (!c || (c.t === 'op' && '+-)'.includes(c.v)))
    )
  }
  function term(): number {
    let v = unary()
    while (isOp('*') || isOp('/')) {
      const op = tokens[pos++].v
      const r = unary()
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  function unary(): number {
    if (isOp('-')) {
      pos++
      return -unary()
    }
    if (isOp('+')) {
      pos++
      return unary()
    }
    return power()
  }
  function power(): number {
    const base = postfix()
    if (isOp('^')) {
      pos++
      return base ** unary()
    }
    return base
  }
  function postfix(): number {
    let v = primary()
    while (isOp('%')) {
      pos++
      v /= 100
    }
    return v
  }
  function primary(): number {
    const tok = tokens[pos++]
    if (!tok) throw new Error('end')
    if (tok.t === 'num') return tok.v
    if (tok.t === 'op' && tok.v === '(') {
      const v = expr()
      if (!isOp(')')) throw new Error(')')
      pos++
      return v
    }
    if (tok.t === 'id') {
      if (tok.v in CONSTS) return CONSTS[tok.v]
      const fn = FUNCS[tok.v]
      if (fn) {
        if (isOp('(')) {
          pos++
          const v = expr()
          if (!isOp(')')) throw new Error(')')
          pos++
          return fn(v)
        }
        return fn(unary()) // "sqrt 81"
      }
    }
    throw new Error('token')
  }

  try {
    const v = expr()
    return pos === tokens.length ? v : null
  } catch {
    return null
  }
}

/** Evaluates a math expression; null if it isn't one. Exported for tests. */
export function evaluate(src: string): number | null {
  const pctOf = /^\s*([\d.,]+)\s*%\s*of\s+(.+)$/i.exec(src)
  if (pctOf) {
    const a = evaluate(pctOf[1])
    const b = evaluate(pctOf[2])
    return a === null || b === null ? null : (a / 100) * b
  }
  const tokens = tokenize(src)
  if (!tokens?.length) return null
  const v = parse(tokens)
  return v === null || Number.isNaN(v) ? null : v
}

function calc(q: string): SmartResult | null {
  // Only things that look like math: a digit or constant plus an operator or a function call.
  if (!/[\d)]|\bpi\b/i.test(q)) return null
  if (!/[-+*/^%×÷()]|\bof\b|\bx\b/i.test(q) && !/^\s*[a-z]+\s*\(/i.test(q)) return null
  if (/^\s*-?[\d.,]+\s*$/.test(q)) return null
  if (/^\s*\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\s*$/.test(q)) return null // a date, not a subtraction
  const v = evaluate(q)
  if (v === null) return null
  if (!Number.isFinite(v))
    return { kind: 'calc', title: '= ∞', detail: 'That divides by zero', copy: '', top: true }
  return {
    kind: 'calc',
    title: `= ${formatNumber(v)}`,
    detail: `${q.trim()} · Enter to copy`,
    copy: plain(v),
    top: true
  }
}

// ---------------------------------------------------------------- conversions

interface Unit {
  cat: string
  /** Factor to the category's base unit (temperatures use toBase/fromBase). */
  f: number
  label: string
}

const U: Record<string, Unit> = {}
function units(cat: string, list: [string[], number, string][]): void {
  for (const [names, f, label] of list) for (const n of names) U[n] = { cat, f, label }
}
units('length', [
  [['mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres'], 0.001, 'mm'],
  [['cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'], 0.01, 'cm'],
  [['m', 'meter', 'meters', 'metre', 'metres'], 1, 'm'],
  [['km', 'kilometer', 'kilometers', 'kilometre', 'kilometres'], 1000, 'km'],
  [['in', 'inch', 'inches', '"'], 0.0254, 'in'],
  [['ft', 'foot', 'feet', "'"], 0.3048, 'ft'],
  [['yd', 'yard', 'yards'], 0.9144, 'yd'],
  [['mi', 'mile', 'miles'], 1609.344, 'mi'],
  [['nmi', 'nautical mile', 'nautical miles'], 1852, 'nmi']
])
units('mass', [
  [['mg', 'milligram', 'milligrams'], 1e-6, 'mg'],
  [['g', 'gram', 'grams'], 0.001, 'g'],
  [['kg', 'kilo', 'kilos', 'kilogram', 'kilograms'], 1, 'kg'],
  [['t', 'tonne', 'tonnes', 'metric ton', 'metric tons'], 1000, 't'],
  [['oz', 'ounce', 'ounces'], 0.028349523125, 'oz'],
  [['lb', 'lbs', 'pound', 'pounds'], 0.45359237, 'lb'],
  [['st', 'stone', 'stones'], 6.35029318, 'st']
])
units('volume', [
  [['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'], 0.001, 'ml'],
  [['l', 'liter', 'liters', 'litre', 'litres'], 1, 'L'],
  [['tsp', 'teaspoon', 'teaspoons'], 0.00492892159375, 'tsp'],
  [['tbsp', 'tablespoon', 'tablespoons'], 0.01478676478125, 'tbsp'],
  [['floz', 'fl oz', 'fluid ounce', 'fluid ounces'], 0.0295735295625, 'fl oz'],
  [['cup', 'cups'], 0.2365882365, 'cups'],
  [['pt', 'pint', 'pints'], 0.473176473, 'pt'],
  [['qt', 'quart', 'quarts'], 0.946352946, 'qt'],
  [['gal', 'gallon', 'gallons'], 3.785411784, 'gal']
])
units('data', [
  [['bit', 'bits'], 1 / 8, 'bits'],
  [['b', 'byte', 'bytes'], 1, 'B'],
  [['kb', 'kilobyte', 'kilobytes'], 1e3, 'KB'],
  [['mb', 'megabyte', 'megabytes'], 1e6, 'MB'],
  [['gb', 'gigabyte', 'gigabytes'], 1e9, 'GB'],
  [['tb', 'terabyte', 'terabytes'], 1e12, 'TB'],
  [['kib'], 1024, 'KiB'],
  [['mib'], 1024 ** 2, 'MiB'],
  [['gib'], 1024 ** 3, 'GiB'],
  [['tib'], 1024 ** 4, 'TiB']
])
units('time', [
  [['ms', 'millisecond', 'milliseconds'], 0.001, 'ms'],
  [['s', 'sec', 'secs', 'second', 'seconds'], 1, 's'],
  [['min', 'mins', 'minute', 'minutes'], 60, 'min'],
  [['h', 'hr', 'hrs', 'hour', 'hours'], 3600, 'h'],
  [['d', 'day', 'days'], 86400, 'days'],
  [['wk', 'week', 'weeks'], 604800, 'weeks'],
  [['yr', 'year', 'years'], 31557600, 'years']
])
units('speed', [
  [['m/s', 'mps'], 1, 'm/s'],
  [['km/h', 'kmh', 'kph', 'kmph'], 1 / 3.6, 'km/h'],
  [['mph', 'mi/h'], 0.44704, 'mph'],
  [['kn', 'kt', 'knot', 'knots'], 0.514444444, 'kn'],
  [['ft/s', 'fps'], 0.3048, 'ft/s']
])
units('temp', [
  [['c', '°c', 'celsius', 'degc'], 0, '°C'],
  [['f', '°f', 'fahrenheit', 'degf'], 0, '°F'],
  [['k', 'kelvin'], 0, 'K']
])

const toKelvin = (v: number, u: string): number =>
  u === '°C' ? v + 273.15 : u === '°F' ? ((v - 32) * 5) / 9 + 273.15 : v
const fromKelvin = (k: number, u: string): number =>
  u === '°C' ? k - 273.15 : u === '°F' ? ((k - 273.15) * 9) / 5 + 32 : k

function unitOf(raw: string): Unit | undefined {
  const k = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^degrees? /, 'deg')
  return U[k] ?? U[k.replace(/^deg/, '')] ?? U[k.replace(/ /g, '')]
}

/** "5 km in mi" → the converted value; null if the query isn't a conversion. Exported for tests. */
export function convert(q: string): { value: number; from: Unit; to: Unit; amount: number } | null {
  const m =
    /^\s*(-?[\d.,]+)\s*([a-z°"'/ ]+?)\s+(?:to|in|into|as|->|=)\s+([a-z°"'/ ]+?)\s*\??$/i.exec(q)
  if (!m) return null
  const amount = Number(m[1].replace(/,/g, ''))
  const from = unitOf(m[2])
  const to = unitOf(m[3])
  if (!Number.isFinite(amount) || !from || !to || from.cat !== to.cat) return null
  const value =
    from.cat === 'temp'
      ? fromKelvin(toKelvin(amount, from.label), to.label)
      : (amount * from.f) / to.f
  return { value, from, to, amount }
}

function conversion(q: string): SmartResult | null {
  const r = convert(q)
  if (!r) return null
  const unit = (u: Unit): string => (u.cat === 'temp' ? u.label : ` ${u.label}`)
  return {
    kind: 'convert',
    title: `${formatNumber(r.value, 4)}${unit(r.to)}`,
    detail: `${formatNumber(r.amount)}${unit(r.from)} · Enter to copy`,
    copy: plain(r.value, 6),
    top: true
  }
}

// ---------------------------------------------------------------- actions

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ')

/** Best name match: exact, then starts with, then contains. */
function byName<T extends { name: string }>(list: T[], q: string): T | undefined {
  const n = norm(q)
  if (!n) return undefined
  return (
    list.find((x) => norm(x.name) === n) ??
    list.find((x) => norm(x.name).startsWith(n)) ??
    list.find((x) => norm(x.name).includes(n))
  )
}

function action(q: string, ctx: SmartContext): SmartResult | null {
  const n = norm(q)
  const act = (title: string, detail: string, a: SmartAction, top = true): SmartResult => ({
    kind: 'action',
    title,
    detail,
    action: a,
    top
  })

  if (/^(open )?settings$/.test(n))
    return act('Open Nova Settings', 'Command', { type: 'settings' }, n !== 'settings')
  if (/^(game )?(storage|sizes)$|^(disk|drive) space$|^what takes (up )?space$/.test(n))
    return act('Game storage', 'Installed games by size · Settings', { type: 'storage' }, false)

  // 2.5: your week / Rewind, and copying the newest screenshot.
  if (/^(my|this) week$|^week so far$/.test(n))
    return act('Your week so far', 'Game time, top games, highlights', {
      type: 'recap',
      period: { kind: 'week', back: 0 }
    })
  if (/^last week$|^(my )?week(ly)? recap$/.test(n))
    return act('Your last week', 'Game time, top games, highlights', {
      type: 'recap',
      period: { kind: 'week', back: 1 }
    })
  const rewind = /^(?:my |monthly )?rewind(?: (\w+))?$|^(\d{4}) rewind$/.exec(n)
  if (rewind) {
    const word = rewind[1] ?? rewind[2]
    if (!word)
      return act('Rewind', 'Last month in games', { type: 'recap', period: { kind: 'month' } })
    if (/^\d{4}$/.test(word))
      return act(`Rewind ${word}`, 'Your year in games', {
        type: 'recap',
        period: { kind: 'year', year: Number(word) }
      })
    const month = word.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(word)) + 1 : 0
    if (month > 0)
      return act(
        `Rewind ${MONTHS[month - 1][0].toUpperCase()}${MONTHS[month - 1].slice(1)}`,
        'That month in games',
        { type: 'recap', period: { kind: 'month', month } }
      )
  }
  // 3.0: a game's notebook / dailies.
  const book = /^(notebook|game notes|dailies|weeklies)(?: (?:for|of))? (.+)$/.exec(n)
  if (book && ctx.books?.length) {
    const g = byName(ctx.books, book[2])
    const part = book[1] === 'dailies' || book[1] === 'weeklies' ? 'dailies' : 'notebook'
    if (g)
      return act(
        part === 'notebook' ? `${g.name} notebook` : `${g.name} dailies`,
        part === 'notebook' ? 'Your notes for this game' : 'What’s left before the reset',
        { type: 'notebook', key: g.key, name: g.name, part }
      )
  }
  // 3.0: a habit done today.
  const habit = /^(?:done|did|finished|check(?: off)?) (.+)$/.exec(n)
  if (habit && ctx.habits?.length) {
    const h = byName(ctx.habits, habit[1])
    if (h)
      return act(`Mark “${h.name}” done`, 'Habit · today', {
        type: 'habit',
        id: h.id,
        name: h.name
      })
  }
  if (
    /^copy (the )?(last|latest|newest|my last) (screenshot|screen ?shot|capture)$|^copy screenshot$/.test(
      n
    )
  )
    return act('Copy my newest screenshot', 'To the clipboard', { type: 'copy-shot' })
  if (/^edit( layout)?$/.test(n))
    return act(
      'Edit layout',
      'Rename, reorder, drag between sections',
      { type: 'edit' },
      n !== 'edit'
    )
  if (ctx.hasDock && /^(mini )?dock$|^(show|hide|toggle) (the )?(mini )?dock$/.test(n))
    return act('Show or hide the mini dock', 'The floating bar', { type: 'dock' }, n !== 'dock')
  if (
    /^(the )?(in[- ]?game |game )?panel$|^(show|open|toggle) (the )?(in[- ]?game |game )?panel$|^game ?overlay$/.test(
      n
    )
  )
    return act(
      'Open the in-game panel',
      'Notes, dailies, timer and music over your game',
      { type: 'panel' }
    ) // 3.1: plain "panel" too (Control Panel & co. follow right after)
  if (
    /^(the )?(controller|gamepad|couch|tv)( view| mode)?$|^(open|show) (the )?(controller|gamepad|tv) (view|mode)$/.test(
      n
    )
  )
    return act(
      'Controller view',
      'Big covers you can drive with a controller',
      { type: 'controller' },
      n !== 'controller'
    )
  const side =
    /^(?:(show|open|turn on|hide|close|turn off) )?(?:the )?side ?screen(?: (on|off))?$/.exec(n)
  if (side) {
    const word = side[2] ?? side[1]
    const on = word === undefined ? undefined : /^(show|open|turn on|on)$/.test(word)
    return act(
      on === undefined
        ? 'Side screen'
        : on
          ? 'Turn the side screen on'
          : 'Turn the side screen off',
      'One of your pages, full size on another monitor',
      on === undefined ? { type: 'side' } : { type: 'side', on },
      true
    )
  }
  if (ctx.hasScreenTime && /^screen ?time$/.test(n))
    return act('Screen time', 'Jump to the widget', { type: 'screen-time' }, false)

  const work =
    /^(?:work|study|school|distraction[- ]free) ?mode(?: (on|off))?$|^(?:no|hide) distractions$/.exec(
      n
    )
  if (work) {
    const on = work[1] ? work[1] === 'on' : !ctx.workMode
    return act(
      on ? 'Turn Work Mode on' : 'Turn Work Mode off',
      on ? 'Hide games and distractions in this profile' : 'Show everything again in this profile',
      { type: 'work-mode', on },
      // Bare "work mode" comes after your tiles, so a launch group called "Work mode" still opens on Enter.
      !!work[1]
    )
  }

  const pg = /^(?:page|go to page|go to) (.+)$/.exec(n)
  if (pg && ctx.pages?.length) {
    const p = byName(ctx.pages, pg[1])
    if (p)
      return act(
        p.id === ctx.activePage ? `${p.name} is the page on screen` : `Go to ${p.name}`,
        'Page',
        { type: 'page', id: p.id, name: p.name },
        n.startsWith('page ')
      )
  }

  const prof = /^(?:profile|switch to|use) (.+)$/.exec(n)
  if (prof) {
    const p = byName(ctx.profiles, prof[1])
    if (p) {
      return p.id === ctx.activeProfile
        ? act(`${p.name} is the current profile`, 'Profile', {
            type: 'profile',
            id: p.id,
            name: p.name
          })
        : act(`Switch to ${p.name}`, 'Profile', { type: 'profile', id: p.id, name: p.name })
    }
  }

  if (ctx.hasTimer) {
    const timer = /^(?:timer|pomodoro) (start|pause|stop|reset|skip)$/.exec(n)
    if (timer) {
      const command =
        timer[1] === 'stop' ? 'pause' : (timer[1] as 'start' | 'pause' | 'reset' | 'skip')
      const label = {
        start: 'Start',
        pause: 'Pause',
        reset: 'Reset',
        skip: 'Skip to the next part of'
      }[command]
      return act(`${label} the focus timer`, 'Focus', { type: 'timer', command })
    }
    const focus = /^focus(?: (25|50|90))?$/.exec(n)
    if (focus) {
      const preset = ({ '25': '25/5', '50': '50/10', '90': '90/15' } as const)[
        (focus[1] ?? '25') as '25' | '50' | '90'
      ]
      return act(
        `Focus for ${preset.split('/')[0]} minutes`,
        `${preset.split('/')[1]}-minute breaks · Starts now`,
        { type: 'focus', preset },
        !!focus[1]
      )
    }
  }

  const secs =
    /^(?:(show|hide) )?(?:the )?(?:clock )?seconds(?: on the clock)?(?: (on|off))?$/.exec(n)
  if (secs) {
    const on = secs[1] ? secs[1] === 'show' : secs[2] ? secs[2] === 'on' : !ctx.clockSeconds
    return act(
      on ? 'Show seconds on the clock' : 'Hide the clock’s seconds',
      'Clock · Settings → Look',
      { type: 'clock-seconds', on },
      // Bare "seconds" comes after your tiles.
      n !== 'seconds'
    )
  }

  if (/^(keyboard )?shortcuts$|^hotkeys$/.test(n))
    return act('Keyboard shortcuts', 'Every shortcut Nova knows', { type: 'shortcuts' }, false)

  // Reminders before to-dos: "remind me to call mom at 6pm" is a reminder, "remind me to buy milk" a to-do. A loose
  // one ("raid at 9pm") gives way to an explicit command ("note call mom at 6" is a note).
  const reminder = reminderResult(q, ctx)
  if (reminder?.top) return reminder

  const todo = /^(?:todo|to-do|task|remind me to)\s+(.+)$/i.exec(q.trim())
  if (todo)
    return act(`Add to-do: ${todo[1].trim()}`, 'To-do list', { type: 'todo', text: todo[1].trim() })
  const note = /^note\s+(.+)$/i.exec(q.trim())
  if (note)
    return act(`Add note: ${note[1].trim()}`, 'Notes', { type: 'note', text: note[1].trim() })

  const grp = /^(?:group|run) (.+)$/.exec(n)
  if (grp) {
    const g = byName(ctx.groups, grp[1])
    if (g) return act(`Open ${g.name}`, 'Launch group', { type: 'group', id: g.id, name: g.name })
  }
  return reminder
}

/** The smart result for a search, or null. Actions win over math (so "focus 50" isn't arithmetic). */
export function smartQuery(q: string, ctx: SmartContext): SmartResult | null {
  if (!q.trim() || q.length > 200) return null
  const a = action(q, ctx)
  if (a?.top) return a
  // 3.1: Nova's own commands also beat a search shortcut when they aren't first in the list ("go to Play" with a
  // "go" shortcut); only an unsure reminder ("r lofi at 9pm") gives way to the shortcut.
  if (a?.kind === 'action' && a.action.type !== 'event') return a
  return shortcut(q, ctx) ?? a ?? conversion(q) ?? calc(q)
}

/** "yt lofi" → Search YouTube for “lofi” (first in the results). Nova's own commands always win. */
function shortcut(q: string, ctx: SmartContext): SmartResult | null {
  const m = ctx.searchShortcuts?.length ? matchSearchShortcut(q, ctx.searchShortcuts) : null
  if (!m) return null
  return {
    kind: 'action',
    title: m.label,
    detail: `Search shortcut · ${m.shortcut.key}`,
    action: { type: 'web-shortcut', query: q.trim(), name: m.shortcut.name },
    top: true
  }
}
