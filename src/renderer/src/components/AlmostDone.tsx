// "Almost 100%": installed Steam games where you've unlocked most achievements (70%+ but not all), closest first.
// Shown under the game spotlight; Play opens the game (through its tile when it's pinned).
import { useContext, useMemo } from 'react'
import type { LaunchItem, LibraryGame, Section } from '@shared/types'
import { gameKey } from '@shared/games'
import { GameStatsContext } from '../state/board'
import { libraryItem } from '../lib/search'
import { iconUrl } from '../lib/visuals'

const MIN_SHARE = 0.7
const MIN_TOTAL = 5
const SHOW = 5

export function AlmostDone({
  library,
  sections,
  onLaunch
}: {
  library: LibraryGame[]
  sections: Section[]
  onLaunch: (item: LaunchItem) => void
}): React.JSX.Element | null {
  const { achievements } = useContext(GameStatsContext)
  const games = useMemo(() => {
    const pinned = new Map<string, LaunchItem>()
    for (const s of sections)
      for (const i of s.items) {
        const k = gameKey(i.target)
        if (k && !pinned.has(k)) pinned.set(k, i)
      }
    return library
      .map((g) => ({ game: g, ach: achievements[g.key], tile: pinned.get(g.key) }))
      .filter(({ ach }) => !!ach && ach.total >= MIN_TOTAL && ach.done < ach.total && ach.done / ach.total >= MIN_SHARE)
      .sort((a, b) => b.ach!.done / b.ach!.total - a.ach!.done / a.ach!.total || b.ach!.lastAt - a.ach!.lastAt)
      .slice(0, SHOW)
  }, [library, sections, achievements])

  if (!games.length) return null
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-dim">Almost 100%</h3>
        <span className="text-[11px] text-ink-faint">achievements left to unlock</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {games.map(({ game, ach, tile }) => {
          const share = ach!.done / ach!.total
          const left = ach!.total - ach!.done
          const r = 13
          const len = 2 * Math.PI * r
          return (
            <button
              key={game.key}
              className="almost spot"
              title={`${game.name}: ${ach!.done} of ${ach!.total} achievements. Click to play.`}
              onClick={() => onLaunch(tile ?? libraryItem(game as LibraryGame))}
            >
              {game.cover ? (
                <img src={iconUrl(game.cover)} alt="" draggable={false} className="almost-cover" />
              ) : (
                <span className="almost-cover" />
              )}
              <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="truncate text-[12.5px] text-ink">{game.name}</span>
                <span className="text-[11px] tabular-nums text-ink-faint">
                  {left} left · {ach!.done}/{ach!.total}
                </span>
              </span>
              <svg width="32" height="32" viewBox="0 0 32 32" className="-rotate-90 shrink-0">
                <circle cx="16" cy="16" r={r} className="dock-ring-track" />
                <circle
                  cx="16"
                  cy="16"
                  r={r}
                  className="almost-ring"
                  strokeDasharray={len}
                  strokeDashoffset={len * (1 - share)}
                />
              </svg>
            </button>
          )
        })}
      </div>
    </div>
  )
}
