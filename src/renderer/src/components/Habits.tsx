// Habits widget (3.0): tick today's habits off, keep a streak going (only the days a habit is meant for count),
// and at L see the last 5 weeks as dots (click a past dot to fix it). Add and edit inline: name, days, glyph and an
// optional reminder time. Main owns the data (main/checkins.ts); this only sends changes.
import { memo, useState } from 'react'
import {
  BookOpen,
  Brain,
  Check,
  Droplet,
  Dumbbell,
  Flame,
  Footprints,
  Gamepad2,
  Heart,
  Leaf,
  Moon,
  Music,
  Pencil,
  Plus,
  type LucideIcon
} from 'lucide-react'
import type { Habit, WidgetSize } from '@shared/types'
import {
  ALL_DAYS,
  HABIT_GLYPHS,
  HABIT_NAME_MAX,
  HABITS_MAX,
  habitDaysLabel,
  habitGrid,
  isDone,
  isScheduled,
  streakOf
} from '@shared/checkins'
import { Card } from './Widgets'
import { DayChips } from './DayChips'
import { useCheckins } from '../state/checkins'

const ICONS: Record<(typeof HABIT_GLYPHS)[number], LucideIcon> = {
  check: Check,
  dumbbell: Dumbbell,
  book: BookOpen,
  droplet: Droplet,
  moon: Moon,
  music: Music,
  brain: Brain,
  footprints: Footprints,
  leaf: Leaf,
  pencil: Pencil,
  heart: Heart,
  gamepad: Gamepad2
}
const iconOf = (g?: string): LucideIcon => ICONS[(g ?? 'check') as keyof typeof ICONS] ?? Check

const newId = (): string => `h-${Math.random().toString(36).slice(2, 10)}`

/** Rows shown by size: S = 3 (today's first), M and L = all. */
const ROWS: Record<WidgetSize, number> = { s: 3, m: HABITS_MAX, l: HABITS_MAX }

function HabitForm({
  start,
  onSave,
  onCancel,
  onDelete
}: {
  start: Habit
  onSave: (h: Habit) => void
  onCancel: () => void
  onDelete?: () => void
}): React.JSX.Element {
  const [draft, setDraft] = useState<Habit>(start)
  const patch = (p: Partial<Habit>): void => setDraft((cur) => ({ ...cur, ...p }))
  const ok = draft.name.trim().length > 0 && draft.days.length > 0
  const save = (): void => {
    if (ok) onSave({ ...draft, name: draft.name.trim() })
  }
  return (
    <form
      className="habit-form"
      data-keycapture="true"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
    >
      <input
        className="input !h-8 w-full !leading-[30px] text-[13px]"
        placeholder="A habit, like “Stretch” or “Read 20 pages”"
        value={draft.name}
        maxLength={HABIT_NAME_MAX}
        autoFocus
        onChange={(e) => patch({ name: e.target.value })}
        aria-label="Habit name"
      />
      <div className="flex flex-wrap gap-1" role="group" aria-label="Glyph">
        {HABIT_GLYPHS.map((g) => {
          const Icon = ICONS[g]
          const on = (draft.glyph ?? 'check') === g
          return (
            <button
              key={g}
              type="button"
              className={`chip !h-7 !w-7 justify-center !px-0 ${on ? 'chip-on' : ''}`}
              aria-pressed={on}
              aria-label={g}
              onClick={() => patch({ glyph: g === 'check' ? undefined : g })}
            >
              <Icon size={13} />
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <DayChips days={draft.days} onChange={(days) => patch({ days })} />
        <span className="text-[11.5px] text-ink-faint">{draft.days.length ? habitDaysLabel(draft.days) : 'Pick a day'}</span>
      </div>
      <label className="flex items-center gap-2 text-[12px] text-ink-dim">
        Remind me at
        <input
          type="time"
          className="input !h-7 w-[110px] py-0 !leading-[26px] text-[12.5px]"
          value={draft.remindAt ?? ''}
          onChange={(e) => patch({ remindAt: e.target.value || undefined })}
        />
        <span className="text-ink-faint">{draft.remindAt ? 'if not done yet' : 'off'}</span>
      </label>
      <div className="flex items-center gap-1.5">
        {onDelete && (
          <button type="button" className="btn !h-8 text-[12.5px]" onClick={onDelete}>
            Delete
          </button>
        )}
        <span className="flex-1" />
        <button type="button" className="btn !h-8 text-[12.5px]" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary !h-8 text-[12.5px]" disabled={!ok}>
          Save
        </button>
      </div>
    </form>
  )
}

function HabitsWidgetView({ size = 'm' }: { size?: WidgetSize }): React.JSX.Element {
  const { checkins, today, loaded } = useCheckins()
  const [editing, setEditing] = useState<string | null>(null) // a habit id, or 'new'
  const habits = checkins.habits
  const save = (list: Habit[]): void => {
    window.api.setHabits(list).catch(() => {})
    setEditing(null)
  }
  const toggle = (id: string, date: string): void => {
    window.api.checkHabit(id, date, !isDone(checkins, id, date)).catch(() => {})
  }

  // Today's habits first (S shows only the first few); the rest keep their order.
  const ordered = today
    ? [...habits.filter((h) => isScheduled(h, today)), ...habits.filter((h) => !isScheduled(h, today))]
    : habits
  const shown = ordered.slice(0, ROWS[size])
  const doneToday = today ? habits.filter((h) => isScheduled(h, today) && isDone(checkins, h.id, today)).length : 0
  const dueToday = today ? habits.filter((h) => isScheduled(h, today)).length : 0

  const add =
    habits.length < HABITS_MAX ? (
      <button
        className="icon-btn !h-7 !w-7"
        title="Add a habit"
        aria-label="Add a habit"
        onClick={() => setEditing('new')}
      >
        <Plus size={14} />
      </button>
    ) : undefined

  let body: React.ReactNode
  if (!loaded) body = <p className="text-[12.5px] text-ink-faint">Loading…</p>
  else
    body = (
      <>
        {dueToday > 0 && (
          <div className="mb-2.5 text-[12px] text-ink-faint">
            {doneToday === dueToday ? 'All done for today' : `${doneToday} of ${dueToday} done today`}
          </div>
        )}
        <div className="flex flex-col gap-2">
          {shown.map((h) => {
            if (editing === h.id)
              return (
                <HabitForm
                  key={h.id}
                  start={h}
                  onCancel={() => setEditing(null)}
                  onSave={(x) => save(habits.map((o) => (o.id === h.id ? x : o)))}
                  onDelete={() => save(habits.filter((o) => o.id !== h.id))}
                />
              )
            const Icon = iconOf(h.glyph)
            const meant = !!today && isScheduled(h, today)
            const done = !!today && isDone(checkins, h.id, today)
            const streak = today ? streakOf(h, checkins.done[h.id], today) : 0
            return (
              <div key={h.id} className={`habit-row ${meant ? '' : 'is-rest'}`}>
                <div className="flex items-center gap-2.5">
                  <button
                    className={`habit-check ${done ? 'is-done' : ''}`}
                    disabled={!meant}
                    aria-pressed={done}
                    aria-label={`${h.name}: ${done ? 'done today' : meant ? 'not done yet' : 'not meant for today'}`}
                    title={meant ? (done ? 'Done today (click to undo)' : 'Mark done') : 'Not meant for today'}
                    onClick={() => toggle(h.id, today)}
                  >
                    {done && <Check size={13} strokeWidth={3} />}
                  </button>
                  <Icon size={14} className="shrink-0 text-ink-faint" />
                  <button
                    className="min-w-0 flex-1 truncate text-left text-[13px] text-ink-dim hover:text-ink"
                    title={`${habitDaysLabel(h.days)}${h.remindAt ? ` · reminder ${h.remindAt}` : ''} · click to edit`}
                    onClick={() => setEditing(h.id)}
                  >
                    {h.name}
                  </button>
                  {meant || streak ? (
                    <span
                      className={`flex shrink-0 items-center gap-1 text-[12px] tabular-nums ${streak ? 'text-ink-dim' : 'text-ink-faint'}`}
                      title={`${streak}-day streak (counting the days it’s meant for)`}
                    >
                      <Flame size={12} className={streak ? 'habit-flame' : ''} /> {streak}
                    </span>
                  ) : (
                    <span className="shrink-0 text-[11.5px] text-ink-faint">Rest day</span>
                  )}
                </div>
                {size === 'l' && today && (
                  <div className="habit-grid" role="group" aria-label={`${h.name}, the last 5 weeks`}>
                    {habitGrid(h, checkins.done[h.id], today).flat().map((c) => (
                      <button
                        key={c.date}
                        className={`habit-dot ${c.done ? 'is-done' : ''} ${c.scheduled ? '' : 'is-off'} ${c.today ? 'is-today' : ''}`}
                        disabled={c.future}
                        title={`${c.date}${c.done ? ' · done' : c.scheduled ? '' : ' · not meant for that day'}`}
                        aria-label={`${c.date}: ${c.done ? 'done' : 'not done'}`}
                        onClick={() => toggle(h.id, c.date)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          {ordered.length > shown.length && (
            <div className="text-[11.5px] text-ink-faint">+ {ordered.length - shown.length} more (make the widget bigger)</div>
          )}
          {editing === 'new' && (
            <HabitForm
              start={{ id: newId(), name: '', days: [...ALL_DAYS] }}
              onCancel={() => setEditing(null)}
              onSave={(x) => save([...habits, x])}
            />
          )}
          {!habits.length && editing !== 'new' && (
            <div className="flex flex-col items-start gap-2">
              <p className="text-[12.5px] leading-relaxed text-ink-faint">
                Track a few habits: tick them off each day and keep your streak going.
              </p>
              <button className="chip-btn" onClick={() => setEditing('new')}>
                <Plus size={12} /> Add a habit
              </button>
            </div>
          )}
        </div>
      </>
    )

  return (
    <div id="widget-habits">
      <Card title="Habits" aside={add}>
        {body}
      </Card>
    </div>
  )
}

/** Memoized: it keeps its own data, so hub re-renders skip it. */
export const HabitsWidget = memo(HabitsWidgetView)
