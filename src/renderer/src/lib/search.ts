// Search box matching, "On this PC" results, and the "Jump back in" row.
import type { LaunchItem, LibraryGame, Section, StartApp } from '@shared/types'
import { gameKey } from '@shared/games'

const WORDS = /[\s\-_.:&+/()]+/

/** How well `name` matches `q` (lowercase): 0 starts with it, 1 a word starts with it, 2 initials, 3 contains; -1 no match. */
export function matchScore(name: string, q: string): number {
  const n = name.toLowerCase()
  if (n.startsWith(q)) return 0
  const words = n.split(WORDS).filter(Boolean)
  if (words.some((w) => w.startsWith(q))) return 1
  // "gta" → Grand Theft Auto, "vsc" → Visual Studio Code
  if (
    q.length >= 2 &&
    words
      .map((w) => w[0])
      .join('')
      .startsWith(q)
  )
    return 2
  if (n.includes(q)) return 3
  return -1
}

/** A site's address without the scheme and "www.", e.g. "github.com/settings". */
function siteOf(target: string): string {
  return target
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '')
}

/** A tile matches by name; a website tile also matches by its address ("github.com" finds the GitHub tile). */
function itemScore(item: LaunchItem, q: string): number {
  const byName = matchScore(item.name, q)
  if (item.kind !== 'web') return byName
  const site = siteOf(item.target)
  const bySite = site.startsWith(q.replace(/^https?:\/\//, '').replace(/^www\./, '')) ? 0 : -1
  return byName < 0 ? bySite : bySite < 0 ? byName : Math.min(byName, bySite)
}

/** Pinned sections with only their matching items, best matches first. */
export function filterSections(sections: Section[], query: string): Section[] {
  const q = query.trim().toLowerCase()
  if (!q) return sections
  return sections
    .map((s) => ({
      ...s,
      items: s.items
        .map((item) => ({ item, score: itemScore(item, q) }))
        .filter((x) => x.score >= 0)
        .sort((a, b) => a.score - b.score)
        .map((x) => x.item)
    }))
    .filter((s) => s.items.length > 0)
}

const FOUND_APP = 'found:app:'
const FOUND_GAME = 'found:game:'

/** For a search result that isn't pinned: what to ask the main process to open. */
export function foundKey(id: string): { kind: 'app' | 'game'; key: string } | null {
  if (id.startsWith(FOUND_GAME)) return { kind: 'game', key: id.slice(FOUND_GAME.length) }
  if (id.startsWith(FOUND_APP)) return { kind: 'app', key: id.slice(FOUND_APP.length) }
  return null
}

/** A Steam/Epic library game as an unpinned (transient) tile; launching it goes through 'found:launch'. */
export function libraryItem(g: LibraryGame): LaunchItem {
  return {
    id: FOUND_GAME + g.key,
    kind: 'game',
    name: g.name,
    target: g.target,
    cover: g.cover,
    hero: g.hero,
    logo: g.logo,
    icon: g.icon,
    source: g.source
  }
}

/** Start menu apps and Steam/Epic games that match but aren't pinned yet. */
export function findOnPc(
  query: string,
  sections: Section[],
  apps: StartApp[],
  library: LibraryGame[],
  limit = 14
): LaunchItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const pinnedTargets = new Set<string>()
  const pinnedNames = new Set<string>()
  const pinnedGames = new Set<string>()
  for (const s of sections) {
    for (const i of s.items) {
      pinnedTargets.add(i.target.toLowerCase())
      if (i.startMenuName) pinnedNames.add(i.startMenuName.toLowerCase())
      const k = gameKey(i.target)
      if (k) pinnedGames.add(k)
    }
  }
  const libraryKeys = new Set(library.map((g) => g.key))
  const hits: { item: LaunchItem; score: number }[] = []

  for (const g of library) {
    if (pinnedGames.has(g.key)) continue
    const score = matchScore(g.name, q)
    if (score < 0) continue
    hits.push({ score, item: libraryItem(g) })
  }
  for (const a of apps) {
    if (pinnedTargets.has(a.appId.toLowerCase()) || pinnedNames.has(a.name.toLowerCase())) continue
    const k = gameKey(a.appId)
    if (k && (libraryKeys.has(k) || pinnedGames.has(k))) continue // the library entry (with art) covers it
    if (/^uninstall/i.test(a.name) && !q.startsWith('uninst')) continue
    const score = matchScore(a.name, q)
    if (score < 0) continue
    hits.push({
      score,
      item: {
        id: FOUND_APP + a.appId,
        kind: a.isGame ? 'game' : 'app',
        name: a.name,
        target: a.appId,
        icon: a.icon,
        source: a.source,
        startMenuName: a.name
      }
    })
  }

  hits.sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name))
  const seen = new Set<string>()
  const out: LaunchItem[] = []
  for (const { item } of hits) {
    const name = item.name.toLowerCase()
    if (seen.has(name)) continue
    seen.add(name)
    out.push(item)
    if (out.length >= limit) break
  }
  return out
}

const DAY = 86_400_000

/**
 * "Jump back in": pinned tiles you open often and recently. Recency is measured against the latest launch
 * (not the clock), so this stays a pure function of the layout.
 */
export function recentItems(sections: Section[], limit = 8): LaunchItem[] {
  const launched = sections.flatMap((s) => s.items).filter((i) => i.lastLaunchedAt)
  if (!launched.length) return []
  const latest = Math.max(...launched.map((i) => i.lastLaunchedAt ?? 0))
  return launched
    .map((item) => {
      const ageDays = (latest - (item.lastLaunchedAt ?? 0)) / DAY
      const score = (1 + Math.log2(1 + (item.launchCount ?? 1))) / (1 + ageDays / 3)
      return { item, score, ageDays }
    })
    .filter((x) => x.ageDays <= 30)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item)
}
