// Search shortcuts (3.0): a short key in front of a search sends it straight to that site, e.g. "yt lofi" →
// YouTube's results for "lofi". Pure and shared: the page shows the row, main builds the URL it opens from its own
// copy of the settings (the page only ever sends the text typed).
import type { SearchShortcut } from './types'

export const SEARCH_SHORTCUTS_MAX = 30
export const SHORTCUT_NAME_MAX = 40
export const SHORTCUT_URL_MAX = 500
/** The text after the key that reaches the site. */
const TERMS_MAX = 300

/** The starter set (Settings → Behavior can change or remove each one). */
export const DEFAULT_SEARCH_SHORTCUTS: SearchShortcut[] = [
  { key: 'yt', name: 'YouTube', url: 'https://www.youtube.com/results?search_query=%s' },
  { key: 'w', name: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=%s' },
  { key: 'r', name: 'Reddit', url: 'https://www.reddit.com/search/?q=%s' },
  { key: 'st', name: 'Steam store', url: 'https://store.steampowered.com/search/?term=%s' },
  { key: 'tw', name: 'Twitch', url: 'https://www.twitch.tv/search?term=%s' }
]

/** Words Nova's own search commands start with: a shortcut can't take them over. */
export const RESERVED_KEYS = new Set([
  'todo', 'task', 'note', 'remind', 'timer', 'group', 'run', 'profile', 'focus', 'page', 'every', 'rewind',
  'notebook', 'dailies', 'weeklies', 'done', 'panel', 'controller'
])

const KEY = /^[a-z0-9]{1,12}$/

/** "YT" → "yt"; anything but 1–12 letters or digits → null. */
export function cleanShortcutKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const k = raw.trim().toLowerCase()
  return KEY.test(k) ? k : null
}

/** An http(s) address with %s where the search goes, or null. */
export function cleanShortcutUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const u = raw.trim()
  if (!u || u.length > SHORTCUT_URL_MAX || !u.includes('%s') || /\s/.test(u)) return null
  try {
    const parsed = new URL(u.replace(/%s/g, 'x'))
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    if (!parsed.hostname) return null
  } catch {
    return null
  }
  return u
}

export function cleanSearchShortcut(raw: unknown): SearchShortcut | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const key = cleanShortcutKey(r.key)
  const url = cleanShortcutUrl(r.url)
  if (!key || !url || RESERVED_KEYS.has(key)) return null
  const name =
    (typeof r.name === 'string' ? r.name.trim().replace(/\s+/g, ' ').slice(0, SHORTCUT_NAME_MAX) : '') || key
  return { key, name, url }
}

/** Valid ones, each key once (the first wins), at most 30. Not a list → undefined (the starter set applies). */
export function cleanSearchShortcuts(raw: unknown): SearchShortcut[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: SearchShortcut[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const s = cleanSearchShortcut(item)
    if (!s || seen.has(s.key)) continue
    seen.add(s.key)
    out.push(s)
    if (out.length >= SEARCH_SHORTCUTS_MAX) break
  }
  return out
}

export interface ShortcutMatch {
  shortcut: SearchShortcut
  terms: string
  url: string
  /** 'Search YouTube for “lofi”' */
  label: string
}

/** "yt lofi beats" (or "yt: lofi beats") with a "yt" shortcut → its URL for "lofi beats". Needs text after the key. */
export function matchSearchShortcut(query: string, list: SearchShortcut[]): ShortcutMatch | null {
  const m = /^\s*([A-Za-z0-9]{1,12}):?\s+(\S[\s\S]*)$/.exec(query)
  if (!m) return null
  const key = m[1].toLowerCase()
  const shortcut = list.find((s) => s.key === key)
  if (!shortcut) return null
  const terms = m[2].trim().replace(/\s+/g, ' ').slice(0, TERMS_MAX)
  if (!terms) return null
  return {
    shortcut,
    terms,
    url: shortcut.url.replace(/%s/g, encodeURIComponent(terms)),
    label: `Search ${shortcut.name} for “${terms}”`
  }
}
