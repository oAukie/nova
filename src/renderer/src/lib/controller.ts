// The controller view's rows (3.0), pure so the unit checks can run them: what's going on (Continue), what you open
// a lot (Jump back in), your pinned games (stacks opened up), installed games you haven't pinned, and everything else
// you pinned. Empty rows are left out. Work Mode is the caller's job (it passes the filtered sections, no library).
import type { GameMeta, LaunchItem, LibraryGame, Section } from '@shared/types'
import { sectionTiles } from '@shared/profiles'
import { libraryKeyOf, NOT_A_GAME } from '@shared/games'
import { recentItems } from '@shared/recent'
import { libraryItem } from './search'

export type PadRowId = 'continue' | 'recent' | 'games' | 'installed' | 'apps'

export interface PadCard {
  /** Unique within the view: `<row>:<tile id>`. */
  id: string
  item: LaunchItem
  /** The library game it opens (art, stats, game page), if any. */
  key: string | null
  /** Drawn as a tall cover (a game) rather than a square tile. */
  tall: boolean
}

export interface PadRow {
  id: PadRowId
  title: string
  cards: PadCard[]
}

export interface PadInput {
  sections: Section[]
  library: LibraryGame[]
  /** Ids of pinned tiles that are running. */
  running: ReadonlySet<string>
  meta: Record<string, GameMeta> | undefined
  /** Jump back in's time-of-week boost (state/habits.ts). */
  habits?: Readonly<Record<string, { boost: number } | undefined>>
}

const CONTINUE_MAX = 12
const RECENT_MAX = 12

export function controllerRows({ sections, library, running, meta, habits }: PadInput): PadRow[] {
  const games = library.filter((g) => !NOT_A_GAME.test(g.name))
  const tiles = sections.flatMap(sectionTiles)
  const keyOf = (i: LaunchItem): string | null => libraryKeyOf(i.target, library)
  const isGame = (i: LaunchItem): boolean => i.kind === 'game' || !!keyOf(i)
  const card = (row: PadRowId, item: LaunchItem, key = keyOf(item)): PadCard => ({
    id: `${row}:${item.id}`,
    item,
    key,
    tall: item.kind === 'game' || !!key
  })
  // A library game as you pinned it (your name / cover), else as the library has it.
  const pinned = new Map<string, LaunchItem>()
  for (const t of tiles) {
    const k = keyOf(t)
    if (k && !pinned.has(k)) pinned.set(k, t)
  }
  const byKey = new Map(games.map((g) => [g.key, g]))
  const asItem = (key: string): LaunchItem | null => {
    const p = pinned.get(key)
    if (p) return p
    const g = byKey.get(key)
    return g ? libraryItem(g) : null
  }

  // Continue: games running now, then the ones tagged Playing, then Up next (oldest tag first).
  const cont: PadCard[] = []
  const seen = new Set<string>()
  const add = (item: LaunchItem | null, key: string | null): void => {
    if (!item || cont.length >= CONTINUE_MAX) return
    const id = key ?? item.id
    if (seen.has(id)) return
    seen.add(id)
    cont.push(card('continue', item, key))
  }
  for (const t of tiles) if (running.has(t.id) && isGame(t)) add(t, keyOf(t))
  const tagged = (status: 'playing' | 'next'): string[] =>
    Object.entries(meta ?? {})
      .filter(([k, m]) => m.status === status && byKey.has(k))
      .sort((a, b) => (a[1].statusAt ?? 0) - (b[1].statusAt ?? 0))
      .map(([k]) => k)
  for (const k of tagged('playing')) add(asItem(k), k)
  for (const k of tagged('next')) add(asItem(k), k)

  const rows: PadRow[] = [
    { id: 'continue', title: 'Continue', cards: cont },
    {
      id: 'recent',
      title: 'Jump back in',
      cards: recentItems(sections, RECENT_MAX, habits)
        .filter((i) => i.kind !== 'stack')
        .map((i) => card('recent', i))
    },
    { id: 'games', title: 'Your games', cards: tiles.filter(isGame).map((i) => card('games', i)) },
    {
      id: 'installed',
      title: 'Installed',
      cards: games
        .filter((g) => !pinned.has(g.key))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((g) => card('installed', libraryItem(g), g.key))
    },
    {
      id: 'apps',
      title: 'Apps & sites',
      cards: tiles.filter((i) => !isGame(i) && i.kind !== 'stack').map((i) => card('apps', i))
    }
  ]
  return rows.filter((r) => r.cards.length > 0)
}

/** Where focus goes in a row after a move: clamped, so short rows keep a valid card. */
export const clampCol = (col: number, row: PadRow | undefined): number =>
  row ? Math.max(0, Math.min(col, row.cards.length - 1)) : 0
