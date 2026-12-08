// Pages and columns (3.0). The page bar (tabs under the header), the frame every widget / shelf gets in edit mode,
// and the Layout editor: a small map of the page where blocks are dragged between columns and pages, columns are
// added / removed / made wide or narrow, and things not on the profile's pages wait in a tray.
// The layout rules themselves (what may go where) live in shared/layout.ts.
import { useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowLeft,
  ArrowRight,
  Columns3,
  Eye,
  EyeOff,
  Globe,
  GripVertical,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  X
} from 'lucide-react'
import type { Block, Column, ColumnWidth, Page, WidgetSize } from '@shared/types'
import {
  COLUMNS_MAX,
  PAGES_MAX,
  PAGE_NAME_MAX,
  addColumn,
  addPage,
  blockKey,
  fitsColumn,
  locateBlock,
  movePage,
  placeBlock,
  removeBlock,
  removeColumn,
  renamePage,
  setColumnWidth
} from '@shared/layout'
import { ContextMenu } from './ContextMenu'

/** What the editor shows about a block (App knows the names and switches). */
export interface BlockInfo {
  name: string
  sub: string
  /** Its feature switch is off (it's placed but not drawn). */
  off?: boolean
  /** S / M / L applies. */
  sizeable: boolean
  /** Can leave the pages (sections can only move, never be taken out). */
  removable: boolean
}

const SIZES: { value: WidgetSize; label: string; title: string }[] = [
  { value: 's', label: 'S', title: 'Small' },
  { value: 'm', label: 'M', title: 'Medium' },
  { value: 'l', label: 'L', title: 'Large' }
]

function SizeChips({
  name,
  size,
  onSize
}: {
  name: string
  size: WidgetSize
  onSize: (s: WidgetSize) => void
}): React.JSX.Element {
  return (
    <div className="flex rounded-md bg-white/[0.05] p-0.5" role="radiogroup" aria-label={`${name} size`}>
      {SIZES.map((s) => (
        <button
          key={s.value}
          role="radio"
          aria-checked={size === s.value}
          title={s.title}
          className={`widget-size ${size === s.value ? 'on' : ''}`}
          onClick={() => onSize(s.value)}
        >
          {s.label}
        </button>
      ))}
    </div>
  )
}

/* ---------------- page bar ---------------- */

export function PageBar({
  pages,
  current,
  editing,
  mode,
  onPick,
  onMode,
  onChange,
  onDelete,
  newId
}: {
  pages: Page[]
  current: string
  editing: boolean
  mode: 'tiles' | 'layout'
  onPick: (id: string) => void
  onMode: (mode: 'tiles' | 'layout') => void
  onChange: (pages: Page[]) => void
  onDelete: (id: string) => void
  newId: () => string
}): React.JSX.Element | null {
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const lastWheel = useRef(0)
  if (pages.length < 2 && !editing) return null

  const startRename = (p: Page): void => {
    setDraft(p.name)
    setRenaming(p.id)
  }
  const commitRename = (): void => {
    if (renaming) onChange(renamePage(pages, renaming, draft))
    setRenaming(null)
  }
  const step = (delta: number): void => {
    const i = pages.findIndex((p) => p.id === current)
    const next = pages[(i + delta + pages.length) % pages.length]
    if (next && next.id !== current) onPick(next.id)
  }
  const menuPage = menu ? pages.find((p) => p.id === menu.id) : undefined
  const menuIndex = menuPage ? pages.indexOf(menuPage) : -1

  return (
    <div
      className="page-bar"
      role="tablist"
      aria-label="Pages"
      onWheel={(e) => {
        // One page per wheel gesture (a fast flick sends many events).
        const now = e.timeStamp
        if (now - lastWheel.current < 280 || Math.abs(e.deltaY) + Math.abs(e.deltaX) < 4) return
        lastWheel.current = now
        step((e.deltaY || e.deltaX) > 0 ? 1 : -1)
      }}
    >
      {pages.map((p) =>
        renaming === p.id ? (
          <input
            key={p.id}
            autoFocus
            className="page-tab page-tab-input"
            value={draft}
            maxLength={PAGE_NAME_MAX}
            aria-label="Page name"
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename()
              if (e.key === 'Escape') {
                e.stopPropagation()
                setRenaming(null)
              }
            }}
          />
        ) : (
          <button
            key={p.id}
            role="tab"
            aria-selected={p.id === current}
            className={`page-tab ${p.id === current ? 'on' : ''}`}
            onClick={() => onPick(p.id)}
            onDoubleClick={() => editing && startRename(p)}
            onContextMenu={(e) => {
              if (!editing) return
              e.preventDefault()
              setMenu({ id: p.id, x: e.clientX, y: e.clientY })
            }}
            title={editing ? 'Double-click to rename, right-click for more' : undefined}
          >
            {p.name}
          </button>
        )
      )}
      {editing && pages.length < PAGES_MAX && (
        <button
          className="page-tab page-tab-add"
          title="New page"
          aria-label="New page"
          onClick={() => {
            const id = newId().slice(0, 12)
            const name = `Page ${pages.length + 1}`
            onChange(addPage(pages, id, name))
            onPick(id)
            // Name it right away (Enter keeps "Page N").
            setDraft(name)
            setRenaming(id)
          }}
        >
          <Plus size={14} />
        </button>
      )}
      <div className="flex-1" />
      {editing && (
        <div className="flex rounded-lg bg-white/[0.05] p-0.5" role="radiogroup" aria-label="What to edit">
          <button
            role="radio"
            aria-checked={mode === 'tiles'}
            className={`seg seg-label ${mode === 'tiles' ? 'seg-on' : ''}`}
            title="Move tiles, rename sections, size widgets"
            onClick={() => onMode('tiles')}
          >
            <LayoutGrid size={13} /> Tiles
          </button>
          <button
            role="radio"
            aria-checked={mode === 'layout'}
            className={`seg seg-label ${mode === 'layout' ? 'seg-on' : ''}`}
            title="Move sections and widgets between columns and pages"
            onClick={() => onMode('layout')}
          >
            <Columns3 size={13} /> Layout
          </button>
        </div>
      )}
      {menu && menuPage && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={[
            { label: 'Rename', icon: Pencil, onSelect: () => startRename(menuPage) },
            {
              label: 'Move left',
              icon: ArrowLeft,
              hidden: menuIndex <= 0,
              onSelect: () => onChange(movePage(pages, menuPage.id, -1))
            },
            {
              label: 'Move right',
              icon: ArrowRight,
              hidden: menuIndex >= pages.length - 1,
              onSelect: () => onChange(movePage(pages, menuPage.id, 1))
            },
            {
              label: 'Delete page',
              icon: Trash2,
              danger: true,
              hidden: pages.length < 2,
              onSelect: () => onDelete(menuPage.id)
            }
          ]}
        />
      )}
    </div>
  )
}

/* ---------------- edit frame (Tiles mode) ---------------- */

/** A widget / shelf / web panel in edit mode: its name, size and hide / remove, around the real thing or a stub. */
export function BlockFrame({
  info,
  size,
  onSize,
  onShow,
  onRemove,
  children
}: {
  info: BlockInfo
  size?: WidgetSize
  onSize?: (s: WidgetSize) => void
  /** Hide / show (its feature switch). */
  onShow?: (shown: boolean) => void
  /** Take it off this profile's pages. */
  onRemove?: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={`widget-edit block-frame ${info.off ? 'is-off' : ''}`}>
      <div className="widget-edit-bar">
        <span className="min-w-0 flex-1 truncate">{info.name}</span>
        {info.sizeable && onSize && <SizeChips name={info.name} size={size ?? 'm'} onSize={onSize} />}
        {onShow && (
          <button
            className="widget-eye"
            title={info.off ? `Show ${info.name}` : `Hide ${info.name}`}
            aria-label={info.off ? `Show ${info.name}` : `Hide ${info.name}`}
            aria-pressed={!info.off}
            onClick={() => onShow(!!info.off)}
          >
            {info.off ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        )}
        {info.removable && onRemove && (
          <button
            className="widget-eye"
            title={`Take ${info.name} off this page`}
            aria-label={`Take ${info.name} off this page`}
            onClick={onRemove}
          >
            <X size={14} />
          </button>
        )}
      </div>
      <div className="widget-edit-body">
        {info.off ? <div className="block-stub">Hidden. Turn it on with the eye.</div> : children}
      </div>
    </div>
  )
}

/** A placeholder in edit mode for things that shouldn't run while editing (a shelf, a web page, Jump back in). */
export function BlockStub({ text }: { text: string }): React.JSX.Element {
  return <div className="block-stub">{text}</div>
}

/* ---------------- layout editor ---------------- */

function BlockCard({
  block,
  info,
  pages,
  pageId,
  open,
  onToggle,
  onSize,
  onMoveTo,
  onRemove,
  onShow
}: {
  block: Block
  info: BlockInfo
  pages: Page[]
  pageId: string
  open: boolean
  onToggle: () => void
  onSize: (s: WidgetSize) => void
  onMoveTo: (pageId: string) => void
  onRemove: () => void
  onShow?: (shown: boolean) => void
}): React.JSX.Element {
  const key = blockKey(block)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: key, data: { block } })
  const size = block.type === 'widget' || block.type === 'web' ? (block.size ?? 'm') : undefined
  return (
    <div
      ref={setNodeRef}
      className={`layout-card ${block.type === 'section' ? 'is-section' : ''} ${info.off ? 'off' : ''} ${isDragging ? 'is-dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-block={key}
    >
      <div className="flex items-center gap-1.5">
        <button
          ref={setActivatorNodeRef}
          className="widget-grip"
          title="Drag to move"
          aria-label={`Move ${info.name}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={14} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] text-ink">{info.name}</div>
          <div className="truncate text-[11px] text-ink-faint">{info.sub}</div>
        </div>
        {size && info.sizeable && <SizeChips name={info.name} size={size} onSize={onSize} />}
        {onShow && (
          <button
            className="widget-eye"
            title={info.off ? `Show ${info.name}` : `Hide ${info.name}`}
            aria-label={info.off ? `Show ${info.name}` : `Hide ${info.name}`}
            aria-pressed={!info.off}
            onClick={() => onShow(!!info.off)}
          >
            {info.off ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        )}
        <button
          className="widget-eye"
          title="More"
          aria-label={`More for ${info.name}`}
          aria-expanded={open}
          onClick={onToggle}
        >
          <MoreHorizontal size={14} />
        </button>
      </div>
      {open && (
        <div className="layout-card-more">
          {pages.length > 1 && <span className="text-ink-faint">Move to</span>}
          {pages
            .filter((p) => p.id !== pageId)
            .map((p) => (
              <button key={p.id} className="chip-btn" onClick={() => onMoveTo(p.id)}>
                {p.name}
              </button>
            ))}
          {info.removable && (
            <button className="chip-btn danger" onClick={onRemove}>
              <X size={12} /> Take off the page
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function ColumnBox({
  page,
  column,
  info,
  pages,
  openKey,
  setOpenKey,
  onChange,
  onShow,
  canRemove
}: {
  page: Page
  column: Column
  info: (b: Block) => BlockInfo
  pages: Page[]
  openKey: string | null
  setOpenKey: (k: string | null) => void
  onChange: (pages: Page[]) => void
  onShow: (b: Block, shown: boolean) => void
  canRemove: boolean
}): React.JSX.Element {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${column.id}`, data: { column } })
  const setWidth = (w: ColumnWidth): void => onChange(setColumnWidth(pages, page.id, column.id, w))
  return (
    <div className={`layout-col layout-col-${column.width} ${isOver ? 'is-over' : ''}`}>
      <div className="mb-2 flex items-center gap-1.5">
        <div className="flex rounded-md bg-white/[0.05] p-0.5" role="radiogroup" aria-label="Column width">
          {(['wide', 'narrow'] as const).map((w) => (
            <button
              key={w}
              role="radio"
              aria-checked={column.width === w}
              className={`widget-size ${column.width === w ? 'on' : ''}`}
              onClick={() => setWidth(w)}
            >
              {w === 'wide' ? 'Wide' : 'Narrow'}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        {canRemove && (
          <button
            className="widget-eye"
            title="Remove this column (its things move next door)"
            aria-label="Remove this column"
            onClick={() => onChange(removeColumn(pages, page.id, column.id))}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
      <SortableContext id={column.id} items={column.blocks.map(blockKey)} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className="flex min-h-[72px] flex-col gap-1.5">
          {column.blocks.map((b) => {
            const key = blockKey(b)
            const i = info(b)
            return (
              <BlockCard
                key={key}
                block={b}
                info={i}
                pages={pages}
                pageId={page.id}
                open={openKey === key}
                onToggle={() => setOpenKey(openKey === key ? null : key)}
                onSize={(size) =>
                  onChange(
                    pages.map((p) => ({
                      ...p,
                      columns: p.columns.map((c) => ({
                        ...c,
                        blocks: c.blocks.map((x) =>
                          blockKey(x) === key && (x.type === 'widget' || x.type === 'web')
                            ? size === 'm'
                              ? { ...x, size: undefined }
                              : { ...x, size }
                            : x
                        )
                      }))
                    }))
                  )
                }
                onMoveTo={(pid) => {
                  setOpenKey(null)
                  onChange(placeBlock(pages, b, pid))
                }}
                onRemove={() => {
                  setOpenKey(null)
                  onChange(removeBlock(pages, key))
                }}
                onShow={b.type === 'widget' || b.type === 'shelf' || b.type === 'recent' ? (on) => onShow(b, on) : undefined}
              />
            )
          })}
          {column.blocks.length === 0 && <div className="layout-empty">Drop things here</div>}
        </div>
      </SortableContext>
    </div>
  )
}

function PageTarget({ page }: { page: Page }): React.JSX.Element {
  const { setNodeRef, isOver } = useDroppable({ id: `page:${page.id}` })
  return (
    <div ref={setNodeRef} className={`layout-page-target ${isOver ? 'is-over' : ''}`}>
      {page.name}
    </div>
  )
}

/** Pointer first (a page tab, a card, a column under it), else the nearest card. */
const layoutCollision: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const page = hits.find((h) => String(h.id).startsWith('page:'))
  if (page) return [page]
  const card = hits.find((h) => !String(h.id).startsWith('col:'))
  if (card) return [card]
  const col = hits.find((h) => String(h.id).startsWith('col:'))
  if (col) return [col]
  return closestCenter(args)
}

/** Edit mode → Layout: the page as a small map of columns and cards. */
export function LayoutEditor({
  pages,
  pageId,
  info,
  tray,
  webCount,
  webMax,
  onChange,
  onShow,
  onAddWeb,
  onNewSection,
  newId
}: {
  pages: Page[]
  pageId: string
  info: (b: Block) => BlockInfo
  /** Things not on this profile's pages (widgets, shelves, Jump back in). */
  tray: Block[]
  webCount: number
  webMax: number
  onChange: (pages: Page[]) => void
  onShow: (b: Block, shown: boolean) => void
  onAddWeb: () => void
  onNewSection: () => void
  newId: () => string
}): React.JSX.Element {
  const page = pages.find((p) => p.id === pageId) ?? pages[0]
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [dragging, setDragging] = useState<Block | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const onDragStart = ({ active }: DragStartEvent): void => {
    setOpenKey(null)
    setDragging((active.data.current?.block as Block | undefined) ?? null)
  }
  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    setDragging(null)
    const block = active.data.current?.block as Block | undefined
    if (!block || !over) return
    const overId = String(over.id)
    if (overId.startsWith('page:')) {
      onChange(placeBlock(pages, block, overId.slice(5)))
      return
    }
    if (overId.startsWith('col:')) {
      const col = page.columns.find((c) => `col:${c.id}` === overId)
      if (col && !fitsColumn(block, col.width)) return
      onChange(placeBlock(pages, block, page.id, overId.slice(4)))
      return
    }
    if (overId === blockKey(block)) return
    const at = locateBlock(pages, overId)
    if (!at) return
    const col = pages[at.page].columns[at.column]
    if (!fitsColumn(block, col.width)) return
    onChange(placeBlock(pages, block, pages[at.page].id, col.id, at.index))
  }

  const addCol = (): void => {
    const hasWide = page.columns.some((c) => c.width === 'wide')
    onChange(addColumn(pages, page.id, `${page.id}-${newId().slice(0, 6)}`, hasWide ? 'narrow' : 'wide'))
  }

  return (
    <div className="layout-editor">
      <p className="mb-3 px-1 text-[12px] leading-snug text-ink-faint">
        Drag the grips to move things between columns, or onto another page while dragging. Sections can move but not
        leave; widgets and shelves can be taken off and come back from the tray below.
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={layoutCollision}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        {/* Always drawn (not only while dragging), so the cards don't jump when a drag starts. */}
        {pages.length > 1 && (
          <div className={`mb-3 flex flex-wrap gap-2 transition-opacity ${dragging ? '' : 'opacity-50'}`}>
            <span className="self-center text-[11.5px] text-ink-faint">Move to another page: drop a card on it</span>
            {pages
              .filter((p) => p.id !== page.id)
              .map((p) => (
                <PageTarget key={p.id} page={p} />
              ))}
          </div>
        )}
        <div className="layout-cols">
          {page.columns.map((c) => (
            <ColumnBox
              key={c.id}
              page={page}
              column={c}
              info={info}
              pages={pages}
              openKey={openKey}
              setOpenKey={setOpenKey}
              onChange={onChange}
              onShow={onShow}
              canRemove={page.columns.length > 1}
            />
          ))}
          {page.columns.length < COLUMNS_MAX && (
            <button className="layout-col-add" onClick={addCol} title="Add a column">
              <Plus size={16} /> Column
            </button>
          )}
        </div>
        <DragOverlay dropAnimation={{ duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
          {dragging ? (
            <div className="layout-card is-overlay">
              <div className="truncate text-[13px] text-ink">{info(dragging).name}</div>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      <div className="mt-4">
        <div className="mb-1.5 px-1 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-ink-dim">
          Add to this page
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button className="chip-btn" onClick={onNewSection} title="An empty section for tiles">
            <Plus size={12} /> New section
          </button>
          {tray.map((b) => (
            <button
              key={blockKey(b)}
              className="chip-btn"
              onClick={() => {
                onChange(placeBlock(pages, b, page.id))
                // Placing a widget that's switched off also switches it on (else it would sit there hidden).
                if (info(b).off) onShow(b, true)
              }}
              title={info(b).sub}
            >
              <Plus size={12} /> {info(b).name}
            </button>
          ))}
          <button
            className="chip-btn"
            disabled={webCount >= webMax}
            title={webCount >= webMax ? `Up to ${webMax} web panels` : 'A website, live inside Nova'}
            onClick={onAddWeb}
          >
            <Globe size={12} /> Web panel…
          </button>
          {tray.length === 0 && (
            <span className="self-center px-1 text-[11.5px] text-ink-faint">
              Every widget and shelf is already on a page.
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
