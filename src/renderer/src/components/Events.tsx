// Game events widget: countdowns to moments in games you don't want to miss (a live event, a weekly reset), and the
// dialog that adds or edits them. Main sends the Windows notifications (src/main/events.ts); this shows and edits.
import { useEffect, useMemo, useState } from 'react'
import { AlarmClock, BellRing, CalendarClock, Pencil, Play, Plus, Repeat, Timer, Trash2 } from 'lucide-react'
import type { GameEvent, LaunchItem, WidgetSize } from '@shared/types'
import { countdownLabel, EVENT_HEADS_UP, nextStart, onceAt } from '@shared/events'
import { daysLabel } from '@shared/schedule'
import { SCHEDULE_TIME } from '@shared/settings'
import { Card } from './Widgets'
import { ItemIcon } from './ItemIcon'
import { Modal } from './Modal'
import { ContextMenu } from './ContextMenu'
import { DayChips } from './DayChips'
import { timeOfDay, type ClockFormat } from '../lib/time'
import { useClock } from '../state/clock'
import { newId } from '../state/useNova'

const MINUTE = 60_000
/** Rows shown before "Show all", by widget size (2.6). */
const SHOWN: Record<WidgetSize, number> = { s: 2, m: 5, l: 10 }

/** The time, moved along every 15 s so the countdowns keep up (kept in state: render stays pure). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(id)
  }, [])
  return now
}

const pad = (n: number): string => String(n).padStart(2, '0')
const dateKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** What the dialog edits (both kinds' fields, so switching One-time ↔ Weekly keeps what was typed). */
interface Draft {
  id: string
  isNew: boolean
  name: string
  kind: 'once' | 'weekly'
  date: string
  time: string
  days: number[]
  headsUp: number
  itemId: string
  /** A reminder or timer from search (2.3) stays one when edited. */
  reminder?: GameEvent['reminder']
  /** The saved start, seconds included (timers): kept when the date and time aren't changed. */
  origAt?: string
}

function newDraft(now: number): Draft {
  const next = new Date(now)
  next.setHours(next.getHours() + 1, 0, 0, 0)
  return {
    id: newId(),
    isNew: true,
    name: '',
    kind: 'once',
    date: dateKey(next),
    time: `${pad(next.getHours())}:00`,
    days: [next.getDay()],
    headsUp: 15,
    itemId: ''
  }
}

function draftOf(ev: GameEvent, now: number): Draft {
  const base = newDraft(now)
  return {
    ...base,
    id: ev.id,
    isNew: false,
    name: ev.name,
    kind: ev.when.kind,
    ...(ev.when.kind === 'once'
      ? { date: ev.when.at.slice(0, 10), time: ev.when.at.slice(11, 16), origAt: ev.when.at }
      : { days: ev.when.days, time: ev.when.time.padStart(5, '0') }),
    headsUp: ev.headsUp,
    itemId: ev.itemId ?? '',
    reminder: ev.reminder
  }
}

/** The saved event, or why it can't be saved yet. */
function eventOf(d: Draft, now: number): GameEvent | string {
  if (!d.name.trim()) return 'Give it a name.'
  if (!SCHEDULE_TIME.test(d.time)) return 'Pick a time.'
  const base = {
    id: d.id,
    name: d.name.trim().slice(0, 60),
    headsUp: d.headsUp,
    ...(d.itemId ? { itemId: d.itemId } : {}),
    ...(d.reminder ? { reminder: d.reminder } : {})
  }
  if (d.kind === 'weekly') {
    if (!d.days.length) return 'Pick at least one day.'
    return { ...base, when: { kind: 'weekly', days: d.days, time: d.time } }
  }
  const typed = `${d.date}T${d.time}`
  const at = d.origAt?.startsWith(typed) ? d.origAt : typed
  const t = onceAt(at)
  if (!Number.isFinite(t)) return 'Pick a date.'
  if (t <= now) return 'That time has already passed.'
  return { ...base, when: { kind: 'once', at } }
}

/** "Today · 11:13 PM", "Tomorrow · 9:00 AM", "Sat · 2:00 PM", "Dec 12 · 2:00 PM", or "Tue, Thu · 9:00 AM". */
function whenText(
  ev: GameEvent,
  start: number | null,
  now: number,
  hourCycle: ClockFormat['hourCycle']
): string {
  if (ev.when.kind === 'weekly') {
    const [h, m] = ev.when.time.split(':').map(Number)
    return `${daysLabel(ev.when.days)} · ${timeOfDay(new Date(2000, 0, 1, h, m), hourCycle)}`
  }
  const d = new Date(start ?? onceAt(ev.when.at))
  const days = Math.round(
    (new Date(d).setHours(12, 0, 0, 0) - new Date(now).setHours(12, 0, 0, 0)) / 86_400_000
  )
  const day =
    days === 0
      ? 'Today'
      : days === 1
        ? 'Tomorrow'
        : days > 1 && days < 7
          ? d.toLocaleDateString([], { weekday: 'short' })
          : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
  return `${day} · ${timeOfDay(d, hourCycle)}`
}

interface Props {
  events: GameEvent[]
  /** Work Mode: only reminders and timers stay (game events step aside, like the games). */
  work?: boolean
  /** Pinned game tiles (every profile): the picker, the covers, and Play. */
  games: LaunchItem[]
  onSave: (event: GameEvent) => void
  onRemove: (event: GameEvent) => void
  onPlay: (item: LaunchItem) => void
  /** Rows before "Show all": S 2, M 5, L 10 (2.6). */
  size?: WidgetSize
}

export function EventsWidget({
  events: allEvents,
  work = false,
  games,
  onSave,
  onRemove,
  onPlay,
  size = 'm'
}: Props): React.JSX.Element | null {
  const events = useMemo(() => (work ? allEvents.filter((e) => e.reminder) : allEvents), [allEvents, work])
  const now = useNow()
  const { hourCycle } = useClock()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [menu, setMenu] = useState<{ ev: GameEvent; x: number; y: number } | null>(null)
  const [all, setAll] = useState(false)

  const rows = useMemo(
    () =>
      events
        .map((ev) => ({ ev, start: nextStart(ev, now) }))
        // Soonest first; finished one-time events (no next start) at the end until main removes them.
        .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity)),
    [events, now]
  )
  const gameById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games])
  const shown = all ? rows : rows.slice(0, SHOWN[size])

  const add = (
    <button
      className="icon-btn"
      aria-label="Add a game event"
      title="Add a game event"
      onClick={() => setDraft(newDraft(now))}
    >
      <Plus size={15} />
    </button>
  )

  // In Work Mode the widget only shows up for reminders.
  if (work && !events.length && !draft) return null

  return (
    <div id="widget-events">
      <Card title="Events & reminders" aside={add}>
        {rows.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-[12.5px] leading-relaxed text-ink-faint">
              Count down to a live event or a weekly reset. Nova sends a Windows notification when
              it starts, and a heads-up before if you like. Or type “remind me in 20 min to …” or
              “timer 5m” in search.
            </p>
            <button className="btn" onClick={() => setDraft(newDraft(now))}>
              <Plus size={14} /> Add event
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {shown.map(({ ev, start }) => {
              const game = ev.itemId ? gameById.get(ev.itemId) : undefined
              const left = start === null ? null : start - now
              const live = left !== null && left <= 0
              const soon = left !== null && left <= Math.max(ev.headsUp, 15) * MINUTE
              return (
                <div
                  key={ev.id}
                  role="button"
                  tabIndex={0}
                  className="event-row"
                  title={`Edit ${ev.name}`}
                  onClick={() => setDraft(draftOf(ev, now))}
                  onKeyDown={(e) => e.key === 'Enter' && setDraft(draftOf(ev, now))}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ ev, x: e.clientX, y: e.clientY })
                  }}
                >
                  {game ? (
                    <ItemIcon item={game} size={30} />
                  ) : (
                    <span className="event-glyph">
                      {ev.reminder === 'timer' ? (
                        <Timer size={15} />
                      ) : ev.reminder ? (
                        <AlarmClock size={15} />
                      ) : (
                        <CalendarClock size={15} />
                      )}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] text-ink">{ev.name}</div>
                    <div className="flex items-center gap-1 truncate text-[11.5px] text-ink-faint">
                      {ev.when.kind === 'weekly' && <Repeat size={11} className="shrink-0" />}
                      <span className="truncate">{whenText(ev, start, now, hourCycle)}</span>
                      {ev.headsUp > 0 && (
                        <span className="shrink-0" title={`Heads-up ${ev.headsUp} min before`}>
                          <BellRing size={10} aria-label={`Heads-up ${ev.headsUp} min before`} />
                        </span>
                      )}
                    </div>
                  </div>
                  {game && soon && (
                    <button
                      className="icon-btn shrink-0"
                      aria-label={`Play ${game.name}`}
                      title={`Play ${game.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onPlay(game)
                      }}
                    >
                      <Play size={14} />
                    </button>
                  )}
                  <span className={`event-count ${live ? 'live' : soon ? 'soon' : ''}`}>
                    {live && <span className="live-dot" />}
                    {left === null ? 'Ended' : countdownLabel(left)}
                  </span>
                </div>
              )
            })}
            {rows.length > SHOWN[size] && (
              <button
                className="mt-1 self-start text-[12px] text-ink-faint hover:text-ink-dim"
                onClick={() => setAll(!all)}
              >
                {all ? 'Show fewer' : `Show all ${rows.length}`}
              </button>
            )}
          </div>
        )}
      </Card>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={[
            { label: 'Edit…', icon: Pencil, onSelect: () => setDraft(draftOf(menu.ev, now)) },
            { label: 'Delete', icon: Trash2, danger: true, onSelect: () => onRemove(menu.ev) }
          ]}
        />
      )}

      <EventDialog
        draft={draft}
        games={games}
        now={now}
        onChange={(patch) => setDraft((cur) => (cur ? { ...cur, ...patch } : cur))}
        onSave={(ev) => {
          onSave(ev)
          setDraft(null)
        }}
        onDelete={(id) => {
          const ev = events.find((e) => e.id === id)
          if (ev) onRemove(ev)
          setDraft(null)
        }}
        onClose={() => setDraft(null)}
      />
    </div>
  )
}

function EventDialog({
  draft,
  games,
  now,
  onChange,
  onSave,
  onDelete,
  onClose
}: {
  draft: Draft | null
  games: LaunchItem[]
  now: number
  /** Merged into the latest draft (so quick changes never overwrite each other). */
  onChange: (patch: Partial<Draft>) => void
  onSave: (ev: GameEvent) => void
  onDelete: (id: string) => void
  onClose: () => void
}): React.JSX.Element {
  // Keep the last draft while the dialog fades out.
  const [last, setLast] = useState<Draft | null>(draft)
  if (draft && draft !== last) setLast(draft)
  const d = draft ?? last
  const result = d ? eventOf(d, now) : 'Give it a name.'
  const problem = typeof result === 'string' ? result : null
  const set = (patch: Partial<Draft>): void => {
    if (d) onChange(patch)
  }
  const sortedGames = useMemo(
    () => [...games].sort((a, b) => a.name.localeCompare(b.name)),
    [games]
  )

  return (
    <Modal
      open={!!draft}
      title={
        d?.isNew === false
          ? d.reminder === 'timer'
            ? 'Edit timer'
            : d.reminder
              ? 'Edit reminder'
              : 'Edit game event'
          : 'New game event'
      }
      onClose={onClose}
      width={460}
      footer={
        <>
          {d && !d.isNew && (
            <button className="btn btn-ghost-danger mr-auto" onClick={() => onDelete(d.id)}>
              <Trash2 size={14} /> Delete
            </button>
          )}
          {problem && d?.name.trim() && (
            <span className="mr-auto text-[12px] text-ink-faint">{problem}</span>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!!problem}
            onClick={() => typeof result !== 'string' && onSave(result)}
          >
            Save
          </button>
        </>
      }
    >
      {d && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (typeof result !== 'string') onSave(result)
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-dim">Name</span>
            <input
              className="input"
              autoFocus
              maxLength={60}
              placeholder="e.g. Season launch, Weekly reset"
              value={d.name}
              onChange={(e) => set({ name: e.target.value })}
            />
          </label>

          <div className="flex flex-col gap-2">
            <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[12.5px] self-start">
              {(['once', 'weekly'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => set({ kind: k })}
                  className={`rounded-md px-3 py-1.5 transition-colors ${d.kind === k ? 'bg-white/[0.13] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
                >
                  {k === 'once' ? 'One time' : 'Every week'}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {d.kind === 'once' ? (
                <input
                  type="date"
                  className="input h-8 w-[150px] py-0"
                  aria-label="Event date"
                  value={d.date}
                  onChange={(e) => e.target.value && set({ date: e.target.value })}
                />
              ) : (
                <DayChips days={d.days} onChange={(days) => set({ days })} />
              )}
              <span className="text-[12px] text-ink-faint">at</span>
              <input
                type="time"
                className="input h-8 w-[110px] py-0"
                aria-label="Event time"
                value={d.time}
                onChange={(e) => e.target.value && set({ time: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-dim">Heads-up before it starts</span>
            <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[12.5px] self-start">
              {EVENT_HEADS_UP.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => set({ headsUp: m })}
                  className={`rounded-md px-2.5 py-1.5 transition-colors ${d.headsUp === m ? 'bg-white/[0.13] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
                >
                  {m === 0 ? 'None' : m === 60 ? '1 h' : `${m} min`}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-dim">
              Game (optional: shows its cover and a Play button)
            </span>
            <select
              className="input h-9 py-0"
              value={d.itemId}
              onChange={(e) => set({ itemId: e.target.value })}
            >
              <option value="">No game</option>
              {sortedGames.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>

          <p className="text-[11.5px] leading-snug text-ink-faint">
            Nova sends a Windows notification when it starts{d.headsUp ? ' and before' : ''}, even
            while it’s in the tray. Windows may hold notifications while a game is full screen.
          </p>
          <button type="submit" hidden />
        </form>
      )}
    </Modal>
  )
}
