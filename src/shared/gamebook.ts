// Game notebook (3.0), pure: what a valid gamebook.json looks like. Main cleans everything it reads or is sent.
import type { Gamebook, GamebookEntry } from './types'
import { cleanDailies } from './dailies'

export const NOTES_MAX = 20_000
export const ENTRIES_MAX = 500

/** "steam:730", "epic:Fortnite", "xbox:Name_pub", "riot:valorant.live" or "tile:<id>" for a pinned program. */
const KEY = /^[a-z]{3,8}:[A-Za-z0-9_.!~-]{1,200}$/

export function cleanBookKey(raw: unknown): string | null {
  return typeof raw === 'string' && KEY.test(raw) ? raw : null
}

/** The key for a tile that isn't a library game. */
export function tileBookKey(id: string): string {
  return `tile:${id}`
}

export function cleanNotes(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\r\n/g, '\n').slice(0, NOTES_MAX) : ''
}

/** A clean entry, or null when there's nothing in it (no text, no dailies). */
export function cleanEntry(raw: unknown): GamebookEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const notes = cleanNotes(r.notes)
  const dailies = cleanDailies(r.dailies)
  if (!notes.trim() && !dailies) return null
  const entry: GamebookEntry = { notes }
  if (typeof r.notesAt === 'number' && Number.isFinite(r.notesAt) && r.notesAt > 0) entry.notesAt = r.notesAt
  if (dailies) entry.dailies = dailies
  return entry
}

export function cleanGamebook(raw: unknown): Gamebook {
  const games: Record<string, GamebookEntry> = {}
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).games : null
  if (src && typeof src === 'object') {
    let n = 0
    for (const [k, v] of Object.entries(src)) {
      const key = cleanBookKey(k)
      const entry = key ? cleanEntry(v) : null
      if (!key || !entry) continue
      games[key] = entry
      if (++n >= ENTRIES_MAX) break
    }
  }
  return { version: 1, games }
}

/** The book with one entry replaced (null or empty → removed). A full book (500 games) takes no new ones. */
export function withEntry(book: Gamebook, key: string, entry: GamebookEntry | null): Gamebook {
  const clean = entry ? cleanEntry(entry) : null
  if (clean && !(key in book.games) && Object.keys(book.games).length >= ENTRIES_MAX) return book
  const games = { ...book.games }
  if (clean) games[key] = clean
  else delete games[key]
  return { version: 1, games }
}
