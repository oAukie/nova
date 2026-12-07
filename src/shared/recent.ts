// "Jump back in": pinned tiles you open often and recently. Used by the hub, the mini dock and the taskbar jump list.
import type { LaunchItem, Section } from './types'
import { openTiles } from './stacks'

const DAY = 86_400_000

/**
 * Frecency: launch count, fading with age. Recency is measured against the latest launch (not the clock), so this
 * stays a pure function of the layout. `boost` (2.5, shared/habits.ts) lifts the tiles you usually open at this
 * time of the week: score × (1 + 2·boost).
 */
export function recentItems(
  sections: Section[],
  limit = 8,
  boost?: Readonly<Record<string, { boost: number } | undefined>>
): LaunchItem[] {
  const launched = sections.flatMap((s) => openTiles(s.items)).filter((i) => i.lastLaunchedAt)
  if (!launched.length) return []
  const latest = Math.max(...launched.map((i) => i.lastLaunchedAt ?? 0))
  return launched
    .map((item) => {
      const ageDays = (latest - (item.lastLaunchedAt ?? 0)) / DAY
      const usual = Math.max(0, Math.min(1, boost?.[item.id]?.boost ?? 0))
      const score =
        ((1 + Math.log2(1 + (item.launchCount ?? 1))) / (1 + ageDays / 3)) * (1 + 2 * usual)
      return { item, score, ageDays }
    })
    .filter((x) => x.ageDays <= 30)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item)
}
