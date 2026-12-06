// Settings → Game storage (2.4): installed games by size, with when you last played them. Sizes come from Steam / Epic,
// or Nova measures the folder once (Xbox, Riot) and remembers it for a week. "Uninstall…" only opens Steam's own
// uninstall window or Windows' Installed apps; Nova never deletes game files.
import { useMemo, useState } from 'react'
import { FolderOpen, HardDrive, Loader2 } from 'lucide-react'
import type { GameSize, GameStats, LibraryGame } from '@shared/types'
import { formatBytes, SOURCE_NAMES } from '@shared/games'
import { formatAgo } from '../state/board'
import { iconUrl } from '../lib/visuals'

interface Loaded {
  sizes: GameSize[]
  library: Map<string, LibraryGame>
  stats: GameStats
  at: number
}

type Order = 'size' | 'idle'

export function GameStorage(): React.JSX.Element {
  const [data, setData] = useState<Loaded | null>(null)
  const [busy, setBusy] = useState(false)
  const [order, setOrder] = useState<Order>('size')
  const [confirm, setConfirm] = useState<string | null>(null)

  const load = (): void => {
    setBusy(true)
    Promise.all([
      window.api.gameSizes(),
      window.api.scanGames(),
      window.api.gameStats().catch(() => ({}))
    ])
      .then(([sizes, games, stats]) =>
        setData({ sizes, library: new Map(games.map((g) => [g.key, g])), stats, at: Date.now() })
      )
      .catch(() => {})
      .finally(() => setBusy(false))
  }

  const rows = useMemo(() => {
    if (!data) return []
    const list = data.sizes
      .map((s) => ({
        ...s,
        game: data.library.get(s.key),
        last: data.stats[s.key]?.lastPlayed ?? 0
      }))
      .filter((r): r is typeof r & { game: LibraryGame } => !!r.game)
    // "Not played lately": Steam games by last played (never first), then the rest by size.
    if (order === 'idle')
      list.sort((a, b) => {
        const known = (r: typeof a): boolean => r.game.source === 'steam'
        if (known(a) !== known(b)) return known(a) ? -1 : 1
        return a.last - b.last || b.sizeBytes - a.sizeBytes
      })
    return list
  }, [data, order])

  if (!data)
    return (
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] text-ink">What your games take up</div>
          <div className="mt-0.5 text-[12px] leading-snug text-ink-faint">
            Installed games by size, with when you last played them. Steam and Epic know their
            sizes; Nova measures Xbox and Riot folders once (it can take a moment).
          </div>
        </div>
        <button className="btn shrink-0" disabled={busy} onClick={load}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <HardDrive size={14} />} Show
          sizes
        </button>
      </div>
    )

  const total = data.sizes.reduce((n, s) => n + s.sizeBytes, 0)
  const biggest = Math.max(1, ...data.sizes.map((s) => s.sizeBytes))
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 text-[12.5px] text-ink-dim">
          {rows.length} games · {formatBytes(total)} in all
        </span>
        <div
          className="flex rounded-lg bg-white/[0.05] p-0.5 text-[12px]"
          role="group"
          aria-label="Order"
        >
          {(
            [
              ['size', 'Biggest'],
              ['idle', 'Not played lately']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={order === id}
              onClick={() => setOrder(id)}
              className={`rounded-md px-2.5 py-1 transition-colors ${order === id ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="scroll-area -mx-1 max-h-[340px] px-1">
        {rows.map((r) => {
          const steam = r.game.source === 'steam'
          const when = steam
            ? r.last
              ? `played ${formatAgo(r.last, data.at)}`
              : 'never played'
            : ''
          return (
            <div key={r.key} className="storage-row">
              {r.game.cover || r.game.icon || r.game.hero ? (
                <img
                  src={iconUrl((r.game.cover ?? r.game.icon ?? r.game.hero) as string)}
                  alt=""
                  draggable={false}
                  className={`storage-art ${r.game.cover ? '' : '!object-contain'}`}
                />
              ) : (
                <span className="storage-art" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-baseline gap-2">
                  <span className="truncate text-[12.5px] text-ink">{r.game.name}</span>
                  <span className="shrink-0 text-[11px] text-ink-faint">
                    {SOURCE_NAMES[r.game.source]}
                    {when && ` · ${when}`}
                  </span>
                </div>
                <div className="storage-bar" style={{ ['--p' as string]: r.sizeBytes / biggest }} />
              </div>
              <span className="w-[64px] shrink-0 text-right text-[12.5px] tabular-nums text-ink-dim">
                {formatBytes(r.sizeBytes)}
              </span>
              {confirm === r.key ? (
                <div className="flex shrink-0 gap-1">
                  <button className="btn !h-7 !px-2" onClick={() => setConfirm(null)}>
                    Keep
                  </button>
                  <button
                    className="btn btn-danger !h-7 !px-2"
                    title={
                      steam
                        ? 'Opens Steam’s own uninstall window. Nothing is removed until you confirm there.'
                        : 'Opens Windows’ Installed apps page, where you can uninstall it.'
                    }
                    onClick={() => {
                      void window.api.uninstallGame(r.key)
                      setConfirm(null)
                    }}
                  >
                    {steam ? 'Open Steam' : 'Open Installed apps'}
                  </button>
                </div>
              ) : (
                <div className="flex shrink-0 gap-1">
                  <button
                    className="icon-btn !h-7 !w-7"
                    title="Open its folder"
                    aria-label={`Open ${r.game.name}’s folder`}
                    onClick={() => void window.api.openGameFolder(r.key)}
                  >
                    <FolderOpen size={14} />
                  </button>
                  <button className="btn !h-7 !px-2" onClick={() => setConfirm(r.key)}>
                    Uninstall…
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="text-[11.5px] leading-snug text-ink-faint">
        Uninstall only opens Steam’s own uninstall window (or Windows’ Installed apps for the
        others). Nova never deletes game files itself.
      </p>
    </div>
  )
}
