// Time-of-day helpers shared by the header and the opening animation.

export function greetingFor(hour: number): string {
  if (hour < 5) return 'Up late'
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  if (hour < 22) return 'Good evening'
  return 'Good night'
}

export function greetingLine(name?: string, now = new Date()): string {
  const g = greetingFor(now.getHours())
  return name ? `${g}, ${name}` : g
}

/** Local date as YYYY-MM-DD (used to play the opening animation once per day). */
export function todayKey(now = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d}`
}

const INTRO_KEY = 'nova.introLastPlayed'

/** Whether the opening animation should play this launch. localStorage is only a per-device convenience. */
export function shouldPlayIntro(mode: 'daily' | 'always' | 'off'): boolean {
  if (mode === 'off') return false
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
  if (mode === 'always') return true
  try {
    return localStorage.getItem(INTRO_KEY) !== todayKey()
  } catch {
    return true
  }
}

export function markIntroPlayed(): void {
  try {
    localStorage.setItem(INTRO_KEY, todayKey())
  } catch {
    /* storage unavailable: it just plays again next time */
  }
}

/** A length of time for people: "1 h 42 m", "42 m", "<1 m". */
export function duration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  if (m < 1) return '<1 m'
  if (m < 60) return `${m} m`
  const h = Math.floor(m / 60)
  return m % 60 ? `${h} h ${m % 60} m` : `${h} h`
}

/** How Nova shows times of day (Settings → Look → Clock). No hourCycle = the language's default. */
export interface ClockFormat {
  hourCycle?: 'h12' | 'h23'
  seconds: boolean
}

/** The clock setting → a format: 'auto' follows Windows' own format when Nova could read it. */
export function clockFormat(
  hours: 'auto' | '12' | '24',
  seconds: boolean,
  windows24h: boolean | null
): ClockFormat {
  const h24 = hours === 'auto' ? windows24h : hours === '24'
  return h24 === null ? { seconds } : { hourCycle: h24 ? 'h23' : 'h12', seconds }
}

/** "9:40 PM" or "21:40", following the clock setting. */
export function timeOfDay(d: Date, hourCycle?: ClockFormat['hourCycle']): string {
  return d.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    ...(hourCycle ? { hourCycle } : {})
  })
}

/** The big clock's pieces: "9:40" (or "21:40"), the seconds "07" when shown, and "PM" when 12-hour. */
export function clockParts(
  now: Date,
  f: ClockFormat
): { time: string; seconds: string | null; period: string | null } {
  const parts = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(f.seconds ? { second: '2-digit' } : {}),
    ...(f.hourCycle ? { hourCycle: f.hourCycle } : {})
  }).formatToParts(now)
  let time = ''
  let seconds: string | null = null
  for (const [i, p] of parts.entries()) {
    if (p.type === 'dayPeriod') continue
    if (p.type === 'second') seconds = p.value
    else if (!(p.type === 'literal' && parts[i + 1]?.type === 'second')) time += p.value // drop the ":" before it
  }
  return {
    time: time.trim(),
    seconds,
    period: parts.find((p) => p.type === 'dayPeriod')?.value ?? null
  }
}

/** When something happened, relative to `today` (YYYY-MM-DD, local): "today 9:40 PM", "Tue 9:40 PM", "Nov 28". */
export function whenShort(ms: number, today: string, hourCycle?: ClockFormat['hourCycle']): string {
  const d = new Date(ms)
  const t = timeOfDay(d, hourCycle)
  const key = todayKey(d)
  if (key === today) return `today ${t}`
  const days = (Date.parse(`${today}T12:00:00`) - Date.parse(`${key}T12:00:00`)) / 86_400_000
  if (days === 1) return `yesterday ${t}`
  if (days < 6) return `${d.toLocaleDateString([], { weekday: 'short' })} ${t}`
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** "2 h ago", "3 days ago", "Mar 4" (a file's last change, for the Files group). */
export function changedLabel(at: number, now: number): string {
  if (!at) return ''
  const min = Math.max(0, Math.round((now - at) / 60_000))
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d < 14) return d === 1 ? 'yesterday' : `${d} days ago`
  return new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric', year: d > 300 ? 'numeric' : undefined })
}
