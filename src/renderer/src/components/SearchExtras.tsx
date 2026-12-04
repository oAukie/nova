import { useContext } from 'react'
import { motion } from 'motion/react'
import {
  ArrowRightLeft,
  Briefcase,
  Calculator,
  Copy,
  CornerDownLeft,
  Globe,
  Hourglass,
  Layers,
  LayoutGrid,
  ListTodo,
  PanelBottom,
  Search,
  Settings,
  StickyNote,
  Timer,
  type LucideIcon
} from 'lucide-react'
import type { LaunchItem } from '@shared/types'
import type { WebTarget } from '@shared/search'
import { ItemIcon } from './ItemIcon'
import { RunningIds } from '../state/board'
import type { SmartAction, SmartResult } from '../lib/smart'

/** Last search result: open the query as a site, or search the web for it. */
export function WebSearchRow({
  target,
  selected,
  nothingElse,
  onRun
}: {
  target: WebTarget
  selected: boolean
  /** No tile or app matched, so this is the only way forward. */
  nothingElse: boolean
  onRun: () => void
}): React.JSX.Element {
  const Icon = target.isSite ? Globe : Search
  return (
    <motion.div
      layout="position"
      className={nothingElse ? 'mt-10 flex flex-col items-center gap-4' : 'mb-8'}
    >
      {nothingElse && (
        <span className="text-sm text-ink-faint">Nothing in Nova or on this PC matches.</span>
      )}
      <button className="web-row spot" data-match={selected} onClick={onRun} title={target.url}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-ink-dim">
          <Icon size={17} strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1 truncate text-left text-[13.5px] text-ink">
          {target.label}
        </span>
        <span
          className={`kbd flex shrink-0 items-center gap-1 transition-opacity ${selected ? '' : 'opacity-0'}`}
        >
          <CornerDownLeft size={11} /> Enter
        </span>
      </button>
    </motion.div>
  )
}

/** "Jump back in": the tiles you open most, as a row of chips above the board. */
export function RecentRow({
  items,
  launchingId,
  onLaunch,
  onContext
}: {
  items: LaunchItem[]
  launchingId?: string | null
  onLaunch: (item: LaunchItem) => void
  onContext: (item: LaunchItem, x: number, y: number) => void
}): React.JSX.Element {
  const running = useContext(RunningIds)
  return (
    <motion.section
      layout="position"
      className="mb-7"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <div className="mb-3 flex items-center gap-3">
        <h2 className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-ink-dim">
          Jump back in
        </h2>
        <div className="h-px flex-1 bg-white/[0.06]" />
      </div>
      {/* One row: chips that don't fit wrap onto a hidden second line instead of being cut in half. */}
      <div className="-m-1 flex max-h-[58px] flex-wrap gap-2.5 overflow-hidden p-1">
        {items.map((item, i) => (
          <motion.button
            key={item.id}
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: Math.min(i, 8) * 0.03, ease: [0.2, 0.8, 0.2, 1] }}
            whileTap={{ scale: 0.95 }}
            className={`recent-chip spot ${item.id === launchingId ? 'launching' : ''}`}
            title={item.name}
            onClick={() => onLaunch(item)}
            onContextMenu={(e) => {
              e.preventDefault()
              onContext(item, e.clientX, e.clientY)
            }}
          >
            <span className="relative grid shrink-0 place-items-center">
              <ItemIcon item={item} size={28} />
              {running.has(item.id) && <span className="run-dot run-dot-sm" title="Running" />}
            </span>
            <span className="max-w-[150px] truncate">{item.name}</span>
          </motion.button>
        ))}
      </div>
    </motion.section>
  )
}

const SMART_ICONS: Record<SmartAction['type'], LucideIcon> = {
  settings: Settings,
  edit: LayoutGrid,
  dock: PanelBottom,
  'screen-time': Hourglass,
  profile: Layers,
  timer: Timer,
  focus: Timer,
  todo: ListTodo,
  note: StickyNote,
  group: Layers,
  'work-mode': Briefcase
}

/** Smart search's answer (math, a conversion) or command, shown first or after the tiles (see SmartResult.top). */
export function SmartRow({
  result,
  selected,
  onRun
}: {
  result: SmartResult
  selected: boolean
  onRun: () => void
}): React.JSX.Element {
  const Icon =
    result.kind === 'calc' ? Calculator : result.kind === 'convert' ? ArrowRightLeft : SMART_ICONS[result.action.type]
  const answer = result.kind !== 'action'
  return (
    <motion.div layout="position" className="mb-6">
      <button className={`web-row smart-row spot ${answer ? 'smart-answer' : ''}`} data-match={selected} onClick={onRun}>
        <span className="smart-icon grid h-9 w-9 shrink-0 place-items-center rounded-xl">
          <Icon size={17} strokeWidth={1.8} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <span className={`truncate text-ink ${answer ? 'font-display text-[19px] font-semibold tabular-nums' : 'text-[13.5px]'}`}>
            {result.title}
          </span>
          <span className="truncate text-[11.5px] text-ink-faint">{result.detail}</span>
        </span>
        <span className={`kbd flex shrink-0 items-center gap-1 transition-opacity ${selected ? '' : 'opacity-0'}`}>
          {answer ? <Copy size={11} /> : <CornerDownLeft size={11} />} {answer ? 'Copy' : 'Enter'}
        </span>
      </button>
    </motion.div>
  )
}
