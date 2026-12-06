// Folder peek (2.3): rest the mouse on a folder tile and its newest files fade in under it. Click one to open it,
// drag it straight into another app (Discord, a browser, Explorer: Windows copies it), or show it in Explorer.
// Main only ever lists the tile's own folder (files:peek) and hands the page ids, never paths.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { File, Folder, FolderOpen, FolderSearch } from 'lucide-react'
import type { FileEntry, LaunchItem } from '@shared/types'
import { PeekContext, type PeekApi } from '../state/peek'

const OPEN_DELAY = 450
const CLOSE_DELAY = 220
const WIDTH = 320

/** "just now", "12 min ago", "3 h ago", "yesterday", "Nov 28". */
function ago(at: number, now: number): string {
  const min = Math.round((now - at) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  if (h < 48) return 'yesterday'
  return new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

interface Open {
  item: LaunchItem
  rect: DOMRect
  files: FileEntry[]
  now: number
}

export function FolderPeekProvider({
  onOpenFolder,
  children
}: {
  onOpenFolder: (item: LaunchItem) => void
  children: React.ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useState<Open | null>(null)
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const wanted = useRef<string | null>(null)

  const close = useCallback(() => {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
    wanted.current = null
    setOpen(null)
  }, [])

  const api = useMemo<PeekApi>(
    () => ({
      enter(item, el) {
        clearTimeout(closeTimer.current)
        if (wanted.current === item.id) return
        clearTimeout(openTimer.current)
        wanted.current = item.id
        openTimer.current = setTimeout(() => {
          window.api
            .peekFolder(item.id)
            .then((files) => {
              if (wanted.current !== item.id || !el.isConnected) return
              if (files?.length) setOpen({ item, rect: el.getBoundingClientRect(), files, now: Date.now() })
              else setOpen(null)
            })
            .catch(() => {})
        }, OPEN_DELAY)
      },
      leave() {
        clearTimeout(openTimer.current)
        clearTimeout(closeTimer.current)
        closeTimer.current = setTimeout(close, CLOSE_DELAY)
      }
    }),
    [close]
  )

  // Anything that moves the board (scroll, resize) or leaves the window closes it.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  // Under the tile, or above it when there's no room below.
  const pos = open && {
    left: Math.max(8, Math.min(open.rect.left + open.rect.width / 2 - WIDTH / 2, window.innerWidth - WIDTH - 8)),
    ...(open.rect.bottom + 330 < window.innerHeight
      ? { top: open.rect.bottom + 8 }
      : { bottom: window.innerHeight - open.rect.top + 8 })
  }

  return (
    <PeekContext.Provider value={api}>
      {children}
      {createPortal(
        <AnimatePresence>
          {open && pos && (
            <motion.div
              key={open.item.id}
              className="peek no-drag"
              style={{ ...pos, width: WIDTH }}
              initial={{ opacity: 0, y: 'top' in pos ? -4 : 4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
              onMouseEnter={() => clearTimeout(closeTimer.current)}
              onMouseLeave={api.leave}
            >
              <div className="flex items-center gap-2 px-2.5 pb-1.5 pt-1">
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                  Newest in {open.item.name}
                </span>
              </div>
              {open.files.map((f) => (
                <div
                  key={f.id}
                  className="peek-row"
                  role="button"
                  tabIndex={0}
                  draggable
                  title={`${f.name}\nClick to open · drag into another app`}
                  onDragStart={(e) => {
                    // Windows takes over the drag (a real file drag other apps accept).
                    e.preventDefault()
                    window.api.dragFile(f.id)
                  }}
                  onClick={() => {
                    void window.api.openFile(f.id)
                    close()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      void window.api.openFile(f.id)
                      close()
                    }
                  }}
                >
                  {f.icon ? (
                    <img src={f.icon} alt="" className="h-5 w-5 shrink-0" draggable={false} />
                  ) : f.isDir ? (
                    <Folder size={17} className="shrink-0 text-ink-dim" />
                  ) : (
                    <File size={17} className="shrink-0 text-ink-dim" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">{f.name}</span>
                  <span className="shrink-0 text-[11px] tabular-nums text-ink-faint">{ago(f.at, open.now)}</span>
                  <button
                    className="peek-reveal"
                    title="Show in folder"
                    onClick={(e) => {
                      e.stopPropagation()
                      window.api.revealFile(f.id)
                      close()
                    }}
                  >
                    <FolderSearch size={13} />
                  </button>
                </div>
              ))}
              <button
                className="peek-open"
                onClick={() => {
                  onOpenFolder(open.item)
                  close()
                }}
              >
                <FolderOpen size={14} /> Open {open.item.name}
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </PeekContext.Provider>
  )
}
