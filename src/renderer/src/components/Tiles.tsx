import { Fragment, memo, useContext, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type Collision,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ChevronDown,
  ChevronUp,
  GalleryVertical,
  LayoutGrid,
  Minus,
  Plus,
  Trash2,
  Trophy,
  EyeOff,
  Download,
  Layers
} from 'lucide-react'
import type { Block, Column, LaunchItem, Section } from '@shared/types'
import { downloadLabel, gameKey, SOURCE_NAMES } from '@shared/games'
import { ItemIcon } from './ItemIcon'
import { useGroupProgress } from '../state/groups'
import { CoverArt } from './CoverArt'
import { TileIconSize } from '../state/tileSize'
import { RunningIds, StackNames, useAchievements, useStatsLine, useTileGame } from '../state/board'
import { useDailyStatus } from '../state/gamebook'
import { tileBookKey } from '@shared/gamebook'
import { backlogLabel } from '../lib/library'
import { PeekContext } from '../state/peek'
import { mergeTiles, STACK_MAX } from '@shared/stacks'
import { newId } from '../state/useNova'

/* ---------------- tile faces (pure visuals) ---------------- */

/** A launch group's progress while it opens its steps: a ring around the tile icon. */
function GroupRing({ id, size }: { id: string; size: number }): React.JSX.Element | null {
  const p = useGroupProgress(id)
  if (!p) return null
  const box = size + 10
  const r = box / 2 - 2
  const len = 2 * Math.PI * r
  const frac = p.total ? p.done / p.total : 0
  return (
    <svg
      className="group-ring"
      width={box}
      height={box}
      viewBox={`0 0 ${box} ${box}`}
      aria-label={`${p.done} of ${p.total} open`}
    >
      <circle cx={box / 2} cy={box / 2} r={r} className="group-ring-track" />
      <circle
        cx={box / 2}
        cy={box / 2}
        r={r}
        className={`group-ring-fill ${p.finished && p.failed?.length ? 'failed' : ''}`}
        strokeDasharray={len}
        strokeDashoffset={len * (1 - frac)}
      />
    </svg>
  )
}

/** Is this tile running (a stack: any of its tiles)? */
function useRunning(item: LaunchItem): boolean {
  const ids = useContext(RunningIds)
  return item.kind === 'stack' ? (item.items ?? []).some((k) => ids.has(k.id)) : ids.has(item.id)
}

function TileFace({ item }: { item: LaunchItem }): React.JSX.Element {
  const size = useContext(TileIconSize)
  const running = useRunning(item)
  const inStack = useContext(StackNames).get(item.id)
  return (
    <>
      <div className="relative grid place-items-center" style={{ width: size, height: size }}>
        <ItemIcon item={item} size={size} />
        {item.kind === 'group' && <GroupRing id={item.id} size={size} />}
        {item.kind === 'stack' && (
          <span className="stack-count" title={`${item.items?.length ?? 0} tiles`}>
            {item.items?.length ?? 0}
          </span>
        )}
        {running && <span className="run-dot" title="Running" />}
      </div>
      <span className="tile-label">{item.name}</span>
      {inStack && <span className="tile-sub">in {inStack}</span>}
    </>
  )
}

const sourceLabel = (s: NonNullable<LaunchItem['source']>): string =>
  s === 'manual' ? 'PC' : SOURCE_NAMES[s]

/** A stack in a covers section: up to three of its covers fanned behind each other. */
function StackCoverFace({ item }: { item: LaunchItem }): React.JSX.Element {
  const kids = item.items ?? []
  const running = useRunning(item)
  const fan = kids.slice(0, 3)
  const games = kids.every((k) => k.kind === 'game')
  return (
    <>
      <div className="stack-fan" aria-hidden>
        {fan
          .map((k, n) => (
            <div key={k.id} className="stack-fan-card" data-n={n} data-of={fan.length}>
              <CoverArt item={k} />
            </div>
          ))
          .reverse()}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
      <span className="absolute left-2.5 top-2.5 flex gap-1">
        <span className="cover-chip">
          <Layers size={9} strokeWidth={2.4} className="-mt-px mr-0.5 inline" />
          {kids.length}{' '}
          {games ? (kids.length === 1 ? 'game' : 'games') : kids.length === 1 ? 'tile' : 'tiles'}
        </span>
      </span>
      {running && (
        <span className="run-pill absolute right-2.5 top-2.5">
          <i /> Running
        </span>
      )}
      <div className="absolute inset-x-3 bottom-2.5 text-white drop-shadow">
        <span className="line-clamp-2 text-[13px] font-semibold leading-tight">{item.name}</span>
      </div>
    </>
  )
}

function CoverFace({ item }: { item: LaunchItem }): React.JSX.Element {
  if (item.kind === 'stack') return <StackCoverFace item={item} />
  return <GameCoverFace item={item} />
}

function GameCoverFace({ item }: { item: LaunchItem }): React.JSX.Element {
  // Real cover art already shows the title, so its label only appears on hover / when selected.
  const hasArt = !!(item.cover || item.hero)
  const running = useContext(RunningIds).has(item.id)
  const stats = useStatsLine(item)
  const ach = useAchievements(item)
  const { key, download, status, leftOff } = useTileGame(item)
  const inStack = useContext(StackNames).get(item.id)
  const complete = !!ach && ach.done >= ach.total
  const dailies = useDailyStatus(key ?? tileBookKey(item.id))
  return (
    <>
      <CoverArt item={item} />
      <div
        className={`${hasArt ? `cover-reveal ${leftOff ? 'h-3/5' : 'h-1/3'} from-black/80 via-black/25` : 'h-2/3 from-black/85 via-black/30'} absolute inset-x-0 bottom-0 bg-gradient-to-t to-transparent`}
      />
      {/* One row: the chips wrap on the left, the Running / update pill keeps its place on the right. A cover is too
          narrow for "3 dailies left" and "Update waiting" side by side (they used to overlap), so next to a dailies
          chip the pill shows only its dot / arrow (the bar at the bottom still shows the progress). */}
      <span className="absolute inset-x-2.5 top-2.5 flex items-start gap-1">
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {dailies.left > 0 && (
            <span
              className="cover-chip cover-chip-daily"
              title={`${dailies.left} of ${dailies.total} dailies left before the reset`}
            >
              {dailies.left} {dailies.left === 1 ? 'daily' : 'dailies'} left
            </span>
          )}
          {inStack && <span className="cover-chip">in {inStack}</span>}
          {item.source && (
            <span className={`cover-chip ${hasArt && !inStack ? 'cover-reveal' : ''}`}>
              {sourceLabel(item.source)}
            </span>
          )}
          {status && (
            <span
              className={`cover-chip cover-chip-status ${hasArt && !inStack ? 'cover-reveal' : ''}`}
            >
              {backlogLabel(status)}
            </span>
          )}
        </span>
        {running ? (
          <span className={`run-pill shrink-0 ${dailies.left > 0 ? 'is-dot' : ''}`}>
            <i /> <span className={dailies.left > 0 ? 'sr-only' : ''}>Running</span>
          </span>
        ) : (
          download && (
            <span className={`dl-pill shrink-0 ${dailies.left > 0 ? 'is-dot' : ''}`}>
              <Download size={10} strokeWidth={2.6} />{' '}
              <span className={dailies.left > 0 ? 'sr-only' : ''}>{downloadLabel(download)}</span>
            </span>
          )
        )}
      </span>
      {download?.progress !== undefined && download.state !== 'queued' && (
        <span className="dl-bar" style={{ ['--p' as string]: download.progress }} />
      )}
      <div
        className={`absolute inset-x-3 bottom-2.5 text-white drop-shadow ${hasArt ? 'cover-reveal' : ''}`}
      >
        <span
          className={`line-clamp-2 font-semibold leading-tight ${hasArt ? 'text-[12.5px]' : 'text-[14px]'}`}
        >
          {item.name}
        </span>
        {(stats || ach) && (
          <span className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-white/70">
            {stats}
            {ach && (
              <span
                className="flex items-center gap-0.5"
                title={`${ach.done} of ${ach.total} achievements`}
              >
                {stats && '·'} <Trophy size={10} className={complete ? 'text-[#f5c451]' : ''} />{' '}
                {ach.done}/{ach.total}
              </span>
            )}
          </span>
        )}
        {leftOff && (
          <span
            className={`left-off mt-1 text-[10.5px] !text-white/75 ${hasArt ? '' : 'cover-reveal'}`}
            title={`Where you left off: ${leftOff}`}
          >
            {leftOff}
          </span>
        )}
      </div>
      {complete && (
        <span className="ach-badge" title={`All ${ach.total} achievements`}>
          <Trophy size={11} strokeWidth={2.2} />
        </span>
      )}
    </>
  )
}

/* ---------------- normal (launch) mode ---------------- */

interface TileProps {
  item: LaunchItem
  layout: Section['layout']
  index: number
  /** Plays the entrance animation (only the first screenful of tiles does, see ENTER_BUDGET). */
  enter: boolean
  /** Motion re-measures the tile (for its layout animation) only when this changes, not on every re-render. */
  layoutKey: string
  selected: boolean
  launching: boolean
  onLaunch: (item: LaunchItem) => void
  onContext: (item: LaunchItem, x: number, y: number) => void
}

/**
 * Tiles that animate in when the board appears, counted from the top: about a screenful. The rest start in place, so
 * a big board (200 tiles) doesn't run hundreds of entrance animations at startup or after a search.
 */
const ENTER_BUDGET = 40

/**
 * A board tile. Memoized: the hub re-renders often (music, stats, the clock's data…) and a big board shouldn't
 * re-render every tile each time. Game tiles also follow the play stats (their tooltip says "42 h · 3 days ago").
 */
const LaunchTile = memo(function LaunchTile(props: TileProps): React.JSX.Element {
  return gameKey(props.item.target) ? <GameTile {...props} /> : <TileButton {...props} stats="" />
})

function GameTile(props: TileProps): React.JSX.Element {
  const stats = useStatsLine(props.item)
  return <TileButton {...props} stats={stats} />
}

function TileButton({
  item,
  layout,
  index,
  enter,
  selected,
  launching,
  onLaunch,
  onContext,
  stats,
  layoutKey
}: TileProps & { stats: string }): React.JSX.Element {
  const covers = layout === 'covers'
  // Folder tiles peek at their newest files when the mouse rests on them (main checks it really is a folder).
  const peek = useContext(PeekContext)
  const peekable = !!peek && item.kind === 'path'
  return (
    <motion.button
      layout
      layoutDependency={layoutKey}
      initial={enter ? { opacity: 0, y: covers ? 14 : 10 } : false}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.28, delay: Math.min(index, 12) * 0.025, ease: [0.2, 0.8, 0.2, 1] }}
      whileHover={covers ? { y: -4, scale: 1.02 } : { y: -3 }}
      whileTap={{ scale: 0.94 }}
      className={`${covers ? 'cover text-left' : 'tile'} spot ${launching ? 'launching' : ''}`}
      data-match={selected}
      data-nav=""
      data-tile={item.id}
      aria-haspopup={item.kind === 'stack' ? 'dialog' : undefined}
      title={
        item.kind === 'stack'
          ? `${item.name} · ${item.items?.length ?? 0} tiles`
          : stats
            ? `${item.name} · ${stats}`
            : item.name
      }
      onMouseEnter={peekable ? (e) => peek.enter(item, e.currentTarget) : undefined}
      onMouseLeave={peekable ? () => peek.leave() : undefined}
      onClick={() => {
        if (peekable) peek.leave()
        onLaunch(item)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        onContext(item, e.clientX, e.clientY)
      }}
    >
      {covers ? <CoverFace item={item} /> : <TileFace item={item} />}
    </motion.button>
  )
}

interface SectionViewProps {
  section: Section
  selectedId?: string
  launchingId?: string | null
  searching: boolean
  onLaunch: (item: LaunchItem) => void
  onContext: (item: LaunchItem, x: number, y: number) => void
  onAdd: (section: Section) => void
  /** How many tiles come before this section on the board (for ENTER_BUDGET). */
  before: number
  /** Changes when the board's arrangement does (see Board): only then do sections and tiles measure themselves. */
  layoutKey: string
}

function SectionHeading({ section }: { section: Section }): React.JSX.Element {
  return (
    <>
      <h2 className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-ink-dim">
        {section.title}
      </h2>
      <span className="text-[11px] tabular-nums text-ink-faint">{section.items.length}</span>
    </>
  )
}

function emptyHint(section: Section): string {
  if (section.layout === 'covers') return 'Add games'
  if (/web|site/i.test(section.title)) return 'Add websites'
  if (/folder|file/i.test(section.title)) return 'Add folders or files'
  return 'Add apps'
}

const SectionView = memo(function SectionView({
  section,
  selectedId,
  launchingId,
  searching,
  onLaunch,
  onContext,
  onAdd,
  before,
  layoutKey
}: SectionViewProps): React.JSX.Element {
  return (
    // Its own exit: without one, a section whose tiles all left (a search with no match, Work Mode) could stay
    // on screen as an empty heading. `animate` brings it back when the same section returns mid-exit.
    <motion.section
      layout="position"
      layoutDependency={layoutKey}
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
      className="mb-8"
    >
      <div className="mb-3 flex items-center gap-3">
        <SectionHeading section={section} />
        <div className="h-px flex-1 bg-white/[0.06]" />
        {!searching && (
          <button className="ghost-btn" onClick={() => onAdd(section)}>
            <Plus size={14} /> Add
          </button>
        )}
      </div>
      {section.items.length === 0 ? (
        <button className="empty-slot" onClick={() => onAdd(section)}>
          <Plus size={18} strokeWidth={1.8} /> {emptyHint(section)}
        </button>
      ) : (
        <div className={section.layout === 'covers' ? 'grid-covers' : 'grid-tiles'}>
          {section.items.map((item, i) => (
            <LaunchTile
              key={item.id}
              item={item}
              layout={section.layout}
              index={i}
              enter={before + i < ENTER_BUDGET}
              layoutKey={layoutKey}
              selected={item.id === selectedId}
              launching={item.id === launchingId}
              onLaunch={onLaunch}
              onContext={onContext}
            />
          ))}
        </div>
      )}
    </motion.section>
  )
})

/* ---------------- edit mode (drag and drop) ---------------- */

interface SectionEditCallbacks {
  onRename: (id: string, title: string) => void
  onLayout: (id: string, layout: Section['layout']) => void
  onMove: (id: string, delta: -1 | 1) => void
  onDelete: (section: Section) => void
}

/** Edit mode in Work Mode: which tiles are hidden right now (they stay in place, dimmed), and how to show one. */
export interface WorkEdit {
  hidden: (item: LaunchItem) => boolean
  onShow: (item: LaunchItem) => void
}

/** A tile being dragged rests over this one: 'hover' while waiting, 'ready' once dropping would stack them. */
type MergeState = 'hover' | 'ready'

function SortableTile({
  item,
  layout,
  merge,
  onRemove,
  onEdit,
  work
}: {
  item: LaunchItem
  layout: Section['layout']
  merge?: MergeState
  onRemove: (item: LaunchItem) => void
  onEdit: (item: LaunchItem) => void
  work?: WorkEdit
}): React.JSX.Element {
  const hiddenInWork = !!work?.hidden(item)
  const stack = item.kind === 'stack'
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    data: { kind: item.kind }
  })
  // The middle of the tile: holding another tile there stacks them (see `collision`). A full stack takes no more.
  const { setNodeRef: setMergeRef } = useDroppable({
    id: `merge:${item.id}`,
    disabled: stack && (item.items?.length ?? 0) >= STACK_MAX
  })
  const covers = layout === 'covers'
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.3 : 1
      }}
      className={`${covers ? 'cover' : 'tile'} editing cursor-grab active:cursor-grabbing ${hiddenInWork ? 'work-hidden' : ''} ${merge ? `merge-target ${merge === 'ready' ? 'merge-ready' : ''}` : ''}`}
      onDoubleClick={() => onEdit(item)}
      {...attributes}
      {...listeners}
    >
      {covers ? <CoverFace item={item} /> : <TileFace item={item} />}
      <span ref={setMergeRef} className="merge-zone" aria-hidden />
      {merge === 'ready' && (
        <span className="merge-hint">
          <Layers size={11} strokeWidth={2.4} /> {stack ? `Add to ${item.name}` : 'Make a stack'}
        </span>
      )}
      <button
        className="remove-badge"
        title={stack ? 'Unstack: its tiles go back into the section' : undefined}
        aria-label={stack ? `Unstack ${item.name}` : `Remove ${item.name}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onRemove(item)}
      >
        <Minus size={12} strokeWidth={3} />
      </button>
      {hiddenInWork && work && (
        <button
          className="work-badge"
          title={`Hidden in Work Mode. Click to show ${item.name} in Work Mode too.`}
          aria-label={`Show ${item.name} in Work Mode`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => work.onShow(item)}
        >
          <EyeOff size={11} strokeWidth={2.2} />
        </button>
      )}
    </div>
  )
}

function EditSection({
  section,
  index,
  count,
  callbacks,
  merge,
  onRemoveItem,
  onEditItem,
  onAdd,
  work
}: {
  section: Section
  index: number
  count: number
  callbacks: SectionEditCallbacks
  merge: { id: string; ready: boolean } | null
  onRemoveItem: (item: LaunchItem) => void
  onEditItem: (item: LaunchItem) => void
  onAdd: (section: Section) => void
  work?: WorkEdit
}): React.JSX.Element {
  const { setNodeRef, isOver } = useDroppable({ id: `section:${section.id}` })
  const [title, setTitle] = useState(section.title)
  const [prevTitle, setPrevTitle] = useState(section.title)
  if (section.title !== prevTitle) {
    setPrevTitle(section.title)
    setTitle(section.title)
  }
  const commitTitle = (): void => {
    const t = title.trim()
    if (t && t !== section.title) callbacks.onRename(section.id, t)
    else setTitle(section.title)
  }

  return (
    <section className="edit-section mb-5 rounded-2xl p-3.5">
      <div className="mb-3 flex items-center gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
          className="section-title-input"
          aria-label="Section name"
        />
        <div className="flex-1" />
        <div className="flex rounded-lg bg-white/[0.05] p-0.5">
          <button
            title="Square tiles"
            className={`seg ${section.layout === 'tiles' ? 'seg-on' : ''}`}
            onClick={() => callbacks.onLayout(section.id, 'tiles')}
          >
            <LayoutGrid size={14} />
          </button>
          <button
            title="Tall covers (games)"
            className={`seg ${section.layout === 'covers' ? 'seg-on' : ''}`}
            onClick={() => callbacks.onLayout(section.id, 'covers')}
          >
            <GalleryVertical size={14} />
          </button>
        </div>
        <button
          className="icon-btn"
          title="Move up"
          disabled={index === 0}
          onClick={() => callbacks.onMove(section.id, -1)}
        >
          <ChevronUp size={16} />
        </button>
        <button
          className="icon-btn"
          title="Move down"
          disabled={index === count - 1}
          onClick={() => callbacks.onMove(section.id, 1)}
        >
          <ChevronDown size={16} />
        </button>
        <button
          className="icon-btn hover:!text-[#ff8a94]"
          title="Delete section"
          onClick={() => callbacks.onDelete(section)}
        >
          <Trash2 size={15} />
        </button>
      </div>
      <SortableContext
        id={section.id}
        items={section.items.map((i) => i.id)}
        strategy={rectSortingStrategy}
      >
        <div
          ref={setNodeRef}
          className={`${section.layout === 'covers' ? 'grid-covers' : 'grid-tiles'} min-h-[96px] rounded-xl transition-colors ${isOver ? 'bg-accent/[0.08]' : ''}`}
        >
          {section.items.map((item) => (
            <SortableTile
              key={item.id}
              item={item}
              layout={section.layout}
              merge={merge?.id === item.id ? (merge.ready ? 'ready' : 'hover') : undefined}
              onRemove={onRemoveItem}
              onEdit={onEditItem}
              work={work}
            />
          ))}
          <button
            className={section.layout === 'covers' ? 'add-cover' : 'add-tile'}
            onClick={() => onAdd(section)}
          >
            <Plus size={20} strokeWidth={1.6} />
          </button>
        </div>
      </SortableContext>
    </section>
  )
}

/** How far in from each edge the "stack them" middle of a tile starts (0.25 = the inner half). */
const MERGE_INSET = 0.25
/** How long a dragged tile must rest on another's middle before dropping stacks them. */
const MERGE_HOLD = 450

/**
 * Whatever tile is under the pointer wins; otherwise the section under the pointer (so dropping
 * on empty space or the "+" tile appends to that section). Falls back to nearest when outside all.
 * 2.6: the middle of a tile is `merge:<id>` (stack them) instead of the tile itself (reorder). Merge ids aren't
 * sortable items, so the grid doesn't shift while the pointer rests there and the target stays under it. Rects are
 * measured without the sortable shift, i.e. where the tiles sit while nothing is displaced.
 */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const item = hits.find((h) => {
    const id = String(h.id)
    return !id.startsWith('section:') && !id.startsWith('merge:')
  })
  if (item) {
    const p = args.pointerCoordinates
    const r = args.droppableRects.get(item.id)
    if (p && r && item.id !== args.active.id && args.active.data.current?.kind !== 'stack') {
      const inX = p.x > r.left + r.width * MERGE_INSET && p.x < r.right - r.width * MERGE_INSET
      const inY = p.y > r.top + r.height * MERGE_INSET && p.y < r.bottom - r.height * MERGE_INSET
      const zone = args.droppableContainers.find((c) => c.id === `merge:${item.id}`)
      if (inX && inY && zone && !zone.disabled) {
        const hit: Collision = { id: zone.id, data: { droppableContainer: zone, value: 0 } }
        return [hit]
      }
    }
    return [item]
  }
  const section = hits.find((h) => String(h.id).startsWith('section:'))
  if (section) return [section]
  return closestCorners(args)
}

function EditBoard({
  sections,
  callbacks,
  onSectionsChange,
  onRemoveItem,
  onEditItem,
  onAdd,
  onNewSection,
  work,
  columns,
  renderBlock
}: {
  sections: Section[]
  callbacks: SectionEditCallbacks
  onSectionsChange: (sections: Section[]) => void
  onRemoveItem: (item: LaunchItem) => void
  onEditItem: (item: LaunchItem) => void
  onAdd: (section: Section) => void
  onNewSection: () => void
  work?: WorkEdit
  columns?: Column[]
  renderBlock?: (b: Block) => React.ReactNode
}): React.JSX.Element {
  // Working copy while dragging; committed on drop.
  const [local, setLocal] = useState(sections)
  const [activeId, setActiveId] = useState<string | null>(null)
  // Take outside changes (e.g. a tile added) when not mid-drag.
  const [prevSections, setPrevSections] = useState(sections)
  if (sections !== prevSections && !activeId) {
    setPrevSections(sections)
    setLocal(sections)
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const sectionOf = (list: Section[], id: string): Section | undefined =>
    id.startsWith('section:')
      ? list.find((s) => `section:${s.id}` === id)
      : list.find((s) => s.items.some((i) => i.id === id))

  // 2.6 stacks: the tile the dragged one rests on (its middle) and whether it rested long enough.
  const [merge, setMerge] = useState<{ id: string; ready: boolean } | null>(null)
  const mergeRef = useRef<{ id: string; ready: boolean } | null>(null)
  const mergeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const setMergeTarget = (id: string | null): void => {
    if ((mergeRef.current?.id ?? null) === id) return
    clearTimeout(mergeTimer.current)
    mergeRef.current = id ? { id, ready: false } : null
    setMerge(mergeRef.current)
    if (id)
      mergeTimer.current = setTimeout(() => {
        if (mergeRef.current?.id !== id) return
        mergeRef.current = { id, ready: true }
        setMerge(mergeRef.current)
      }, MERGE_HOLD)
  }
  useEffect(() => () => clearTimeout(mergeTimer.current), [])

  /** Dropped on a tile's middle before the hold: the same as dropping on the tile (move there). */
  const placeAt = (list: Section[], id: string, targetId: string): Section[] => {
    const from = sectionOf(list, id)
    const to = sectionOf(list, targetId)
    const item = from?.items.find((i) => i.id === id)
    if (!from || !to || !item) return list
    if (from.id === to.id) {
      const a = from.items.findIndex((i) => i.id === id)
      const b = from.items.findIndex((i) => i.id === targetId)
      return list.map((s) => (s.id === from.id ? { ...s, items: arrayMove(s.items, a, b) } : s))
    }
    const at = to.items.findIndex((i) => i.id === targetId)
    return list.map((s) =>
      s.id === from.id
        ? { ...s, items: s.items.filter((i) => i.id !== id) }
        : s.id === to.id
          ? { ...s, items: [...s.items.slice(0, at), item, ...s.items.slice(at)] }
          : s
    )
  }

  const onDragStart = ({ active }: DragStartEvent): void => setActiveId(String(active.id))

  // Moving into another section happens while hovering, so the grid makes room live.
  const onDragOver = ({ active, over }: DragOverEvent): void => {
    const overId = over ? String(over.id) : ''
    setMergeTarget(overId.startsWith('merge:') ? overId.slice(6) : null)
    if (!over || overId.startsWith('merge:')) return
    setLocal((prev) => {
      const from = sectionOf(prev, String(active.id))
      const to = sectionOf(prev, String(over.id))
      if (!from || !to || from.id === to.id) return prev
      const item = from.items.find((i) => i.id === active.id)
      if (!item) return prev
      const overIndex = to.items.findIndex((i) => i.id === over.id)
      const insertAt = overIndex >= 0 ? overIndex : to.items.length
      return prev.map((s) => {
        if (s.id === from.id) return { ...s, items: s.items.filter((i) => i.id !== item.id) }
        if (s.id === to.id)
          return { ...s, items: [...s.items.slice(0, insertAt), item, ...s.items.slice(insertAt)] }
        return s
      })
    })
  }

  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    setActiveId(null)
    const m = mergeRef.current
    setMergeTarget(null)
    let next = local
    const overId = over ? String(over.id) : ''
    if (overId.startsWith('merge:')) {
      const targetId = overId.slice(6)
      next =
        m?.id === targetId && m.ready
          ? mergeTiles(local, String(active.id), targetId, newId())
          : placeAt(local, String(active.id), targetId)
    } else if (over) {
      const sec = sectionOf(local, String(active.id))
      if (sec && sec.items.some((i) => i.id === over.id)) {
        const a = sec.items.findIndex((i) => i.id === active.id)
        const b = sec.items.findIndex((i) => i.id === over.id)
        if (a !== b)
          next = local.map((s) => (s.id === sec.id ? { ...s, items: arrayMove(s.items, a, b) } : s))
      }
    }
    setLocal(next)
    onSectionsChange(next)
  }

  const activeItem = activeId
    ? local.flatMap((s) => s.items).find((i) => i.id === activeId)
    : undefined
  const activeLayout = activeId ? sectionOf(local, activeId)?.layout : undefined

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null)
        setMergeTarget(null)
        setLocal(sections)
      }}
    >
      {columns ? (
        // 3.0: the page's columns, with every block in place. One DndContext, so tiles still move between sections
        // in different columns; the blocks themselves move in the Layout editor.
        <div className="page-cols">
          {columns.map((col, ci) => (
            <div key={col.id} className={`page-col page-col-${col.width} scroll-area`}>
              {col.blocks.map((b, bi) => {
                if (b.type !== 'section')
                  return (
                    <Fragment key={`${b.type}:${'id' in b ? b.id : ''}`}>
                      {renderBlock?.(b)}
                    </Fragment>
                  )
                const s = local.find((x) => x.id === b.id)
                return s ? (
                  <EditSection
                    key={s.id}
                    section={s}
                    index={bi}
                    count={col.blocks.length}
                    callbacks={callbacks}
                    merge={merge}
                    onRemoveItem={onRemoveItem}
                    onEditItem={onEditItem}
                    onAdd={onAdd}
                    work={work}
                  />
                ) : null
              })}
              {/* "New section" sits at the end of the first wide column (else the first column). */}
              {ci ===
                Math.max(
                  0,
                  columns.findIndex((c) => c.width === 'wide')
                ) && (
                <button className="empty-slot mb-8" onClick={onNewSection}>
                  <Plus size={18} strokeWidth={1.8} /> New section
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <>
          {local.map((s, i) => (
            <EditSection
              key={s.id}
              section={s}
              index={i}
              count={local.length}
              callbacks={callbacks}
              merge={merge}
              onRemoveItem={onRemoveItem}
              onEditItem={onEditItem}
              onAdd={onAdd}
              work={work}
            />
          ))}
          <button className="empty-slot mb-8" onClick={onNewSection}>
            <Plus size={18} strokeWidth={1.8} /> New section
          </button>
        </>
      )}
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {activeItem ? (
          <div
            className={`${activeLayout === 'covers' ? 'cover' : 'tile'} dragging ${merge?.ready ? 'merging' : ''}`}
          >
            {activeLayout === 'covers' ? (
              <CoverFace item={activeItem} />
            ) : (
              <TileFace item={activeItem} />
            )}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}

/* ---------------- board ---------------- */

export interface BoardProps extends SectionEditCallbacks {
  sections: Section[]
  editing: boolean
  searching: boolean
  selectedId?: string
  launchingId?: string | null
  onLaunch: (item: LaunchItem) => void
  onContext: (item: LaunchItem, x: number, y: number) => void
  onAdd: (section: Section) => void
  onSectionsChange: (sections: Section[]) => void
  onRemoveItem: (item: LaunchItem) => void
  onEditItem: (item: LaunchItem) => void
  onNewSection: () => void
  /** Work Mode is on: edit mode dims the tiles it hides (they're never dropped from the layout). */
  work?: WorkEdit
  /** 3.0 edit mode: the current page's columns (sections drawn in place, other blocks through renderBlock). */
  columns?: Column[]
  renderBlock?: (b: Block) => React.ReactNode
}

const pickIn = (s: Section, id: string | null | undefined): string | undefined =>
  id && s.items.some((i) => i.id === id) ? id : undefined

export function Board(props: BoardProps): React.JSX.Element {
  if (props.editing) {
    return (
      <EditBoard
        sections={props.sections}
        callbacks={props}
        onSectionsChange={props.onSectionsChange}
        onRemoveItem={props.onRemoveItem}
        onEditItem={props.onEditItem}
        onAdd={props.onAdd}
        onNewSection={props.onNewSection}
        work={props.work}
        columns={props.columns}
        renderBlock={props.renderBlock}
      />
    )
  }
  const before: number[] = []
  let count = 0
  // The board's arrangement (sections, their tiles, searching or not). Tiles and sections animate to new places when
  // it changes; the hub's other re-renders (music, stats, data arriving) no longer make Motion measure 200 tiles.
  let layoutKey = props.searching ? 's' : 'b'
  for (const s of props.sections) {
    before.push(count)
    count += s.items.length
    layoutKey += `|${s.id}:${s.items.map((i) => i.id).join(',')}`
  }
  return (
    <AnimatePresence mode="popLayout">
      {props.sections.map((s, i) => (
        <SectionView
          key={s.id}
          section={s}
          // Only the sections that have the selected / launching tile see those ids, so the others skip re-rendering.
          selectedId={pickIn(s, props.selectedId)}
          launchingId={pickIn(s, props.launchingId)}
          searching={props.searching}
          onLaunch={props.onLaunch}
          onContext={props.onContext}
          onAdd={props.onAdd}
          before={before[i]}
          layoutKey={layoutKey}
        />
      ))}
    </AnimatePresence>
  )
}
