import { useContext } from 'react'
import { motion } from 'motion/react'
import {
  AlarmClock,
  ArrowRightLeft,
  Briefcase,
  Calculator,
  Copy,
  CornerDownLeft,
  FileText,
  Clock3,
  Globe,
  Hourglass,
  HardDrive,
  Keyboard,
  Layers,
  PanelsTopLeft,
  LayoutGrid,
  ListTodo,
  PanelBottom,
  PanelRight,
  Gamepad2,
  MonitorSmartphone,
  NotebookPen,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Timer,
  CircleCheck,
  type LucideIcon
} from 'lucide-react'
import type { FileEntry, LaunchItem } from '@shared/types'
import type { WebTarget } from '@shared/search'
import { ItemIcon } from './ItemIcon'
import { changedLabel } from '../lib/time'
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

/**
 * File search (3.0): files on this PC whose names match, from Windows' own index. Click or Enter opens, drag drops
 * the file into another app, right-click for Show in folder.
 */
export function FilesGroup({
  files,
  selected,
  now,
  onOpen,
  onContext,
  onHover
}: {
  files: FileEntry[]
  /** Index of the selected file, or -1. */
  selected: number
  now: number
  onOpen: (file: FileEntry) => void
  onContext: (file: FileEntry, x: number, y: number) => void
  onHover?: (index: number) => void
}): React.JSX.Element {
  return (
    <motion.section layout="position" className="mb-8">
      <div className="mb-2.5 flex items-center gap-2 px-1">
        <h2 className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-ink-dim">
          Files
        </h2>
        <span className="text-[11px] text-ink-faint">{files.length}</span>
        <span className="h-px flex-1 bg-white/[0.06]" />
      </div>
      <div className="flex flex-col gap-1">
        {files.map((f, i) => (
          <button
            key={f.id}
            className="web-row file-row spot"
            data-match={i === selected}
            draggable
            title={`${f.name}\n${f.where ?? ''}\nDrag into another app · right-click for more`}
            onMouseMove={() => i !== selected && onHover?.(i)}
            onDragStart={(e) => {
              e.preventDefault()
              window.api.dragFile(f.id)
            }}
            onClick={() => onOpen(f)}
            onContextMenu={(e) => {
              e.preventDefault()
              onContext(f, e.clientX, e.clientY)
            }}
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.05]">
              {f.icon ? (
                <img src={f.icon} alt="" className="h-6 w-6" draggable={false} />
              ) : (
                <FileText size={17} className="text-ink-dim" />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col text-left">
              <span className="truncate text-[13.5px] text-ink">{f.name}</span>
              <span className="truncate text-[11.5px] text-ink-faint">{f.where}</span>
            </span>
            <span className="shrink-0 text-[11.5px] text-ink-faint">{changedLabel(f.at, now)}</span>
            <span
              className={`kbd flex shrink-0 items-center gap-1 transition-opacity ${i === selected ? '' : 'opacity-0'}`}
            >
              <CornerDownLeft size={11} /> Open
            </span>
          </button>
        ))}
      </div>
    </motion.section>
  )
}

/**
 * "Jump back in": the tiles you open most, as a row of chips above the board, and (2.3) a second row with the
 * documents you opened lately (click opens, drag drops the file into another app, right-click for more).
 */
export function RecentRow({
  items,
  habits,
  files = [],
  launchingId,
  onLaunch,
  onContext,
  onFileContext
}: {
  items: LaunchItem[]
  /** 2.5: tiles you usually open now get a small clock and say so. */
  habits?: Readonly<Record<string, { label: string }>>
  files?: FileEntry[]
  launchingId?: string | null
  onLaunch: (item: LaunchItem) => void
  onContext: (item: LaunchItem, x: number, y: number) => void
  onFileContext?: (file: FileEntry, x: number, y: number) => void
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
            data-nav=""
            title={
              habits?.[item.id]
                ? `${item.name}\nYou often open this ${habits[item.id].label}`
                : item.name
            }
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
            {habits?.[item.id] && (
              <Clock3 size={11} className="usual-mark" aria-label="Usual now" />
            )}
          </motion.button>
        ))}
      </div>
      {files.length > 0 && (
        <div
          className={`-m-1 flex max-h-[46px] flex-wrap gap-2 overflow-hidden p-1 ${items.length ? 'mt-1.5' : ''}`}
        >
          {files.map((f, i) => (
            <motion.button
              key={f.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.25,
                delay: Math.min(i, 8) * 0.03 + 0.1,
                ease: [0.2, 0.8, 0.2, 1]
              }}
              className="recent-chip recent-file spot"
              data-nav=""
              draggable
              title={`${f.name}\nOpened ${new Date(f.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · drag into another app`}
              onDragStart={(e) => {
                // Windows takes over: a real file drag that Discord, browsers and Explorer accept.
                e.preventDefault()
                window.api.dragFile(f.id)
              }}
              onClick={() => void window.api.openFile(f.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                onFileContext?.(f, e.clientX, e.clientY)
              }}
            >
              {f.icon ? (
                <img src={f.icon} alt="" className="h-5 w-5 shrink-0" draggable={false} />
              ) : (
                <FileText size={17} className="shrink-0 text-ink-dim" />
              )}
              <span className="max-w-[180px] truncate">{f.name}</span>
            </motion.button>
          ))}
        </div>
      )}
    </motion.section>
  )
}

const SMART_ICONS: Record<SmartAction['type'], LucideIcon> = {
  event: AlarmClock,
  shortcuts: Keyboard,
  settings: Settings,
  storage: HardDrive,
  edit: LayoutGrid,
  dock: PanelBottom,
  panel: PanelRight,
  controller: Gamepad2,
  game: Gamepad2,
  side: MonitorSmartphone,
  'screen-time': Hourglass,
  profile: Layers,
  page: PanelsTopLeft,
  timer: Timer,
  focus: Timer,
  todo: ListTodo,
  note: StickyNote,
  group: Layers,
  'work-mode': Briefcase,
  'clock-seconds': Clock3,
  recap: Sparkles,
  'copy-shot': Copy,
  'web-shortcut': Search,
  notebook: NotebookPen,
  habit: CircleCheck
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
    result.kind === 'calc'
      ? Calculator
      : result.kind === 'convert'
        ? ArrowRightLeft
        : SMART_ICONS[result.action.type]
  const answer = result.kind !== 'action'
  return (
    <motion.div layout="position" className="mb-6">
      <button
        className={`web-row smart-row spot ${answer ? 'smart-answer' : ''}`}
        data-match={selected}
        onClick={onRun}
      >
        <span className="smart-icon grid h-9 w-9 shrink-0 place-items-center rounded-xl">
          <Icon size={17} strokeWidth={1.8} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <span
            className={`truncate text-ink ${answer ? 'font-display text-[19px] font-semibold tabular-nums' : 'text-[13.5px]'}`}
          >
            {result.title}
          </span>
          <span className="truncate text-[11.5px] text-ink-faint">{result.detail}</span>
        </span>
        <span
          className={`kbd flex shrink-0 items-center gap-1 transition-opacity ${selected ? '' : 'opacity-0'}`}
        >
          {answer ? <Copy size={11} /> : <CornerDownLeft size={11} />} {answer ? 'Copy' : 'Enter'}
        </span>
      </button>
    </motion.div>
  )
}
