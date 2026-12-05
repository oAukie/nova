// Screenshots & clips: the newest captures from Steam, Game Bar, NVIDIA, Medal… (src/main/captures.ts finds them).
// The widget shows the latest six; "See all" opens a gallery grouped by day. Click opens the file in its usual
// app; right-click offers Show in folder and Copy image.
import { useEffect, useMemo, useState } from 'react'
import { Copy, FolderSearch, Images, Play, SquareArrowOutUpRight } from 'lucide-react'
import type { CaptureItem } from '@shared/types'
import { iconUrl } from '../lib/visuals'
import { timeOfDay, todayKey } from '../lib/time'
import { useClock } from '../state/clock'
import { Card } from './Widgets'
import { Modal } from './Modal'
import { ContextMenu } from './ContextMenu'

function useCaptures(): CaptureItem[] | null {
  const [items, setItems] = useState<CaptureItem[] | null>(null)
  useEffect(() => window.api.onCaptures(setItems), [])
  return items
}

function Thumb({
  item,
  big,
  onMenu
}: {
  item: CaptureItem
  big?: boolean
  onMenu: (item: CaptureItem, x: number, y: number) => void
}): React.JSX.Element {
  return (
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
  )
}

function useCaptureMenu(): {
  open: (item: CaptureItem, x: number, y: number) => void
  menu: React.ReactNode
} {
  const [menu, setMenu] = useState<{ item: CaptureItem; x: number; y: number } | null>(null)
  const [copied, setCopied] = useState(false)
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
          }
        ]}
      />
    )
  }
}

export function CapturesWidget(): React.JSX.Element | null {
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
          items && items.length > 6 ? (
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
          <div className="grid grid-cols-3 gap-1.5">
            {items.slice(0, 6).map((i) => (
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
  const { open: openMenu, menu } = useCaptureMenu()
  const today = todayKey()
  const days = useMemo(() => {
    const groups = new Map<string, CaptureItem[]>()
    for (const i of items) {
      const key = todayKey(new Date(i.takenAt))
      groups.set(key, [...(groups.get(key) ?? []), i])
    }
    return [...groups.entries()]
  }, [items])
  return (
    <Modal open={open} title="Screenshots & clips" onClose={onClose} width={860}>
      <div className="scroll-area -mx-1 max-h-[62vh] px-1 pb-2">
        {days.map(([day, list]) => (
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
      </div>
      {menu}
    </Modal>
  )
}
