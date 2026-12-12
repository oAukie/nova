// Recent searches (3.1), pure: the last few searches you acted on (opened a result, ran a command, searched the web).
// state/recentSearches.ts keeps them in Nova's own localStorage, shared by the hub and the Quick bar.

export const RECENT_SEARCHES_MAX = 5
export const RECENT_SEARCH_LEN = 100

const tidy = (q: string): string => q.replace(/\s+/g, ' ').trim()

/** A saved list (JSON text or an array) → at most 5 clean entries; anything broken → fewer or none. */
export function cleanRecent(raw: unknown): string[] {
  let list: unknown = raw
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const x of list) {
    if (typeof x !== 'string') continue
    const q = tidy(x)
    if (!q || q.length > RECENT_SEARCH_LEN) continue
    if (out.some((o) => o.toLowerCase() === q.toLowerCase())) continue
    out.push(q)
    if (out.length >= RECENT_SEARCHES_MAX) break
  }
  return out
}

/** Puts a search first (the same text in any case moves up instead of repeating); keeps 5. */
export function addRecent(list: string[], query: string): string[] {
  const q = tidy(query)
  if (!q || q.length > RECENT_SEARCH_LEN) return list
  const rest = list.filter((x) => x.toLowerCase() !== q.toLowerCase())
  return [q, ...rest].slice(0, RECENT_SEARCHES_MAX)
}

export function removeRecent(list: string[], query: string): string[] {
  return list.filter((x) => x !== query)
}
