import { memo, useEffect, useId, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import {
  Bell,
  BellOff,
  Check,
  Cpu,
  HardDrive,
  MemoryStick,
  MonitorCog,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  X,
  Briefcase,
  type LucideIcon
} from 'lucide-react'
import type { NotesData, Settings, SystemStats, TimerState, WidgetSize } from '@shared/types'
import { appendedNote } from '@shared/notes'
import { TIMER_PRESETS, type FullSettings } from '@shared/settings'
import { newId } from '../state/useNova'

export function Card({
  title,
  aside,
  children
}: {
  title: string
  aside?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="glass spot rounded-2xl p-4">
      <div className="mb-3.5 flex items-center justify-between">
        <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-ink-dim">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

/* ---------------- System ---------------- */

const GB = 2 ** 30
const gb = (bytes: number): string => {
  const v = bytes / GB
  return v >= 100 ? String(Math.round(v)) : v.toFixed(1)
}
const pct = (part: number, whole: number): number => (whole > 0 ? (100 * part) / whole : 0)
const shortGpu = (name: string): string =>
  name.replace(/^(NVIDIA|AMD|Intel\(R\))\s+(GeForce\s+|Radeon\s+)?/i, '')

interface Row {
  key: string
  label: string
  Icon: LucideIcon
  value?: number
  detail: string
  title?: string
}

function rowsFor(s: SystemStats): Row[] {
  const rows: Row[] = [
    {
      key: 'cpu',
      label: 'CPU',
      Icon: Cpu,
      value: s.cpu.load,
      detail: `${s.cpu.ghz.toFixed(1)} GHz`,
      title: `${s.cpu.model} · ${s.cpu.threads} threads`
    },
    {
      key: 'mem',
      label: 'Memory',
      Icon: MemoryStick,
      value: pct(s.memory.used, s.memory.total),
      detail: `${gb(s.memory.used)} / ${gb(s.memory.total)} GB`
    }
  ]
  if (s.gpu) {
    const vram =
      s.gpu.memUsed !== undefined && s.gpu.memTotal
        ? ` · VRAM ${gb(s.gpu.memUsed)} / ${gb(s.gpu.memTotal)} GB`
        : ''
    rows.push({
      key: 'gpu',
      label: 'GPU',
      Icon: MonitorCog,
      value: s.gpu.load,
      detail: s.gpu.temp !== undefined ? `${s.gpu.temp}°C` : shortGpu(s.gpu.name),
      title: `${s.gpu.name}${vram}${s.gpu.load === undefined ? ' · live load is only available for NVIDIA cards' : ''}`
    })
  }
  for (const d of s.disks) {
    rows.push({
      key: `disk-${d.mount}`,
      label: `Disk ${d.mount}`,
      Icon: HardDrive,
      value: pct(d.used, d.total),
      detail: `${gb(d.total - d.used)} GB free`,
      title: `${gb(d.used)} of ${gb(d.total)} GB used`
    })
  }
  return rows
}

/** The last minute of a value (one sample every 2 s), as a thin line over a soft fill (System at size L). */
const HISTORY = 30

function Sparkline({ values, label }: { values: number[]; label: string }): React.JSX.Element | null {
  const gradient = useId()
  if (values.length < 2) return <div className="spark" aria-hidden />
  const pts = values.map((v, i) => [
    (i / (HISTORY - 1)) * 100,
    24 - (Math.min(100, Math.max(0, v)) / 100) * 22 - 1
  ])
  const offset = 100 - pts[pts.length - 1][0]
  const line = pts.map(([x, y]) => `${(x + offset).toFixed(2)},${y.toFixed(2)}`).join(' ')
  const low = Math.round(Math.min(...values))
  const high = Math.round(Math.max(...values))
  return (
    <svg className="spark" viewBox="0 0 100 24" preserveAspectRatio="none" role="img">
      <title>{`${label}, last minute: ${low}% to ${high}%`}</title>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon
        points={`${(pts[0][0] + offset).toFixed(2)},24 ${line} 100,24`}
        fill={`url(#${gradient})`}
      />
      <polyline
        points={line}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function StatsWidgetView({ size = 'm' }: { size?: WidgetSize }): React.JSX.Element {
  const [stats, setStats] = useState<SystemStats | null>(null)
  // 2.6: the last minute of CPU and GPU load, for the charts at size L.
  const [history, setHistory] = useState<{ cpu: number[]; gpu: number[] }>({ cpu: [], gpu: [] })

  useEffect(() => {
    const off = window.api.onStats((s) => {
      setStats(s)
      setHistory((h) => ({
        cpu: [...h.cpu, s.cpu.load].slice(-HISTORY),
        gpu: s.gpu?.load !== undefined ? [...h.gpu, s.gpu.load].slice(-HISTORY) : h.gpu
      }))
    })
    // Stop sampling while the window is minimized or fully covered.
    const onVisibility = (): void =>
      window.api.setStatsActive(document.visibilityState === 'visible')
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // S keeps CPU and memory only.
  const rows = stats
    ? rowsFor(stats).filter((r) => size !== 's' || r.key === 'cpu' || r.key === 'mem')
    : null

  return (
    <Card
      title="System"
      aside={
        <span className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-ink-faint">
          <span className={`live-dot ${stats ? '' : 'opacity-40'}`} /> {stats ? 'Live' : 'Starting'}
        </span>
      }
    >
      <div className={`flex flex-col ${size === 's' ? 'gap-2.5' : 'gap-3.5'}`}>
        {rows
          ? rows.map(({ key, label, Icon, value, detail, title }) => (
              <div key={key} title={title}>
                <div className="mb-1.5 flex items-center gap-2 text-[12.5px]">
                  <Icon size={14} strokeWidth={1.8} className="shrink-0 text-ink-faint" />
                  <span className="shrink-0 text-ink-dim">{label}</span>
                  <span className="ml-auto truncate text-ink-faint">{detail}</span>
                  <span className="w-10 shrink-0 text-right font-semibold tabular-nums">
                    {value === undefined ? '—' : `${Math.round(value)}%`}
                  </span>
                </div>
                <div className="meter">
                  <motion.span
                    className={value !== undefined && value >= 85 ? 'hot' : ''}
                    initial={false}
                    animate={{ width: `${value ?? 0}%` }}
                    transition={{ duration: 0.7, ease: 'easeOut' }}
                  />
                </div>
                {size === 'l' && (key === 'cpu' || key === 'gpu') && (
                  <Sparkline values={key === 'cpu' ? history.cpu : history.gpu} label={label} />
                )}
              </div>
            ))
          : [0, 1, 2, 3].map((i) => (
              <div key={i}>
                <div className="mb-1.5 h-[17px] w-1/2 rounded bg-white/[0.05]" />
                <div className="meter" />
              </div>
            ))}
      </div>
    </Card>
  )
}

/* ---------------- To-do + notes (saved to notes.json) ---------------- */

const NOTES_HEIGHT: Record<WidgetSize, number> = { s: 160, m: 300, l: 520 }

function NotesWidgetView({ size = 'm' }: { size?: WidgetSize }): React.JSX.Element {
  const [data, setData] = useState<NotesData | null>(null)
  const [draft, setDraft] = useState('')
  const [savedAt, setSavedAt] = useState(0)
  // Latest data + pending save, touched only from event handlers and effects (never during render).
  const latest = useRef<NotesData | null>(null)
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    window.api
      .getNotes()
      .then((d) => {
        latest.current = d
        setData(d)
      })
      .catch(() => {
        const empty: NotesData = { todos: [], notes: '', tab: 'todo' }
        latest.current = empty
        setData(empty)
      })

    // If the window closes mid-debounce, write synchronously so nothing typed is lost.
    const flush = (): void => {
      if (pending.current && latest.current) {
        clearTimeout(pending.current)
        pending.current = undefined
        window.api.saveNotesSync(latest.current)
      }
    }
    window.addEventListener('beforeunload', flush)
    // Smart search added a to-do or a note line: apply it on top of what's here (keeps unsaved typing) and save.
    const off = window.api.onNotesChanged((change) => {
      const prev = latest.current
      if (!prev) return
      const next: NotesData = {
        ...prev,
        todos:
          change.todo && !prev.todos.some((t) => t.id === change.todo!.id)
            ? [...prev.todos, change.todo]
            : prev.todos,
        notes: change.note ? appendedNote(prev.notes, change.note) : prev.notes,
        tab: change.todo ? 'todo' : change.note ? 'notes' : prev.tab
      }
      latest.current = next
      setData(next)
      clearTimeout(pending.current)
      pending.current = undefined
      window.api.saveNotes(next).catch(() => {})
    })
    return () => {
      window.removeEventListener('beforeunload', flush)
      off()
    }
  }, [])

  /** Apply a change now; save to disk after `delay` ms (typing is debounced, clicks save right away). */
  const update = (fn: (d: NotesData) => NotesData, delay = 0): void => {
    const prev = latest.current
    if (!prev) return
    const next = fn(prev)
    latest.current = next
    setData(next)
    clearTimeout(pending.current)
    pending.current = setTimeout(() => {
      pending.current = undefined
      window.api
        .saveNotes(next)
        .then(() => setSavedAt(Date.now()))
        .catch(() => {})
    }, delay)
  }

  const add = (): void => {
    const text = draft.trim()
    if (!text) return
    update((d) => ({ ...d, todos: [...d.todos, { id: newId(), text, done: false }] }))
    setDraft('')
  }

  const tab = data?.tab ?? 'todo'
  const open = data?.todos.filter((t) => !t.done) ?? []
  const done = data?.todos.filter((t) => t.done) ?? []

  const tabs = (
    <div className="flex items-center gap-2">
      {savedAt > 0 && (
        <span key={savedAt} className="saved-flash text-[10.5px] text-ink-faint">
          Saved
        </span>
      )}
      <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[11.5px]">
        {(['todo', 'notes'] as const).map((t) => (
          <button
            key={t}
            onClick={() => update((d) => ({ ...d, tab: t }))}
            className={`rounded-md px-2.5 py-1 transition-colors ${tab === t ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
          >
            {t === 'todo' ? `To-do${open.length ? ` ${open.length}` : ''}` : 'Notes'}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <Card title={tab === 'todo' ? 'To-do' : 'Notes'} aside={tabs}>
      {!data ? (
        <div className="h-24" />
      ) : tab === 'todo' ? (
        <div className="flex flex-col">
          {data.todos.length === 0 && (
            <p className="px-1.5 pb-2 text-[12.5px] text-ink-faint">All clear. Add a task below.</p>
          )}
          <ul
            className="scroll-area -mr-2 flex flex-col gap-0.5 pr-1"
            style={{ maxHeight: NOTES_HEIGHT[size] }}
          >
            <AnimatePresence initial={false}>
              {[...open, ...done].map((t) => (
                <motion.li
                  key={t.id}
                  layout
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-white/[0.04]"
                >
                  <button
                    onClick={() =>
                      update((d) => ({
                        ...d,
                        todos: d.todos.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x))
                      }))
                    }
                    className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border transition-colors ${
                      t.done
                        ? 'border-transparent bg-accent text-[#0b0d16]'
                        : 'border-white/25 hover:border-accent'
                    }`}
                    aria-label={t.done ? 'Mark not done' : 'Mark done'}
                  >
                    {t.done && <Check size={12} strokeWidth={3} />}
                  </button>
                  <span
                    className={`min-w-0 flex-1 break-words text-[13px] ${t.done ? 'text-ink-faint line-through' : 'text-ink'}`}
                  >
                    {t.text}
                  </span>
                  <button
                    onClick={() =>
                      update((d) => ({ ...d, todos: d.todos.filter((x) => x.id !== t.id) }))
                    }
                    className="shrink-0 text-ink-faint opacity-0 transition-opacity hover:text-ink group-hover:opacity-100"
                    aria-label="Delete task"
                  >
                    <X size={14} />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/[0.07] px-2.5 py-1.5 focus-within:border-accent/50">
            <Plus size={14} className="text-ink-faint" />
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="Add a task…"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-ink-faint"
            />
          </div>
          {done.length > 0 && (
            <button
              className="mt-2 self-end text-[11.5px] text-ink-faint hover:text-ink"
              onClick={() => update((d) => ({ ...d, todos: d.todos.filter((x) => !x.done) }))}
            >
              Clear {done.length} done
            </button>
          )}
        </div>
      ) : (
        <textarea
          value={data.notes}
          onChange={(e) => {
            const notes = e.target.value
            update((d) => ({ ...d, notes }), 500)
          }}
          placeholder="Jot something down… it saves automatically."
          spellCheck
          style={{ height: NOTES_HEIGHT[size] - 76 }}
          className="w-full resize-none bg-transparent text-[13px] leading-relaxed outline-none placeholder:text-ink-faint"
        />
      )}
    </Card>
  )
}

/* ---------------- Focus timer (runs in the main process; this is its face) ---------------- */

let audio: AudioContext | null = null

/** A soft synthesized chime (no sound files): rising for "focus done", falling for "break over". */
function chime(kind: 'focus' | 'break'): void {
  try {
    audio ??= new AudioContext()
    const ctx = audio
    const notes = kind === 'focus' ? [659.25, 880, 1318.5] : [1046.5, 783.99]
    const t0 = ctx.currentTime + 0.03
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const t = t0 + i * 0.17
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.4)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 1.45)
    })
  } catch {
    // No audio device: the Windows notification still says it.
  }
}

const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const PHASE_LABEL: Record<TimerState['phase'], string> = {
  idle: 'Ready to focus',
  focus: 'Focus',
  break: 'Short break',
  long: 'Long break'
}

const RING = 50 // radius; the ring is 116px across

/**
 * The ring and the time left. It ticks by itself (4x a second while running), so the rest of the widget, with its
 * buttons, only re-renders when the timer really changes: React re-assigns a click trap on every re-render of an
 * element with onClick, and re-rendering the whole widget 4x a second left piles of throw-away listener objects
 * (2.3 soak test).
 */
const FocusFace = memo(function FocusFace({
  state,
  preset
}: {
  state: TimerState | null
  preset: FullSettings['timerPreset']
}): React.JSX.Element {
  const [now, setNow] = useState(0)
  const gradient = useId()
  // The countdown runs here (from endsAt); main only sends real changes (start, pause, a new phase).
  const running = !!state?.running
  useEffect(() => {
    if (!running) return
    const tick = (): void => setNow(Date.now())
    tick()
    const id = setInterval(tick, 250)
    // A hidden page's timers are throttled (down to once a minute); catch up the moment Nova is seen again.
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [running])

  const left = state
    ? state.running && state.endsAt
      ? Math.max(0, state.endsAt - now)
      : state.remainingMs
    : 0
  const progress = state && state.durationMs > 0 ? left / state.durationMs : 1
  const phase = state?.phase ?? 'idle'
  const onBreak = phase === 'break' || phase === 'long'
  const started = !!state && state.remainingMs < state.durationMs
  const circumference = 2 * Math.PI * RING
  return (
    <div
      className={`focus-ring relative grid h-[116px] w-[116px] shrink-0 place-items-center ${running ? 'is-running' : ''}`}
    >
      <svg viewBox="0 0 116 116" className="absolute inset-0 -rotate-90" aria-hidden>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={onBreak ? 'var(--accent-2)' : 'var(--accent)'} />
            <stop
              offset="100%"
              stopColor={
                onBreak ? 'color-mix(in srgb, var(--accent-2) 60%, white)' : 'var(--accent-2)'
              }
            />
          </linearGradient>
        </defs>
        <circle
          cx="58"
          cy="58"
          r={RING}
          fill="none"
          stroke="rgb(255 255 255 / 0.07)"
          strokeWidth="7"
        />
        <circle
          cx="58"
          cy="58"
          r={RING}
          fill="none"
          stroke={`url(#${gradient})`}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - Math.min(1, Math.max(0, progress)))}
          style={{
            transition: running ? 'stroke-dashoffset 260ms linear' : 'stroke-dashoffset 400ms ease'
          }}
        />
      </svg>
      <div className="relative text-center">
        <div className="font-display text-[26px] font-semibold leading-none tabular-nums">
          {clock(left)}
        </div>
        <div className="mt-1.5 text-[10.5px] uppercase tracking-wider text-ink-faint">
          {phase === 'idle'
            ? `${TIMER_PRESETS[preset].focus} min`
            : running
              ? onBreak
                ? 'Break'
                : 'Focus'
              : started
                ? 'Paused'
                : 'Ready'}
        </div>
      </div>
    </div>
  )
})

/** Size S: the time left and a thin progress line, no ring (its own small component: it ticks 4×/s). */
const FocusLine = memo(function FocusLine({ state }: { state: TimerState | null }): React.JSX.Element {
  const [now, setNow] = useState(0)
  const running = !!state?.running
  useEffect(() => {
    if (!running) return
    const tick = (): void => setNow(Date.now())
    tick()
    const id = setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [running])
  const left = state
    ? state.running && state.endsAt
      ? Math.max(0, state.endsAt - now)
      : state.remainingMs
    : 0
  const progress = state && state.durationMs > 0 ? 1 - left / state.durationMs : 0
  const onBreak = state?.phase === 'break' || state?.phase === 'long'
  return (
    <div className="min-w-0 flex-1">
      <div className="font-display text-[22px] font-semibold leading-none tabular-nums">{clock(left)}</div>
      <div className="meter mt-2 h-1">
        <span
          className={onBreak ? 'st-game' : ''}
          style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%`, transition: 'width 260ms linear' }}
        />
      </div>
    </div>
  )
})

/** Size L: today's finished focus rounds (from main's activity file). */
function FocusToday({ finishedAt }: { finishedAt: number }): React.JSX.Element {
  const [today, setToday] = useState<{ rounds: number; minutes: number } | null>(null)
  useEffect(() => {
    let alive = true
    window.api
      .getActivity()
      .then((a) => alive && setToday(a.today.focus ?? { rounds: 0, minutes: 0 }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [finishedAt])
  if (!today) return <div className="mt-3 h-4" />
  return (
    <div className="mt-3 flex items-center gap-2 border-t border-white/[0.06] pt-3 text-[12px] text-ink-dim">
      <span className="text-ink-faint">Today</span>
      <span className="ml-auto tabular-nums">
        {today.rounds} {today.rounds === 1 ? 'round' : 'rounds'} · {today.minutes} min focus
      </span>
    </div>
  )
}

export function FocusWidget({
  preset,
  sound,
  workDuringFocus,
  onSettings,
  size = 'm'
}: {
  preset: FullSettings['timerPreset']
  sound: boolean
  size?: WidgetSize
  /** Focus rounds turn Work Mode on (shown as a small label during the round). */
  workDuringFocus: boolean
  onSettings: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const [state, setState] = useState<TimerState | null>(null)
  // When a focus round last finished (refreshes "Today" at size L).
  const [finishedAt, setFinishedAt] = useState(0)
  const soundOn = useRef(sound)

  useEffect(() => {
    soundOn.current = sound
  }, [sound])

  useEffect(() => {
    const take = (s: TimerState): void => {
      setState(s)
      if (s.finished === 'focus') setFinishedAt((n) => n + 1)
      if (s.finished && soundOn.current) chime(s.finished)
    }
    window.api
      .getTimer()
      .then((s) => s && take({ ...s, finished: undefined }))
      .catch(() => {})
    return window.api.onTimer(take)
  }, [])

  const running = !!state?.running
  const phase = state?.phase ?? 'idle'
  const onBreak = phase === 'break' || phase === 'long'
  const started = !!state && state.remainingMs < state.durationMs

  const primary = running
    ? { label: 'Pause', Icon: Pause, cmd: 'pause' as const }
    : { label: phase !== 'idle' && started ? 'Resume' : 'Start', Icon: Play, cmd: 'start' as const }

  if (size === 's')
    return (
      <Card title="Focus">
        <div className="flex items-center gap-3">
          <FocusLine state={state} />
          <span className="shrink-0 text-[11.5px] text-ink-faint">{PHASE_LABEL[phase]}</span>
          <button
            className="btn btn-primary !h-8 !px-3"
            onClick={() => window.api.timerControl(primary.cmd)}
            title={primary.label}
          >
            <primary.Icon size={13} fill="currentColor" /> {primary.label}
          </button>
        </div>
      </Card>
    )

  return (
    <Card
      title="Focus"
      aside={
        <button
          className="icon-btn !h-7 !w-7"
          onClick={() => onSettings({ timerSound: !sound })}
          title={sound ? 'Chime on (click to mute)' : 'Chime off (click to turn on)'}
          aria-label={sound ? 'Mute the chime' : 'Turn the chime on'}
        >
          {sound ? <Bell size={14} /> : <BellOff size={14} />}
        </button>
      }
    >
      <div className="flex items-center gap-4">
        <FocusFace state={state} preset={preset} />

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            {PHASE_LABEL[phase]}
            {workDuringFocus && phase === 'focus' && (
              <span
                className="flex items-center gap-1 text-[10.5px] font-semibold text-accent-2"
                title="Games and distractions are hidden until your break (Settings → Widgets → Work Mode during focus rounds)"
              >
                <Briefcase size={11} /> Work Mode
              </span>
            )}
          </div>
          {phase === 'idle' ? (
            <div className="flex gap-1" role="radiogroup" aria-label="Focus / break minutes">
              {(Object.keys(TIMER_PRESETS) as FullSettings['timerPreset'][]).map((p) => (
                <button
                  key={p}
                  role="radio"
                  aria-checked={p === preset}
                  onClick={() => onSettings({ timerPreset: p })}
                  className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums transition-colors ${
                    p === preset ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'
                  }`}
                  title={`${TIMER_PRESETS[p].focus} min focus, ${TIMER_PRESETS[p].short} min breaks`}
                >
                  {p}
                </button>
              ))}
            </div>
          ) : (
            <div
              className="flex items-center gap-1.5"
              title={`Round ${state?.round ?? 1} of 4 (every 4th break is a long one)`}
            >
              {[1, 2, 3, 4].map((r) => (
                <span
                  key={r}
                  className={`h-1.5 w-1.5 rounded-full ${
                    r < (state?.round ?? 1) || (r === state?.round && onBreak)
                      ? 'bg-accent-2'
                      : r === state?.round
                        ? 'bg-accent'
                        : 'bg-white/15'
                  }`}
                />
              ))}
              <span className="ml-1 text-[11px] text-ink-faint">
                Round {state?.round ?? 1} of 4
              </span>
            </div>
          )}
          <p className="text-[11.5px] leading-snug text-ink-faint">
            {phase === 'idle'
              ? `${TIMER_PRESETS[preset].short} min breaks, a ${TIMER_PRESETS[preset].long} min one every 4th.`
              : onBreak
                ? 'Stretch, grab water. Focus waits for you.'
                : 'Nova pings you when it’s break time.'}
          </p>
        </div>
      </div>
      <div className="mt-3.5 flex items-center gap-1.5">
        <button
          className="btn btn-primary !h-8 flex-1"
          onClick={() => window.api.timerControl(primary.cmd)}
        >
          <primary.Icon size={13} fill="currentColor" /> {primary.label}
        </button>
        {phase !== 'idle' && (
          <>
            <button
              className="btn !h-8 !px-2.5"
              onClick={() => window.api.timerControl('skip')}
              title={onBreak ? 'Skip the break' : 'End focus and start the break'}
              aria-label="Skip"
            >
              <SkipForward size={14} />
            </button>
            <button
              className="btn !h-8 !px-2.5"
              onClick={() => window.api.timerControl('reset')}
              title="Reset"
              aria-label="Reset the timer"
            >
              <RotateCcw size={14} />
            </button>
          </>
        )}
      </div>
      {size === 'l' && <FocusToday finishedAt={finishedAt} />}
    </Card>
  )
}

/** Size-only widgets are memoized: the hub re-renders often and they keep their own data. */
export const StatsWidget = memo(StatsWidgetView)
export const NotesWidget = memo(NotesWidgetView)
