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
