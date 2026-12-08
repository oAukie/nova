// Stack popover (2.6): click a stack and its tiles open in a small grid under it. Click one to open it, right-click
// for its menu (with "Move out of stack"), arrow keys move inside, Esc goes back to the stack. Anything that moves
// the board (scroll, resize) or leaves the window closes it, like the folder peek.
import { useContext, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { Pencil } from 'lucide-react'
import type { LaunchItem } from '@shared/types'
import { ItemIcon } from './ItemIcon'
import { RunningIds } from '../state/board'

const CELL = 92
const COLS_MAX = 5
const ICON = 44

/** Columns for n tiles: 2-3 side by side, then a roughly square grid up to five wide. */
function columns(n: number): number {
  if (n <= 3) return Math.max(n, 2)
  return Math.min(COLS_MAX, Math.ceil(Math.sqrt(n)) + (n > 6 ? 1 : 0))
}

const tileEl = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-tile="${CSS.escape(id)}"]`)

export function StackPopover({
  stack,
  anchor,
  onLaunch,
  onContext,
  onEdit,
  onClose
}: {
  stack: LaunchItem
  /** Where the stack tile is on screen. */
  anchor: DOMRect
  onLaunch: (item: LaunchItem) => void
  onContext: (item: LaunchItem, x: number, y: number) => void
  /** Absent on the side screen (no editing there). */
  onEdit?: (stack: LaunchItem) => void
  onClose: () => void
}): React.JSX.Element {
  const kids = stack.items ?? []
  const running = useContext(RunningIds)
  const ref = useRef<HTMLDivElement>(null)
  const cols = columns(kids.length)
  const width = cols * CELL + 20
  const rows = Math.ceil(kids.length / cols)
  const height = 44 + rows * CELL

  // The first tile takes the focus, so Enter / arrows work right away.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('.stack-pop-tile')?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const back = (): void => {
      onClose()
      tileEl(stack.id)?.focus({ preventScroll: true })
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        back()
      }
    }
    const inside = (t: EventTarget | null): boolean =>
      t instanceof Node && (!!ref.current?.contains(t) || !!tileEl(stack.id)?.contains(t))
    const onDown = (e: PointerEvent): void => {
      // The stack tile toggles it itself (App), and a menu opened from a tile in here must still get its click.
      if (inside(e.target) || (e.target instanceof Element && e.target.closest('[role="menu"]')))
        return
      onClose()
    }
    const onScroll = (e: Event): void => {
      if (!inside(e.target)) onClose()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose, stack.id])

  // Arrow keys across the grid.
  const onGridKey = (e: React.KeyboardEvent): void => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key]
    if (!step) return
    e.preventDefault()
    const buttons = [...(ref.current?.querySelectorAll<HTMLElement>('.stack-pop-tile') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLElement)
    const next = at < 0 ? 0 : at + step
    if (next >= 0 && next < buttons.length) buttons[next].focus()
  }

  // Under the stack, or above it when there's no room below; never off the window's sides.
  const left = Math.max(
    8,
    Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - 8)
  )
  const below = anchor.bottom + height + 16 < window.innerHeight
  const pos = below
    ? { top: anchor.bottom + 8 }
    : { bottom: Math.max(8, window.innerHeight - anchor.top + 8) }

  return createPortal(
    <motion.div
      ref={ref}
      role="dialog"
      aria-label={stack.name}
      className="peek stack-pop no-drag"
      style={{ ...pos, left, width }}
      initial={{ opacity: 0, y: below ? -6 : 6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
      transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <div className="flex items-center gap-2 px-1.5 pb-2">
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
          {stack.name} <span className="tabular-nums opacity-70">· {kids.length}</span>
        </span>
        {onEdit && (
          <button
            className="peek-reveal !opacity-100"
            title="Edit this stack"
            aria-label={`Edit ${stack.name}`}
            onClick={() => {
              onClose()
              onEdit(stack)
            }}
          >
            <Pencil size={13} />
          </button>
        )}
      </div>
      <div
        className="stack-pop-grid"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        onKeyDown={onGridKey}
      >
        {kids.map((k) => (
          <button
            key={k.id}
            className="stack-pop-tile"
            title={k.name}
            onClick={() => {
              onClose()
              onLaunch(k)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              onContext(k, e.clientX, e.clientY)
            }}
          >
            <span
              className="relative grid place-items-center"
              style={{ width: ICON, height: ICON }}
            >
              <ItemIcon item={k} size={ICON} />
              {running.has(k.id) && <span className="run-dot" title="Running" />}
            </span>
            <span className="tile-label">{k.name}</span>
          </button>
        ))}
      </div>
    </motion.div>,
    document.body
  )
}
