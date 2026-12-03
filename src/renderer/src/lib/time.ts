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

/** When something happened, relative to `today` (YYYY-MM-DD, local): "today 9:40 PM", "Tue 9:40 PM", "Nov 28". */
export function whenShort(ms: number, today: string): string {
  const d = new Date(ms)
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const key = todayKey(d)
  if (key === today) return `today ${t}`
  const days = (Date.parse(`${today}T12:00:00`) - Date.parse(`${key}T12:00:00`)) / 86_400_000
  if (days === 1) return `yesterday ${t}`
  if (days < 6) return `${d.toLocaleDateString([], { weekday: 'short' })} ${t}`
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
