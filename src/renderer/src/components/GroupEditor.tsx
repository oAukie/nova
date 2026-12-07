// Launch groups: one tile that opens several apps / sites / folders in order. The editor is used inline in the
// Add dialog ("Launch group" tab) and inside GroupDialog when editing an existing group.
import { useEffect, useMemo, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Globe, GripVertical, LayoutGrid, Loader2, Plus, Search, X } from 'lucide-react'
import type { GroupStep, LaunchItem, StartApp } from '@shared/types'
import { GROUP_DELAYS, GROUP_MAX_STEPS } from '@shared/settings'
import { COLOR_PRESETS, GLYPHS, colorsFor, nameFromUrl, normalizeUrl } from '../lib/visuals'
import { newId } from '../state/useNova'
import { cleanLaunchOptions } from '@shared/launch'
import { ItemIcon } from './ItemIcon'
import { ShortcutRecorder } from './ShortcutRecorder'
import type { ShortcutScope } from '../lib/shortcuts'
import { Modal } from './Modal'

export interface GroupDraft {
  name: string
  glyph?: string
  colors?: [string, string]
  steps: GroupStep[]
  /** Its own global shortcut (2.3). */
  hotkey?: string
}

type StepSource = Pick<
  LaunchItem,
  | 'name'
  | 'kind'
  | 'target'
  | 'icon'
  | 'glyph'
  | 'colors'
  | 'cover'
  | 'startMenuName'
  | 'args'
  | 'cwd'
  | 'browser'
  | 'appWindow'
>

function stepFrom(i: StepSource): GroupStep {
  return {
    id: newId(),
    name: i.name,
    kind: i.kind === 'group' || i.kind === 'stack' ? 'app' : i.kind,
    target: i.target,
    ...(i.icon ? { icon: i.icon } : {}),
    ...(i.glyph ? { glyph: i.glyph } : {}),
    ...(i.colors ? { colors: i.colors } : {}),
    ...(i.cover ? { cover: i.cover } : {}),
    ...(i.startMenuName ? { startMenuName: i.startMenuName } : {}),
    // 2.6: a tile's arguments / start folder / browser go with it.
    ...cleanLaunchOptions(i.target, i),
    delayMs: 0
  }
}

const delayLabel = (ms: number): string => (ms ? `Wait ${ms / 1000} s` : 'No wait')

/** The group's icon as the tile shows it (step icons in a 2×2 grid, or the chosen glyph). */
function draftIcon(
  d: GroupDraft
): Pick<LaunchItem, 'name' | 'kind' | 'glyph' | 'colors' | 'steps'> {
  return {
    name: d.name || 'Group',
    kind: 'group',
    glyph: d.glyph,
    colors: d.colors,
    steps: d.steps
  }
}

export function GroupEditor({
  initial,
  tiles,
  saveLabel,
  shortcut,
  onSave,
  onCancel
}: {
  initial?: GroupDraft
  /** Every tile the user has (all profiles), offered as steps. */
  tiles: LaunchItem[]
  saveLabel: string
  /** Editing a saved group: its shortcut field (the group's id, and what's taken already). */
  shortcut?: { itemId: string; scope: ShortcutScope }
  onSave: (draft: GroupDraft) => void
  onCancel: () => void
}): React.JSX.Element {
  const [draft, setDraft] = useState<GroupDraft>(initial ?? { name: '', steps: [] })
  const [iconOpen, setIconOpen] = useState(false)
  const set = (patch: Partial<GroupDraft>): void => setDraft((d) => ({ ...d, ...patch }))
  const full = draft.steps.length >= GROUP_MAX_STEPS

  const addStep = (step: GroupStep): void =>
    setDraft((d) => (d.steps.length >= GROUP_MAX_STEPS ? d : { ...d, steps: [...d.steps, step] }))
  const patchStep = (id: string, patch: Partial<GroupStep>): void =>
    setDraft((d) => ({ ...d, steps: d.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
  const removeStep = (id: string): void =>
    setDraft((d) => ({ ...d, steps: d.steps.filter((s) => s.id !== id) }))

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    if (!over || active.id === over.id) return
    setDraft((d) => {
      const from = d.steps.findIndex((s) => s.id === active.id)
      const to = d.steps.findIndex((s) => s.id === over.id)
      return from < 0 || to < 0 ? d : { ...d, steps: arrayMove(d.steps, from, to) }
    })
  }

  const canSave = draft.name.trim().length > 0 && draft.steps.length > 0

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3">
        <button
          className="group-icon-btn"
          title="Change the group's icon"
          onClick={() => setIconOpen((o) => !o)}
          aria-expanded={iconOpen}
        >
          <ItemIcon item={draftIcon(draft)} size={44} />
        </button>
        <label className="flex flex-1 flex-col gap-1">
          <span className="text-[12px] text-ink-faint">Group name</span>
          <input
            autoFocus={!initial}
            className="input"
            maxLength={60}
            placeholder="e.g. Start work, Gaming night"
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
      </div>

      {shortcut && (
        <div className="mt-3">
          <ShortcutRecorder
            value={draft.hotkey}
            itemId={shortcut.itemId}
            scope={shortcut.scope}
            onChange={(hotkey) => set({ hotkey })}
          />
        </div>
      )}

      {iconOpen && (
        <div className="mt-3 rounded-xl bg-white/[0.04] p-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] text-ink-faint">Icon</span>
            <button
              className={`chip ${!draft.glyph ? 'chip-on' : ''}`}
              onClick={() => set({ glyph: undefined })}
            >
              <LayoutGrid size={12} /> Step icons
            </button>
          </div>
          <div className="grid grid-cols-[repeat(16,minmax(0,1fr))] gap-1">
            {Object.entries(GLYPHS).map(([key, Glyph]) => (
              <button
                key={key}
                title={key}
                onClick={() =>
                  set({
                    glyph: key,
                    colors: draft.colors ?? colorsFor({ name: draft.name || 'Group' })
                  })
                }
                className={`grid aspect-square place-items-center rounded-lg transition-colors ${
                  draft.glyph === key
                    ? 'bg-accent/25 text-ink ring-1 ring-accent/60'
                    : 'text-ink-dim hover:bg-white/[0.07]'
                }`}
              >
                <Glyph size={15} strokeWidth={1.8} />
              </button>
            ))}
          </div>
          {draft.glyph && (
            <div className="mt-2.5 flex items-center gap-2">
              <span className="mr-1 text-[12px] text-ink-faint">Color</span>
              {COLOR_PRESETS.map(([a, b]) => (
                <button
                  key={a}
                  aria-label={`Color ${b}`}
                  onClick={() => set({ colors: [a, b] })}
                  className={`h-5 w-5 rounded-full transition-transform hover:scale-110 ${draft.colors?.[0] === a ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-[#171a2b]' : ''}`}
                  style={{ background: `linear-gradient(145deg, ${b}, ${a})` }}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 grid grid-cols-[1fr_1fr] gap-3">
        <div className="flex min-w-0 flex-col">
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-[12px] text-ink-faint">Opens in this order</span>
            <span className="text-[11px] tabular-nums text-ink-faint">
              {draft.steps.length}/{GROUP_MAX_STEPS}
            </span>
          </div>
          <div className="scroll-area group-steps h-[292px]">
            {draft.steps.length === 0 ? (
              <div className="grid h-full place-items-center px-6 text-center text-[12.5px] leading-relaxed text-ink-faint">
                Pick tiles, apps or websites on the right. Drag to change the order.
              </div>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={onDragEnd}
              >
                <SortableContext
                  items={draft.steps.map((s) => s.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {draft.steps.map((s, i) => (
                    <StepRow
                      key={s.id}
                      step={s}
                      index={i}
                      onDelay={(delayMs) => patchStep(s.id, { delayMs })}
                      onRemove={() => removeStep(s.id)}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            )}
          </div>
        </div>
        <StepPicker
          tiles={tiles}
          full={full}
          onPick={addStep}
          onIcon={(id, icon) => patchStep(id, { icon })}
        />
      </div>

      <div className="mt-3 flex items-center gap-2 border-t border-white/[0.07] pt-3.5">
        <span className="text-[11.5px] text-ink-faint">
          {draft.steps.length > 0 && !draft.name.trim()
            ? 'Give the group a name.'
            : 'Groups open everything in one click.'}
        </span>
        <div className="flex-1" />
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() => onSave({ ...draft, name: draft.name.trim() })}
        >
          {saveLabel}
        </button>
      </div>
    </div>
  )
}

function StepRow({
  step,
  index,
  onDelay,
  onRemove
}: {
  step: GroupStep
  index: number
  onDelay: (ms: number) => void
  onRemove: () => void
}): React.JSX.Element {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: step.id
  })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group-step ${isDragging ? 'dragging' : ''}`}
    >
      <button className="group-step-grip" title="Drag to reorder" {...attributes} {...listeners}>
        <GripVertical size={14} />
      </button>
      <span className="w-4 text-right text-[11px] tabular-nums text-ink-faint">{index + 1}</span>
      <ItemIcon item={step} size={26} />
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">{step.name}</span>
      {index > 0 && (
        <select
          className="group-step-delay"
          title="How long to wait before opening this one"
          value={step.delayMs ?? 0}
          onChange={(e) => onDelay(Number(e.target.value))}
        >
          {GROUP_DELAYS.map((ms) => (
            <option key={ms} value={ms}>
              {delayLabel(ms)}
            </option>
          ))}
        </select>
      )}
      <button className="group-step-remove" title={`Remove ${step.name}`} onClick={onRemove}>
        <X size={13} />
      </button>
    </div>
  )
}

type PickSource = 'tiles' | 'apps' | 'web'

function StepPicker({
  tiles,
  full,
  onPick,
  onIcon
}: {
  tiles: LaunchItem[]
  full: boolean
  onPick: (step: GroupStep) => void
  onIcon: (stepId: string, icon: string) => void
}): React.JSX.Element {
  const [source, setSource] = useState<PickSource>(tiles.length ? 'tiles' : 'apps')
  const [query, setQuery] = useState('')
  const [apps, setApps] = useState<StartApp[] | null>(null)
  const [url, setUrl] = useState('')

  useEffect(() => {
    if (source !== 'apps' || apps) return
    window.api
      .scanApps()
      .then(setApps)
      .catch(() => setApps([]))
  }, [source, apps])

  // Tiles from every profile, once per target.
  const tileChoices = useMemo(() => {
    const seen = new Set<string>()
    return tiles.filter((t) => {
      const key = `${t.kind}:${t.target.toLowerCase()}`
      if (t.kind === 'group' || !t.target || seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [tiles])

  const q = query.trim().toLowerCase()
  const shownTiles = tileChoices.filter((t) => !q || t.name.toLowerCase().includes(q))
  const shownApps = (apps ?? []).filter((a) => !q || a.name.toLowerCase().includes(q)).slice(0, 120)

  const addSite = (): void => {
    const target = normalizeUrl(url)
    if (!target) return
    const step = stepFrom({ name: nameFromUrl(target), kind: 'web', target })
    onPick(step)
    setUrl('')
    window.api
      .fetchFavicon(target)
      .then((icon) => icon && onIcon(step.id, icon))
      .catch(() => {})
  }

  const sources: { id: PickSource; label: string }[] = [
    { id: 'tiles', label: 'Your tiles' },
    { id: 'apps', label: 'Apps' },
    { id: 'web', label: 'Website' }
  ]

  return (
    <div className="flex min-w-0 flex-col">
      <div className="mb-1.5 flex rounded-lg bg-white/[0.05] p-0.5 text-[12px]">
        {sources.map((s) => (
          <button
            key={s.id}
            onClick={() => setSource(s.id)}
            className={`group-src flex-1 rounded-md py-1 transition-colors ${source === s.id ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {source === 'web' ? (
        <div className="flex h-[264px] flex-col gap-2 pt-1">
          <label className="input flex items-center gap-2">
            <Globe size={14} className="text-ink-faint" />
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addSite()}
              placeholder="example.com"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-faint"
            />
          </label>
          <button
            className="btn self-start"
            disabled={full || !normalizeUrl(url)}
            onClick={addSite}
          >
            <Plus size={14} /> Add website
          </button>
          <p className="text-[11.5px] leading-relaxed text-ink-faint">
            It opens in your default browser, like a website tile.
          </p>
        </div>
      ) : (
        <>
          <label className="input mb-1.5 flex items-center gap-2 py-1.5">
            <Search size={13} className="text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={source === 'tiles' ? 'Search your tiles…' : 'Search apps…'}
              className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-ink-faint"
            />
          </label>
          <div className="scroll-area h-[228px]">
            {source === 'apps' && !apps ? (
              <div className="grid h-full place-items-center text-[12.5px] text-ink-faint">
                <span className="flex items-center gap-2">
                  <Loader2 size={14} className="animate-spin" /> Finding your apps…
                </span>
              </div>
            ) : (
              (source === 'tiles' ? shownTiles : shownApps).map((x) => {
                const item: StepSource =
                  'appId' in x
                    ? {
                        name: x.name,
                        kind: x.isGame ? 'game' : 'app',
                        target: x.appId,
                        icon: x.icon,
                        startMenuName: x.name
                      }
                    : x
                return (
                  <button
                    key={'appId' in x ? x.appId : x.id}
                    className="group-pick"
                    disabled={full}
                    title={
                      full ? `A group can have up to ${GROUP_MAX_STEPS} steps` : `Add ${x.name}`
                    }
                    onClick={() => onPick(stepFrom(item))}
                  >
                    <ItemIcon item={item} size={24} />
                    <span className="min-w-0 flex-1 truncate text-left">{x.name}</span>
                    <Plus size={13} className="text-ink-faint" />
                  </button>
                )
              })
            )}
            {source === 'tiles' && shownTiles.length === 0 && (
              <div className="grid h-full place-items-center text-[12.5px] text-ink-faint">
                No tiles match.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

/** Editing an existing group from its right-click menu. */
export function GroupDialog({
  item,
  tiles,
  shortcuts,
  onSave,
  onClose
}: {
  item: LaunchItem | null
  tiles: LaunchItem[]
  shortcuts: ShortcutScope
  onSave: (id: string, draft: GroupDraft) => void
  onClose: () => void
}): React.JSX.Element {
  // Keep the last item while the dialog animates closed.
  const [last, setLast] = useState<LaunchItem | null>(item)
  if (item && item !== last) setLast(item)
  const shown = item ?? last
  return (
    <Modal open={!!item} title="Edit launch group" onClose={onClose} width={680}>
      {shown && (
        <GroupEditor
          key={shown.id}
          initial={{
            name: shown.name,
            glyph: shown.glyph,
            colors: shown.colors,
            steps: shown.steps ?? [],
            hotkey: shown.hotkey
          }}
          tiles={tiles}
          saveLabel="Save"
          shortcut={{ itemId: shown.id, scope: shortcuts }}
          onSave={(draft) => {
            onSave(shown.id, draft)
            onClose()
          }}
          onCancel={onClose}
        />
      )}
    </Modal>
  )
}
