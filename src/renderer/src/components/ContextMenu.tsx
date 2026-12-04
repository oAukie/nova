import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import type { LucideIcon } from 'lucide-react'

export interface MenuEntry {
  label: string
  icon: LucideIcon
  onSelect: () => void
  danger?: boolean
  hidden?: boolean
}

interface Props {
  x: number
  y: number
  entries: MenuEntry[]
  onClose: () => void
}

/**
 * Small glass right-click menu, kept inside the window. Rendered into <body> and marked no-drag: a menu opened from
 * the title bar (the profile chip) would otherwise sit inside the window's drag region, where Windows turns real
 * clicks into window drags (scripted CDP clicks don't go through that check, so tests must hit-test instead).
 */
export function ContextMenu({ x, y, entries, onClose }: Props): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setPos({ x: Math.min(x, window.innerWidth - width - 8), y: Math.min(y, window.innerHeight - height - 8) })
  }, [x, y])

  useEffect(() => {
    const close = (): void => onClose()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
    }
  }, [onClose])

  return createPortal(
    <motion.div
      ref={ref}
      role="menu"
      className="modal no-drag fixed z-50 min-w-[190px] rounded-xl p-1.5"
      style={{ left: pos.x, top: pos.y }}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.12 }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {entries
        .filter((e) => !e.hidden)
        .map(({ label, icon: Icon, onSelect, danger }) => (
          <button
            key={label}
            role="menuitem"
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
              danger ? 'text-[#ff8a94] hover:bg-[#ff5c6a]/15' : 'text-ink hover:bg-white/[0.08]'
            }`}
            onClick={() => {
              onSelect()
              onClose()
            }}
          >
            <Icon size={14} strokeWidth={1.8} className={danger ? '' : 'text-ink-faint'} />
            {label}
          </button>
        ))}
    </motion.div>,
    document.body
  )
}
