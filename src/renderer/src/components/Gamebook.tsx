// Game notebook + dailies (3.0). DailiesSection: things to do every day / week with check circles, the reset times
// (local or UTC) and a countdown. NotebookSection: plain text that saves itself 500 ms after typing stops. Both read
// the book from GamebookContext and send changes to main, which owns gamebook.json and tells every window.
// Used on the game page, in GamebookDialog (pinned programs that aren't library games) and later the in-game panel.
import { useEffect, useRef, useState } from 'react'
import { Check, Clock, Plus, X } from 'lucide-react'
import type { DailyItem, ResetRule } from '@shared/types'
import {
  DAILIES_MAX,
  DAILY_TEXT_MAX,
  DEFAULT_RULE,
  cleanDailyText,
  dailyStatus,
  isDone,
  nextReset
} from '@shared/dailies'
import { NOTES_MAX } from '@shared/gamebook'
import { countdownLabel } from '@shared/events'
import { useGamebook } from '../state/gamebook'
import { useClock } from '../state/clock'
import { timeOfDay } from '../lib/time'
import { Modal } from './Modal'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** Monday first, like the rest of Nova. */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]

function RuleEditor({
  rule,
  at,
  onChange
}: {
  rule: ResetRule
  at: number
  onChange: (rule: ResetRule) => void
}): React.JSX.Element {
  const clock = useClock()
  const here = (every: 'day' | 'week'): string => {
    const t = nextReset(rule, every, at)
    return Number.isFinite(t) ? timeOfDay(new Date(t), clock.hourCycle) : ''
  }
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg bg-white/[0.04] p-2.5 text-[12.5px]">
      <div className="flex items-center gap-2">
        <span className="w-[92px] text-ink-dim">Daily reset</span>
        <input
          type="time"
          className="input !h-8 w-[110px] py-0"
          aria-label="Daily reset time"
          value={rule.dayTime}
          onChange={(e) => e.target.value && onChange({ ...rule, dayTime: e.target.value })}
        />
        {rule.utc && <span className="text-ink-faint">{here('day')} your time</span>}
      </div>
      <div className="flex items-center gap-2">
        <span className="w-[92px] text-ink-dim">Weekly reset</span>
        <select
          className="input !h-8 w-[130px] py-0"
          aria-label="Weekly reset day"
          value={rule.weekDay}
          onChange={(e) => onChange({ ...rule, weekDay: Number(e.target.value) })}
        >
          {DAY_ORDER.map((d) => (
            <option key={d} value={d}>
              {DAYS[d]}
            </option>
          ))}
        </select>
        <input
          type="time"
          className="input !h-8 w-[110px] py-0"
          aria-label="Weekly reset time"
          value={rule.weekTime}
          onChange={(e) => e.target.value && onChange({ ...rule, weekTime: e.target.value })}
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="w-[92px] text-ink-dim">Times are in</span>
        <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[12px]" role="group" aria-label="Time zone">
          {([false, true] as const).map((utc) => (
            <button
              key={String(utc)}
              aria-pressed={rule.utc === utc}
              onClick={() => onChange({ ...rule, utc })}
              className={`rounded-md px-2.5 py-1 transition-colors ${rule.utc === utc ? 'bg-white/[0.13] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
            >
              {utc ? 'UTC (server time)' : 'My time'}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function DailiesSection({ bookKey }: { bookKey: string }): React.JSX.Element {
  const { book, at } = useGamebook()
  const dailies = book.games[bookKey]?.dailies
  // The reset times before the first item exists (main only keeps dailies that have items).
  const [ruleDraft, setRuleDraft] = useState<ResetRule>(DEFAULT_RULE)
  const [editRule, setEditRule] = useState(false)
  const [text, setText] = useState('')
  const [every, setEvery] = useState<DailyItem['every']>('day')
  const rule = dailies?.rule ?? ruleDraft
  const items = dailies?.items ?? []
  const status = dailyStatus(dailies, at)

  const save = (next: { rule: ResetRule; items: DailyItem[] }): void => {
    setRuleDraft(next.rule)
    void window.api.setDailies(bookKey, next.items.length ? next : null)
  }
  const add = (): void => {
    const t = cleanDailyText(text)
    if (!t || items.length >= DAILIES_MAX) return
    save({ rule, items: [...items, { id: crypto.randomUUID(), text: t, every }] })
    setText('')
  }

  const done = (i: DailyItem): boolean => isDone(i, rule, at)
  const sorted = [...items.filter((i) => !done(i)), ...items.filter(done)]
  const summary =
    status.total === 0
      ? 'Things to do every day or week, ticked off until the game resets'
      : `${status.left === 0 ? 'All done' : `${status.left} of ${status.total} left`}${
          Number.isFinite(status.next) && at ? ` · resets in ${countdownLabel(status.next - at)}` : ''
        }`

  return (
    <section className="mt-5" aria-label="Dailies">
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="gp-h">Dailies</h3>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-faint">{summary}</span>
        <button
          className={`flex items-center gap-1 text-[11.5px] hover:text-ink ${editRule ? 'text-ink' : 'text-ink-faint'}`}
          aria-expanded={editRule}
          onClick={() => setEditRule((v) => !v)}
        >
          <Clock size={12} /> Reset times
        </button>
      </div>
      {editRule && <RuleEditor rule={rule} at={at} onChange={(r) => save({ rule: r, items })} />}
      {sorted.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5">
          {sorted.map((i) => {
            const d = done(i)
            return (
              <li key={i.id} className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-white/[0.04]">
                <button
                  onClick={() => void window.api.tickDaily(bookKey, i.id, !d)}
                  className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border transition-colors ${
                    d ? 'border-transparent bg-accent text-[#0b0d16]' : 'border-white/25 hover:border-accent'
                  }`}
                  aria-label={d ? `Mark “${i.text}” not done` : `Mark “${i.text}” done`}
                  aria-pressed={d}
                >
                  {d && <Check size={12} strokeWidth={3} />}
                </button>
                <span className={`min-w-0 flex-1 truncate text-[13px] ${d ? 'text-ink-faint line-through' : 'text-ink'}`}>
                  {i.text}
                </span>
                {i.every === 'week' && <span className="daily-tag">weekly</span>}
                <button
                  onClick={() => save({ rule, items: items.filter((x) => x.id !== i.id) })}
                  className="shrink-0 text-ink-faint opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                  aria-label={`Delete “${i.text}”`}
                >
                  <X size={14} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {items.length < DAILIES_MAX && (
        <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-white/[0.07] px-2.5 py-1 focus-within:border-accent/50">
          <Plus size={14} className="text-ink-faint" />
          <input
            value={text}
            maxLength={DAILY_TEXT_MAX}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              }
            }}
            placeholder={every === 'day' ? 'Add a daily, e.g. claim the login reward' : 'Add a weekly, e.g. weekly boss'}
            aria-label="Add a daily"
            className="min-w-0 flex-1 bg-transparent py-1 text-[13px] outline-none placeholder:text-ink-faint"
          />
          <div className="flex rounded-md bg-white/[0.05] p-0.5 text-[11px]" role="group" aria-label="How often">
            {(['day', 'week'] as const).map((e) => (
              <button
                key={e}
                aria-pressed={every === e}
                onClick={() => setEvery(e)}
                className={`rounded px-2 py-0.5 transition-colors ${every === e ? 'bg-white/[0.13] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
              >
                {e === 'day' ? 'Daily' : 'Weekly'}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export function NotebookSection({ bookKey, rows = 7 }: { bookKey: string; rows?: number }): React.JSX.Element {
  const { book } = useGamebook()
  const saved = book.games[bookKey]?.notes ?? ''
  const [text, setText] = useState(saved)
  const [was, setWas] = useState(saved)
  const [dirty, setDirty] = useState(false)
  // Changed in another window (the in-game panel): follow it unless there's unsaved typing here.
  if (saved !== was) {
    setWas(saved)
    if (!dirty) setText(saved)
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pending = useRef<string | null>(null)

  const flush = (): void => {
    clearTimeout(timer.current)
    if (pending.current === null) return
    const t = pending.current
    pending.current = null
    // Still dirty if more was typed while this one was on its way.
    void window.api.setGameNotes(bookKey, t).finally(() => {
      if (pending.current === null) setDirty(false)
    })
  }
  // Leaving (the dialog closes, another game): save what's typed.
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (pending.current !== null) void window.api.setGameNotes(bookKey, pending.current)
    },
    [bookKey]
  )

  return (
    <section className="mt-5" aria-label="Notebook">
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="gp-h">Notebook</h3>
        <span className="text-[11.5px] text-ink-faint">
          {text.length > NOTES_MAX * 0.9 ? `${text.length.toLocaleString()} / ${NOTES_MAX.toLocaleString()}` : 'Saves as you type'}
        </span>
      </div>
      <textarea
        value={text}
        rows={rows}
        maxLength={NOTES_MAX}
        spellCheck
        aria-label="Notebook"
        placeholder="Builds, codes, routes, who to add back… anything you want to remember for this game."
        onChange={(e) => {
          const t = e.target.value
          setText(t)
          setDirty(true)
          pending.current = t
          clearTimeout(timer.current)
          timer.current = setTimeout(flush, 500)
        }}
        onBlur={flush}
        className="notebook-area w-full resize-y rounded-lg bg-white/[0.04] px-3 py-2.5 text-[13px] leading-relaxed outline-none placeholder:text-ink-faint focus:bg-white/[0.06]"
      />
    </section>
  )
}

/** Notebook + dailies for a pinned program that has no game page (not a library game). */
export function GamebookDialog({
  target,
  onClose
}: {
  target: { key: string; name: string } | null
  onClose: () => void
}): React.JSX.Element {
  // Keep showing the last one while the dialog fades out.
  const [last, setLast] = useState(target)
  if (target && target !== last) setLast(target)
  const shown = target ?? last
  return (
    <Modal open={!!target} title={shown?.name ?? ''} onClose={onClose} width={600}>
      {shown && (
        <div className="scroll-area -mr-3 -mt-5 max-h-[calc(100vh-170px)] pr-3">
          <DailiesSection bookKey={shown.key} />
          <NotebookSection bookKey={shown.key} rows={10} />
        </div>
      )}
    </Modal>
  )
}
