// "Up next" shelf (2.4): installed games tagged Playing or Up next, under the game spotlight. Click plays (through
// the pinned tile when there is one); the ⓘ button opens the game page. Tags come from a cover's right-click menu or
// the game page.
import { useContext, useMemo } from 'react'
import { Info } from 'lucide-react'
import type { GameMeta, LaunchItem, LibraryGame, Section } from '@shared/types'
import { formatAgo, formatPlaytime, GameStatsContext } from '../state/board'
import { libraryItem } from '../lib/search'
import { backlogGames, backlogLabel, pinnedByKey } from '../lib/library'
import { iconUrl } from '../lib/visuals'

const SHOW = 6

export function UpNextShelf({
  library,
  sections,
  games,
  onLaunch,
  onDetails
}: {
  library: LibraryGame[]
  sections: Section[]
  games: Record<string, GameMeta> | undefined
  onLaunch: (item: LaunchItem) => void
  onDetails: (key: string) => void
}): React.JSX.Element | null {
  const { stats, at } = useContext(GameStatsContext)
  const list = useMemo(
    () => backlogGames(games, library, ['playing', 'next']).slice(0, SHOW),
    [games, library]
  )
  const pinned = useMemo(() => pinnedByKey(sections, library), [sections, library])
  if (!list.length) return null

  return (
    <div className="mb-4">
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-dim">
          Up next
        </h3>
        <span className="text-[11px] text-ink-faint">games you’re playing or want to play</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {list.map((g) => {
          const tile = pinned.get(g.key)
          const s = stats[g.key]
          const last = Math.max(s?.lastPlayed ?? 0, tile?.lastLaunchedAt ?? 0)
          const line = [
            backlogLabel(games?.[g.key]?.status),
            s && s.playtimeMin > 0 ? formatPlaytime(s.playtimeMin) : '',
            last && at ? formatAgo(last, at) : ''
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <div key={g.key} className="almost spot !pr-1.5">
              <button
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                title={`Play ${g.name}`}
                onClick={() => onLaunch(tile ?? libraryItem(g))}
              >
                {g.cover ? (
                  <img src={iconUrl(g.cover)} alt="" draggable={false} className="almost-cover" />
                ) : g.icon || g.hero ? (
                  <img
                    src={iconUrl((g.icon ?? g.hero) as string)}
                    alt=""
                    draggable={false}
                    className="almost-cover !object-contain p-0.5"
                  />
                ) : (
                  <span className="almost-cover" />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[12.5px] text-ink">{g.name}</span>
                  <span className="truncate text-[11px] text-ink-faint">{line}</span>
                  {games?.[g.key]?.leftOff && (
                    <span
                      className="truncate text-[11px] italic text-ink-dim"
                      title={`Where you left off: ${games[g.key].leftOff?.text}`}
                    >
                      “{games[g.key].leftOff?.text}”
                    </span>
                  )}
                </span>
              </button>
              <button
                className="icon-btn !h-7 !w-7 shrink-0"
                title={`${g.name}: details`}
                aria-label="Game details"
                onClick={() => onDetails(g.key)}
              >
                <Info size={14} />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
