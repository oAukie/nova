import { useContext, useState } from 'react'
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
  Download
} from 'lucide-react'
import type { LaunchItem, Section } from '@shared/types'
import { downloadLabel, SOURCE_NAMES } from '@shared/games'
import { ItemIcon } from './ItemIcon'
import { useGroupProgress } from '../state/groups'
import { CoverArt } from './CoverArt'
import { TileIconSize } from '../state/tileSize'
import { RunningIds, useAchievements, useStatsLine, useTileGame } from '../state/board'
import { backlogLabel } from '../lib/library'
import { PeekContext } from '../state/peek'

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

function TileFace({ item }: { item: LaunchItem }): React.JSX.Element {
  const size = useContext(TileIconSize)
  const running = useContext(RunningIds).has(item.id)
  return (
    <>
      <div className="relative grid place-items-center" style={{ width: size, height: size }}>
        <ItemIcon item={item} size={size} />
        {item.kind === 'group' && <GroupRing id={item.id} size={size} />}
        {running && <span className="run-dot" title="Running" />}
      </div>
      <span className="tile-label">{item.name}</span>
    </>
  )
}

const sourceLabel = (s: NonNullable<LaunchItem['source']>): string =>
  s === 'manual' ? 'PC' : SOURCE_NAMES[s]

function CoverFace({ item }: { item: LaunchItem }): React.JSX.Element {
  // Real cover art already shows the title, so its label only appears on hover / when selected.
  const hasArt = !!(item.cover || item.hero)
  const running = useContext(RunningIds).has(item.id)
  const stats = useStatsLine(item)
  const ach = useAchievements(item)
  const { download, status, leftOff } = useTileGame(item)
  const complete = !!ach && ach.done >= ach.total
  return (
    <>
      <CoverArt item={item} />
      <div
        className={`${hasArt ? `cover-reveal ${leftOff ? 'h-3/5' : 'h-1/3'} from-black/80 via-black/25` : 'h-2/3 from-black/85 via-black/30'} absolute inset-x-0 bottom-0 bg-gradient-to-t to-transparent`}
      />
      {(item.source || status) && (
        <span className={`${hasArt ? 'cover-reveal' : ''} absolute left-2.5 top-2.5 flex gap-1`}>
          {item.source && <span className="cover-chip">{sourceLabel(item.source)}</span>}
          {status && <span className="cover-chip cover-chip-status">{backlogLabel(status)}</span>}
        </span>
      )}
      {running ? (
        <span className="run-pill absolute right-2.5 top-2.5">
          <i /> Running
        </span>
      ) : (
        download && (
          <span
            className="dl-pill absolute right-2.5 top-2.5"
            title="Steam isn’t done with this game yet"
          >
            <Download size={10} strokeWidth={2.6} /> {downloadLabel(download)}
          </span>
        )
      )}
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
  selected: boolean
  launching: boolean
  onLaunch: (item: LaunchItem) => void
  onContext: (item: LaunchItem, x: number, y: number) => void
}

function LaunchTile({
  item,
  layout,
  index,
  selected,
  launching,
  onLaunch,
  onContext
}: TileProps): React.JSX.Element {
  const covers = layout === 'covers'
  const stats = useStatsLine(item)
  // Folder tiles peek at their newest files when the mouse rests on them (main checks it really is a folder).
  const peek = useContext(PeekContext)
  const peekable = !!peek && item.kind === 'path'
  return (
    <motion.button
      layout
      initial={{ opacity: 0, y: covers ? 14 : 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.28, delay: Math.min(index, 12) * 0.025, ease: [0.2, 0.8, 0.2, 1] }}
      whileHover={covers ? { y: -4, scale: 1.02 } : { y: -3 }}
      whileTap={{ scale: 0.94 }}
      className={`${covers ? 'cover text-left' : 'tile'} spot ${launching ? 'launching' : ''}`}
      data-match={selected}
      data-nav=""
      title={stats ? `${item.name} · ${stats}` : item.name}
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
  /** Shown between the heading and the covers (the game spotlight). */
  banner?: React.ReactNode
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

function SectionView({
  section,
  selectedId,
  launchingId,
  searching,
  onLaunch,
  onContext,
  onAdd,
  banner
}: SectionViewProps): React.JSX.Element {
  return (
    // Its own exit: without one, a section whose tiles all left (a search with no match, Work Mode) could stay
    // on screen as an empty heading. `animate` brings it back when the same section returns mid-exit.
    <motion.section
      layout="position"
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
      {banner}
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
}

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

function SortableTile({
  item,
  layout,
  onRemove,
  onEdit,
  work
}: {
  item: LaunchItem
  layout: Section['layout']
  onRemove: (item: LaunchItem) => void
  onEdit: (item: LaunchItem) => void
  work?: WorkEdit
}): React.JSX.Element {
  const hiddenInWork = !!work?.hidden(item)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id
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
      className={`${covers ? 'cover' : 'tile'} editing cursor-grab active:cursor-grabbing ${hiddenInWork ? 'work-hidden' : ''}`}
      onDoubleClick={() => onEdit(item)}
      {...attributes}
      {...listeners}
    >
      {covers ? <CoverFace item={item} /> : <TileFace item={item} />}
      <button
        className="remove-badge"
        aria-label={`Remove ${item.name}`}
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
  onRemoveItem,
  onEditItem,
  onAdd,
  work
}: {
  section: Section
  index: number
  count: number
  callbacks: SectionEditCallbacks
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

/**
 * Whatever tile is under the pointer wins; otherwise the section under the pointer (so dropping
 * on empty space or the "+" tile appends to that section). Falls back to nearest when outside all.
 */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const item = hits.find((h) => !String(h.id).startsWith('section:'))
  if (item) return [item]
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
  work
}: {
  sections: Section[]
  callbacks: SectionEditCallbacks
  onSectionsChange: (sections: Section[]) => void
  onRemoveItem: (item: LaunchItem) => void
  onEditItem: (item: LaunchItem) => void
  onAdd: (section: Section) => void
  onNewSection: () => void
  work?: WorkEdit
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

  const onDragStart = ({ active }: DragStartEvent): void => setActiveId(String(active.id))

  // Moving into another section happens while hovering, so the grid makes room live.
  const onDragOver = ({ active, over }: DragOverEvent): void => {
    if (!over) return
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
    let next = local
    if (over) {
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
        setLocal(sections)
      }}
    >
      {local.map((s, i) => (
        <EditSection
          key={s.id}
          section={s}
          index={i}
          count={local.length}
          callbacks={callbacks}
          onRemoveItem={onRemoveItem}
          onEditItem={onEditItem}
          onAdd={onAdd}
          work={work}
        />
      ))}
      <button className="empty-slot mb-8" onClick={onNewSection}>
        <Plus size={18} strokeWidth={1.8} /> New section
      </button>
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {activeItem ? (
          <div className={`${activeLayout === 'covers' ? 'cover' : 'tile'} dragging`}>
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
  /** Banner for the first games (covers) section, e.g. the game spotlight. Not shown while searching. */
  gamesBanner?: React.ReactNode
  /** Work Mode is on: edit mode dims the tiles it hides (they're never dropped from the layout). */
  work?: WorkEdit
}

export function Board(props: BoardProps): React.JSX.Element {
  const bannerFor = props.searching
    ? undefined
    : props.sections.find((s) => s.layout === 'covers')?.id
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
      />
    )
  }
  return (
    <AnimatePresence mode="popLayout">
      {props.sections.map((s) => (
        <SectionView
          key={s.id}
          section={s}
          selectedId={props.selectedId}
          launchingId={props.launchingId}
          searching={props.searching}
          onLaunch={props.onLaunch}
          onContext={props.onContext}
          onAdd={props.onAdd}
          banner={s.id === bannerFor ? props.gamesBanner : undefined}
        />
      ))}
    </AnimatePresence>
  )
}
