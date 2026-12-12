// Screenshots & clips: the newest captures from Steam, Game Bar, NVIDIA, Medal… (src/main/captures.ts finds them).
// The widget shows the latest six; "See all" opens a gallery: Recent (by day), By game (2.5 albums) and Favorites
// (2.5). Click opens the file in its usual app; ★ (on hover, or right-click) keeps a favorite (Rewind shows those
// first); right-click also offers Show in folder and Copy image, and (3.1, hub only) Use as Nova's background.
import { memo, useContext, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Copy,
  FolderSearch,
  Images,
  Palette,
  Play,
  SquareArrowOutUpRight,
  Star,
  Wallpaper
} from 'lucide-react'
import type { CaptureAlbum, CaptureItem, WidgetSize } from '@shared/types'
import { iconUrl } from '../lib/visuals'
import { timeOfDay, todayKey } from '../lib/time'
import { useClock } from '../state/clock'
import { Card } from './Widgets'
import { Modal } from './Modal'
import { ContextMenu } from './ContextMenu'
import { CaptureBackgroundContext } from '../state/captureBackground'

function useCaptures(): CaptureItem[] | null {
  const [items, setItems] = useState<CaptureItem[] | null>(null)
  useEffect(() => window.api.onCaptures(setItems), [])
  return items
}

/** Favorite on/off; `then` refreshes a list that isn't the live feed (albums, favorites). */
const setFavorite = (item: CaptureItem, on: boolean, then?: () => void): void => {
  window.api
    .favoriteCapture(item.id, on)
    .then(() => then?.())
    .catch(() => {})
}

function Thumb({
  item,
  big,
  onMenu,
  onChanged
}: {
  item: CaptureItem
  big?: boolean
  onMenu: (item: CaptureItem, x: number, y: number) => void
  onChanged?: () => void
}): React.JSX.Element {
  return (
    <div className="capture-cell">
      <button
        className={`capture-thumb spot ${big ? 'big' : ''}`}
        title={`${item.game ? `${item.game} · ` : ''}${item.name}`}
        onClick={() => window.api.openCapture(item.id)}
        onContextMenu={(e) => {
          e.preventDefault()
          onMenu(item, e.clientX, e.clientY)
        }}
      >
        {item.thumb ? (
          <img src={iconUrl(item.thumb)} alt="" draggable={false} loading="lazy" />
        ) : (
          <span className="capture-fallback">
            <Images size={18} />
          </span>
        )}
        {item.kind === 'video' && (
          <span className="capture-video">
            <Play size={10} fill="currentColor" />
          </span>
        )}
      </button>
      <button
        className={`capture-star ${item.fav ? 'is-on' : ''}`}
        title={item.fav ? 'Remove from favorites' : 'Add to favorites'}
        aria-pressed={!!item.fav}
        onClick={() => setFavorite(item, !item.fav, onChanged)}
      >
        <Star size={big ? 13 : 11} fill={item.fav ? 'currentColor' : 'none'} />
      </button>
    </div>
  )
}

function useCaptureMenu(onChanged?: () => void): {
  open: (item: CaptureItem, x: number, y: number) => void
  menu: React.ReactNode
} {
  const [menu, setMenu] = useState<{ item: CaptureItem; x: number; y: number } | null>(null)
  const [copied, setCopied] = useState(false)
  const asBackground = useContext(CaptureBackgroundContext)
  return {
    open: (item, x, y) => {
      setCopied(false)
      setMenu({ item, x, y })
    },
    menu: menu && (
      <ContextMenu
        x={menu.x}
        y={menu.y}
        onClose={() => setMenu(null)}
        entries={[
          {
            label: 'Open',
            icon: SquareArrowOutUpRight,
            onSelect: () => window.api.openCapture(menu.item.id)
          },
          {
            label: menu.item.fav ? 'Remove from favorites' : 'Add to favorites',
            icon: Star,
            onSelect: () => setFavorite(menu.item, !menu.item.fav, onChanged)
          },
          {
            label: 'Show in folder',
            icon: FolderSearch,
            onSelect: () => window.api.revealCapture(menu.item.id)
          },
          {
            label: copied ? 'Copied' : 'Copy image',
            icon: Copy,
            hidden: menu.item.kind !== 'image',
            onSelect: () => {
              window.api
                .copyCapture(menu.item.id)
                .then(setCopied)
                .catch(() => {})
            }
          },
          {
            label: 'Use as Nova’s background',
            icon: Wallpaper,
            hidden: menu.item.kind !== 'image' || !asBackground,
            onSelect: () => asBackground?.(menu.item.id, false)
          },
          {
            label: 'Use as background with its colors',
            icon: Palette,
            hidden: menu.item.kind !== 'image' || !asBackground,
            onSelect: () => asBackground?.(menu.item.id, true)
          }
        ]}
      />
    )
  }
}

const THUMBS: Record<WidgetSize, number> = { s: 3, m: 6, l: 12 }

function CapturesWidgetView({ size = 'm' }: { size?: WidgetSize }): React.JSX.Element | null {
  const items = useCaptures()
  const [galleryOpen, setGalleryOpen] = useState(false)
  const { open, menu } = useCaptureMenu()
  if (items && items.length === 0) {
    return (
      <Card title="Screenshots & clips">
        <p className="text-[12.5px] leading-relaxed text-ink-faint">
          Screenshots and clips from Steam, Game Bar (Win + Alt + PrtScn), NVIDIA, Medal and more
          show up here. Add other folders in Settings → Widgets.
        </p>
      </Card>
    )
  }
  return (
    <>
      <Card
        title="Screenshots & clips"
        aside={
          items && items.length > 0 ? (
            <button
              className="text-[11.5px] text-ink-faint hover:text-ink"
              onClick={() => setGalleryOpen(true)}
            >
              See all
            </button>
          ) : undefined
        }
      >
        {items ? (
          <div className="capture-grid">
            {items.slice(0, THUMBS[size]).map((i) => (
              <Thumb key={i.id} item={i} onMenu={open} />
            ))}
          </div>
        ) : (
          <p className="text-[12.5px] text-ink-faint">Looking for your captures…</p>
        )}
      </Card>
      <Gallery open={galleryOpen} items={items ?? []} onClose={() => setGalleryOpen(false)} />
      {menu}
    </>
  )
}

type Tab = 'recent' | 'games' | 'favorites'

function Grid({
  list,
  onMenu,
  onChanged
}: {
  list: CaptureItem[]
  onMenu: (item: CaptureItem, x: number, y: number) => void
  onChanged?: () => void
}): React.JSX.Element {
  const { hourCycle } = useClock()
  const today = todayKey()
  return (
    <div className="grid grid-cols-4 gap-2">
      {list.map((i) => (
        <div key={i.id} className="flex min-w-0 flex-col gap-1">
          <Thumb item={i} big onMenu={onMenu} onChanged={onChanged} />
          <span className="truncate text-[11px] text-ink-faint">
            {i.game ?? i.name} ·{' '}
            {todayKey(new Date(i.takenAt)) === today
              ? timeOfDay(new Date(i.takenAt), hourCycle)
              : new Date(i.takenAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
          </span>
        </div>
      ))}
    </div>
  )
}

const ALBUM_PAGE = 60

function Gallery({
  open,
  items,
  onClose
}: {
  open: boolean
  items: CaptureItem[]
  onClose: () => void
}): React.JSX.Element {
  const { hourCycle } = useClock()
  const [tab, setTab] = useState<Tab>('recent')
  const [albums, setAlbums] = useState<CaptureAlbum[] | null>(null)
  const [album, setAlbum] = useState<{ a: CaptureAlbum; n: number; items: CaptureItem[]; count: number } | null>(null)
  const [favs, setFavs] = useState<CaptureItem[] | null>(null)
  // Bumped after a favorite changes, so the lists that aren't the live feed load again.
  const [version, setVersion] = useState(0)
  const changed = (): void => setVersion((v) => v + 1)
  const { open: openMenu, menu } = useCaptureMenu(changed)
  const albumId = album?.a.id
  const albumN = album?.n ?? 0

  useEffect(() => {
    if (!open) return
    let alive = true
    if (tab === 'games' && !albumId)
      window.api
        .captureAlbums()
        .then((a) => alive && setAlbums(a))
        .catch(() => {})
    if (tab === 'games' && albumId)
      window.api
        .captureAlbum(albumId, albumN)
        .then((r) => alive && setAlbum((cur) => (cur && cur.a.id === albumId ? { ...cur, ...r } : cur)))
        .catch(() => {})
    if (tab === 'favorites')
      window.api
        .favoriteCaptures()
        .then((f) => alive && setFavs(f))
        .catch(() => {})
    return () => {
      alive = false
    }
  }, [open, tab, albumId, albumN, version, items])

  const today = todayKey()
  const days = useMemo(() => {
    const groups = new Map<string, CaptureItem[]>()
    for (const i of items) {
      const key = todayKey(new Date(i.takenAt))
      groups.set(key, [...(groups.get(key) ?? []), i])
    }
    return [...groups.entries()]
  }, [items])

  const tabs: [Tab, string][] = [
    ['recent', 'Recent'],
    ['games', 'By game'],
    ['favorites', 'Favorites']
  ]

  return (
    <Modal open={open} title="Screenshots & clips" onClose={onClose} width={860}>
      <div className="mb-3 inline-flex rounded-lg bg-white/[0.05] p-0.5 text-[12px]" role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`rounded-md px-3 py-1 transition-colors ${tab === id ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
            onClick={() => {
              setTab(id)
              if (id !== 'games') setAlbum(null)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="scroll-area -mx-1 max-h-[58vh] px-1 pb-2">
        {tab === 'recent' &&
          days.map(([day, list]) => (
            <section key={day} className="mb-5">
              <h4 className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-ink-dim">
                {day === today
                  ? 'Today'
                  : new Date(`${day}T12:00:00`).toLocaleDateString([], {
                      weekday: 'long',
                      month: 'short',
                      day: 'numeric'
                    })}
                <span className="ml-2 font-normal normal-case tracking-normal text-ink-faint">
                  {list.length}
                </span>
              </h4>
              <div className="grid grid-cols-4 gap-2">
                {list.map((i) => (
                  <div key={i.id} className="flex min-w-0 flex-col gap-1">
                    <Thumb item={i} big onMenu={openMenu} />
                    <span className="truncate text-[11px] text-ink-faint">
                      {i.game ?? i.name} · {timeOfDay(new Date(i.takenAt), hourCycle)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}

        {tab === 'games' && !album && (
          <>
            {albums === null && <p className="text-[12.5px] text-ink-faint">Sorting by game…</p>}
            {albums?.length === 0 && <p className="text-[12.5px] text-ink-faint">No captures yet.</p>}
            <div className="grid grid-cols-4 gap-3">
              {albums?.map((a) => (
                <button
                  key={a.id}
                  className="album-tile spot"
                  title={a.game}
                  onClick={() => setAlbum({ a, n: ALBUM_PAGE, items: [], count: a.count })}
                >
                  <span className="album-thumb">
                    {a.thumb ? (
                      <img src={iconUrl(a.thumb)} alt="" draggable={false} loading="lazy" />
                    ) : (
                      <Images size={20} />
                    )}
                  </span>
                  <span className="flex min-w-0 items-baseline justify-between gap-2 px-1">
                    <span className="truncate text-[12.5px] font-medium text-ink">{a.game}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-ink-faint">{a.count}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {tab === 'games' && album && (
          <>
            <div className="mb-3 flex items-center gap-2">
              <button className="icon-btn" onClick={() => setAlbum(null)} aria-label="All games">
                <ArrowLeft size={16} />
              </button>
              <h4 className="truncate font-display text-[15px] font-semibold text-ink">{album.a.game}</h4>
              <span className="text-[12px] text-ink-faint">{album.count}</span>
            </div>
            <Grid list={album.items} onMenu={openMenu} onChanged={changed} />
            {album.items.length < album.count && album.n < 300 && (
              <div className="mt-3 flex justify-center">
                <button className="btn" onClick={() => setAlbum({ ...album, n: album.n + ALBUM_PAGE })}>
                  Show more
                </button>
              </div>
            )}
          </>
        )}

        {tab === 'favorites' &&
          (favs === null ? (
            <p className="text-[12.5px] text-ink-faint">Loading favorites…</p>
          ) : favs.length === 0 ? (
            <p className="text-[12.5px] leading-relaxed text-ink-faint">
              No favorites yet. Hover a capture and click ★ (or right-click → Add to favorites). Your Rewind shows
              favorites first.
            </p>
          ) : (
            <Grid list={favs} onMenu={openMenu} onChanged={changed} />
          ))}
      </div>
      {menu}
    </Modal>
  )
}

/** Memoized: it keeps its own data, so hub re-renders skip it. */
export const CapturesWidget = memo(CapturesWidgetView)
