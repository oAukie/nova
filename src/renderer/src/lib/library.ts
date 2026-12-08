// Backlog tags (2.4) and small helpers for the game page, the Up next shelf and Settings → Storage.
import type { BacklogStatus, GameMeta, LaunchItem, LibraryGame, Section } from '@shared/types'
import { sectionTiles } from '@shared/profiles'
import { libraryKeyOf } from '@shared/games'
import { tileBookKey } from '@shared/gamebook'

export const BACKLOG: { id: BacklogStatus; label: string; hint: string }[] = [
  { id: 'playing', label: 'Playing', hint: 'You’re in the middle of it' },
  {
    id: 'next',
    label: 'Up next',
    hint: 'Shown on the Up next shelf; Surprise me picks these first'
  },
  { id: 'finished', label: 'Finished', hint: 'Done with it' },
  { id: 'dropped', label: 'Dropped', hint: 'Not for you right now' }
]

export const backlogLabel = (s: BacklogStatus | undefined): string =>
  BACKLOG.find((b) => b.id === s)?.label ?? ''

/** Pinned tiles by library key (first tile wins), so Play goes through the tile and its launch count stays right. */
export function pinnedByKey(sections: Section[], library: LibraryGame[]): Map<string, LaunchItem> {
  const map = new Map<string, LaunchItem>()
  for (const s of sections)
    for (const i of sectionTiles(s)) {
      const k = libraryKeyOf(i.target, library)
      if (k && !map.has(k)) map.set(k, i)
    }
  return map
}

/** Library entries that aren't really games (tools, runtimes, soundtracks): in shared/games.ts since 3.0. */
export { NOT_A_GAME } from '@shared/games'

/**
 * The game spotlight's pick (also the adaptive accent's game, 2.6): a pinned game that's running right now, else
 * the one played last (lastPlayed: Steam's time or Nova's last launch, whichever is newer).
 */
export function spotlightGame(
  games: LibraryGame[],
  pinned: Map<string, LaunchItem>,
  running: ReadonlySet<string>,
  lastPlayed: (key: string) => number
): LibraryGame | undefined {
  const playing = games.find((g) => {
    const tile = pinned.get(g.key)
    return !!tile && running.has(tile.id)
  })
  if (playing) return playing
  let best: LibraryGame | undefined
  let bestAt = 0
  for (const g of games) {
    const t = lastPlayed(g.key)
    if (t > bestAt) {
      best = g
      bestAt = t
    }
  }
  return best
}

/** Installed games with a backlog status: Playing first, then Up next, oldest tag first (a queue). */
export function backlogGames(
  games: Record<string, GameMeta> | undefined,
  library: LibraryGame[],
  statuses: BacklogStatus[]
): LibraryGame[] {
  if (!games) return []
  const rank = (g: LibraryGame): number => statuses.indexOf(games[g.key]?.status as BacklogStatus)
  return library
    .filter((g) => rank(g) >= 0)
    .sort(
      (a, b) => rank(a) - rank(b) || (games[a.key]?.statusAt ?? 0) - (games[b.key]?.statusAt ?? 0)
    )
}

/** Minutes played per day for the last `days` days (oldest first), from Nova's own sessions. */
export function minutesPerDay(
  sessions: { start: number; end: number }[],
  days: number,
  now: number
): { day: number; minutes: number }[] {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const out: { day: number; end: number; minutes: number }[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(today.getDate() - i)
    const e = new Date(d)
    e.setDate(d.getDate() + 1) // the next local midnight (a DST day is 23 or 25 hours)
    out.push({ day: d.getTime(), end: e.getTime(), minutes: 0 })
  }
  // A session past midnight counts on each day it touched.
  for (const s of sessions)
    for (const d of out) {
      const overlap = Math.min(s.end, d.end) - Math.max(s.start, d.day)
      if (overlap > 0) d.minutes += overlap / 60_000
    }
  return out.map((d) => ({ day: d.day, minutes: Math.round(d.minutes) }))
}

/**
 * What can have a notebook and dailies (3.0): every installed library game (by its key), then every pinned program
 * that isn't one ("tile:<id>"), each once.
 */
export function bookTargets(
  sections: Section[],
  library: LibraryGame[]
): { key: string; name: string; tile?: boolean }[] {
  const out: { key: string; name: string; tile?: boolean }[] = library.map((g) => ({ key: g.key, name: g.name }))
  const seen = new Set(out.map((o) => o.key))
  for (const s of sections)
    for (const i of sectionTiles(s)) {
      if ((i.kind !== 'app' && i.kind !== 'game') || libraryKeyOf(i.target, library)) continue
      const key = tileBookKey(i.id)
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ key, name: i.name, tile: true })
    }
  return out
}
