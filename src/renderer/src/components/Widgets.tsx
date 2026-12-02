import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { Check, Cpu, HardDrive, MemoryStick, MonitorCog, Plus, X, type LucideIcon } from 'lucide-react'
import type { NotesData, SystemStats } from '@shared/types'
import { newId } from '../state/useNova'

function Card({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="glass spot rounded-2xl p-4">
      <div className="mb-3.5 flex items-center justify-between">
        <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-ink-dim">{title}</h3>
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
const shortGpu = (name: string): string => name.replace(/^(NVIDIA|AMD|Intel\(R\))\s+(GeForce\s+|Radeon\s+)?/i, '')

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
    const vram = s.gpu.memUsed !== undefined && s.gpu.memTotal ? ` · VRAM ${gb(s.gpu.memUsed)} / ${gb(s.gpu.memTotal)} GB` : ''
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

export function StatsWidget(): React.JSX.Element {
  const [stats, setStats] = useState<SystemStats | null>(null)

  useEffect(() => {
    const off = window.api.onStats(setStats)
    // Stop sampling while the window is minimized or fully covered.
    const onVisibility = (): void => window.api.setStatsActive(document.visibilityState === 'visible')
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const rows = stats ? rowsFor(stats) : null

  return (
    <Card
      title="System"
      aside={
        <span className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-ink-faint">
          <span className={`live-dot ${stats ? '' : 'opacity-40'}`} /> {stats ? 'Live' : 'Starting'}
        </span>
      }
    >
      <div className="flex flex-col gap-3.5">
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

export function NotesWidget(): React.JSX.Element {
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
    return () => window.removeEventListener('beforeunload', flush)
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
          {data.todos.length === 0 && <p className="px-1.5 pb-2 text-[12.5px] text-ink-faint">All clear. Add a task below.</p>}
          <ul className="scroll-area -mr-2 flex max-h-[300px] flex-col gap-0.5 pr-1">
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
                    onClick={() => update((d) => ({ ...d, todos: d.todos.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)) }))}
                    className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border transition-colors ${
                      t.done ? 'border-transparent bg-accent text-[#0b0d16]' : 'border-white/25 hover:border-accent'
                    }`}
                    aria-label={t.done ? 'Mark not done' : 'Mark done'}
                  >
                    {t.done && <Check size={12} strokeWidth={3} />}
                  </button>
                  <span className={`min-w-0 flex-1 break-words text-[13px] ${t.done ? 'text-ink-faint line-through' : 'text-ink'}`}>
                    {t.text}
                  </span>
                  <button
                    onClick={() => update((d) => ({ ...d, todos: d.todos.filter((x) => x.id !== t.id) }))}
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
          className="h-56 w-full resize-none bg-transparent text-[13px] leading-relaxed outline-none placeholder:text-ink-faint"
        />
      )}
    </Card>
  )
}
