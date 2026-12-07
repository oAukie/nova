// Widget edit mode (2.6). In edit mode (Ctrl+E / the grid button) every widget in the side column gets a grip (drag
// to reorder), an eye (hide) and S / M / L; hidden ones wait at the end as slim "Show …" rows. The shelves above the
// first games section get the same treatment in an "Above your games" card. Order and sizes are saved in settings
// (widgetOrder / widgetSize / shelfOrder); hiding uses the show* switches, so Settings → Widgets stays in sync.
import { Fragment } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Eye, EyeOff, GripVertical } from 'lucide-react'
import type { WidgetSize } from '@shared/types'

export interface BoardPiece<Id extends string> {
  id: Id
  name: string
  /** Its show* switch is on. */
  shown: boolean
  /** One line for the shelf list ("the game you played last, with Play"). */
  hint?: string
}

const SIZES: { value: WidgetSize; label: string; title: string }[] = [
  { value: 's', label: 'S', title: 'Small' },
  { value: 'm', label: 'M', title: 'Medium' },
  { value: 'l', label: 'L', title: 'Large' }
]

/** Moves `id` to where `over` is in the full order (hidden ones keep their places). */
function reordered<Id extends string>(order: Id[], id: Id, over: Id): Id[] {
  const from = order.indexOf(id)
  const to = order.indexOf(over)
  return from < 0 || to < 0 || from === to ? order : arrayMove(order, from, to)
}

function useListSensors(): ReturnType<typeof useSensors> {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
}

function SortableWidget({
  piece,
  size,
  onSize,
  onShow,
  children
}: {
  piece: BoardPiece<string>
  size: WidgetSize
  onSize?: (size: WidgetSize) => void
  onShow: (shown: boolean) => void
  children: React.ReactNode
}): React.JSX.Element {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: piece.id })
  return (
    <div
      ref={setNodeRef}
      className={`widget-edit ${isDragging ? 'is-dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <div className="widget-edit-bar">
        <button
          ref={setActivatorNodeRef}
          className="widget-grip"
          title="Drag to move"
          aria-label={`Move ${piece.name}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={14} />
        </button>
        <span className="min-w-0 flex-1 truncate">{piece.name}</span>
        {onSize && (
          <div className="flex rounded-md bg-white/[0.05] p-0.5" role="radiogroup" aria-label={`${piece.name} size`}>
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
        )}
        <button
          className="widget-eye"
          title={`Hide ${piece.name}`}
          aria-label={`Hide ${piece.name}`}
          onClick={() => onShow(false)}
        >
          <Eye size={14} />
        </button>
      </div>
      <div className="widget-edit-body">{children}</div>
    </div>
  )
}

function HiddenRows<Id extends string>({
  pieces,
  onShow
}: {
  pieces: BoardPiece<Id>[]
  onShow: (id: Id) => void
}): React.JSX.Element | null {
  if (!pieces.length) return null
  return (
    <div className="flex flex-col gap-1.5">
      {pieces.map((p) => (
        <button
          key={p.id}
          className="widget-hidden-row"
          title={`Show ${p.name} again`}
          onClick={() => onShow(p.id)}
        >
          <EyeOff size={13} /> <span className="flex-1 truncate text-left">{p.name}</span>
          <span className="text-accent">Show</span>
        </button>
      ))}
    </div>
  )
}

/** The side column: widgets in the saved order; in edit mode with grips, eyes, sizes and the hidden ones. */
export function WidgetColumn<Id extends string>({
  pieces,
  order,
  sizes,
  editing,
  render,
  onOrder,
  onSize,
  onShow
}: {
  /** Every widget, in the saved order. */
  pieces: BoardPiece<Id>[]
  order: Id[]
  sizes: Partial<Record<Id, WidgetSize>>
  editing: boolean
  render: (id: Id, size: WidgetSize) => React.ReactNode
  onOrder: (order: Id[]) => void
  onSize: (id: Id, size: WidgetSize) => void
  onShow: (id: Id, shown: boolean) => void
}): React.JSX.Element {
  const sensors = useListSensors()
  const shown = pieces.filter((p) => p.shown)
  if (!editing)
    return (
      <>
        {shown.map((p) => (
          <Fragment key={p.id}>{render(p.id, sizes[p.id] ?? 'm')}</Fragment>
        ))}
      </>
    )
  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    if (over && active.id !== over.id) onOrder(reordered(order, active.id as Id, over.id as Id))
  }
  return (
    <>
      <p className="px-1 text-[11.5px] leading-snug text-ink-faint">
        Drag the grips to move widgets; S / M / L changes their size.
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={shown.map((p) => p.id)} strategy={verticalListSortingStrategy}>
          {shown.map((p) => (
            <SortableWidget
              key={p.id}
              piece={p}
              size={sizes[p.id] ?? 'm'}
              onSize={(s) => onSize(p.id, s)}
              onShow={(on) => onShow(p.id, on)}
            >
              {render(p.id, sizes[p.id] ?? 'm')}
            </SortableWidget>
          ))}
        </SortableContext>
      </DndContext>
      <HiddenRows pieces={pieces.filter((p) => !p.shown)} onShow={(id) => onShow(id, true)} />
    </>
  )
}

function ShelfRow({
  piece,
  onShow
}: {
  piece: BoardPiece<string>
  onShow: (shown: boolean) => void
}): React.JSX.Element {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: piece.id })
  return (
    <div
      ref={setNodeRef}
      className={`shelf-row ${piece.shown ? '' : 'off'} ${isDragging ? 'is-dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        ref={setActivatorNodeRef}
        className="widget-grip"
        title="Drag to move"
        aria-label={`Move ${piece.name}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={14} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] text-ink">{piece.name}</div>
        {piece.hint && <div className="truncate text-[11.5px] text-ink-faint">{piece.hint}</div>}
      </div>
      <button
        className="widget-eye"
        title={piece.shown ? `Hide ${piece.name}` : `Show ${piece.name}`}
        aria-label={piece.shown ? `Hide ${piece.name}` : `Show ${piece.name}`}
        aria-pressed={piece.shown}
        onClick={() => onShow(!piece.shown)}
      >
        {piece.shown ? <Eye size={14} /> : <EyeOff size={14} />}
      </button>
    </div>
  )
}

/** Edit mode: the shelves shown above the first games section, as a sortable list with eyes. */
export function ShelfEditor<Id extends string>({
  pieces,
  order,
  onOrder,
  onShow
}: {
  pieces: BoardPiece<Id>[]
  order: Id[]
  onOrder: (order: Id[]) => void
  onShow: (id: Id, shown: boolean) => void
}): React.JSX.Element {
  const sensors = useListSensors()
  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    if (over && active.id !== over.id) onOrder(reordered(order, active.id as Id, over.id as Id))
  }
  return (
    <section className="edit-section mb-5 rounded-2xl p-3.5" aria-label="Above your games">
      <div className="mb-2.5 flex items-baseline gap-2">
        <h2 className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-ink-dim">
          Above your games
        </h2>
        <span className="text-[11.5px] text-ink-faint">
          shown over the first covers section, in this order
        </span>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={pieces.map((p) => p.id)} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2 xl:grid-cols-3">
            {pieces.map((p) => (
              <ShelfRow key={p.id} piece={p} onShow={(on) => onShow(p.id, on)} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </section>
  )
}
