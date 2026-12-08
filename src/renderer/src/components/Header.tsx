import { useEffect, useState, type RefObject } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CornerDownLeft, Search } from 'lucide-react'
import { clockParts, greetingFor } from '../lib/time'
import { useClock } from '../state/clock'
import { NowPlaying, type NowPlayingPrefs } from './NowPlaying'

/** Text whose characters roll up into place when they change (used for the clock). */
function RollingText({ text }: { text: string }): React.JSX.Element {
  return (
    <span className="inline-flex" aria-label={text}>
      {text.split('').map((ch, i) => (
        <span key={i} className="relative inline-block overflow-hidden" aria-hidden>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={ch}
              className="inline-block"
              initial={{ y: '85%', opacity: 0, filter: 'blur(6px)' }}
              animate={{ y: '0%', opacity: 1, filter: 'blur(0px)' }}
              exit={{ y: '-85%', opacity: 0, filter: 'blur(6px)' }}
              transition={{ duration: 0.55, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {ch}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  )
}

/** The current time, updated right as each second (or, without seconds, each minute) turns over. */
function useNow(everySecond: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const step = everySecond ? 1000 : 60_000
    let timer: ReturnType<typeof setTimeout>
    const tick = (): void => {
      setNow(new Date())
      timer = setTimeout(tick, step - (Date.now() % step) + 15)
    }
    timer = setTimeout(tick, step - (Date.now() % step) + 15)
    return () => clearTimeout(timer)
  }, [everySecond])
  return now
}

export function Clock({
  name,
  onMenu
}: {
  name?: string
  onMenu?: (x: number, y: number) => void
}): React.JSX.Element {
  const format = useClock()
  const now = useNow(format.seconds)
  const { time, seconds, period } = clockParts(now, format)
  const date = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  }).format(now)
  const greeting = greetingFor(now.getHours())

  return (
    <div
      onContextMenu={(e) => {
        if (!onMenu) return
        e.preventDefault()
        onMenu(e.clientX, e.clientY)
      }}
    >
      <div className="flex items-baseline gap-2 font-display" title="Right-click for clock options">
        <span className="text-[68px] font-light leading-none tracking-tight tabular-nums">
          <RollingText text={time} />
        </span>
        {seconds && (
          <span className="-ml-1 text-[30px] font-light leading-none tabular-nums text-ink-dim">
            <RollingText text={`:${seconds}`} />
          </span>
        )}
        {period && <span className="text-xl font-normal text-ink-dim">{period}</span>}
      </div>
      <div className="mt-3 text-[15px] text-ink-dim">{date}</div>
      <div className="mt-1 text-[22px] font-display font-semibold">
        {greeting}
        {name ? `, ${name}` : ''}
        <span className="text-accent">.</span>
      </div>
    </div>
  )
}

interface SearchProps {
  query: string
  onQuery: (q: string) => void
  onSubmit: () => void
  /** Arrow keys move the highlighted result. */
  onMove: (delta: number) => void
  topMatch?: string
  inputRef: RefObject<HTMLInputElement | null>
}

function SearchBar({
  query,
  onQuery,
  onSubmit,
  onMove,
  topMatch,
  inputRef
}: SearchProps): React.JSX.Element {
  return (
    <label className="glass spot group flex h-12 w-[440px] max-w-full items-center gap-3 rounded-2xl px-4 transition-colors focus-within:border-accent/60">
      <Search
        size={18}
        strokeWidth={1.8}
        className="shrink-0 text-ink-faint group-focus-within:text-accent"
      />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit()
          if (
            e.key === 'ArrowDown' ||
            e.key === 'ArrowRight' ||
            e.key === 'ArrowUp' ||
            e.key === 'ArrowLeft'
          ) {
            if (!query) {
              // An empty box: ↓ goes down into the board (App moves focus to the first tile).
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                onMove(1)
              }
              return
            }
            // Left/right only step through results when the caret is at the end of the text.
            if (
              (e.key === 'ArrowRight' || e.key === 'ArrowLeft') &&
              e.currentTarget.selectionStart !== query.length
            )
              return
            e.preventDefault()
            onMove(e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1)
          }
          if (e.key === 'Escape') {
            onQuery('')
            e.currentTarget.blur()
          }
        }}
        placeholder="Search Nova, your PC, or the web…"
        spellCheck={false}
        className="min-w-0 flex-1 bg-transparent text-[14.5px] text-ink outline-none placeholder:text-ink-faint"
      />
      {query && topMatch ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-ink-dim">
          <CornerDownLeft size={13} /> {topMatch}
        </span>
      ) : (
        <span className="kbd shrink-0">Ctrl K</span>
      )}
    </label>
  )
}

interface HeaderProps extends SearchProps {
  name?: string
  /** Right-click on the clock (seconds, 12/24-hour). */
  onClockMenu?: (x: number, y: number) => void
  /** The now-playing card above the search box. */
  media: NowPlayingPrefs
}

export function Header({ name, media, onClockMenu, ...search }: HeaderProps): React.JSX.Element {
  return (
    <header className="flex shrink-0 items-end justify-between gap-8 px-10 pb-7 pt-3">
      <Clock name={name} onMenu={onClockMenu} />
      <div className="flex w-[440px] max-w-full flex-col items-end gap-3">
        <NowPlaying prefs={media} />
        <SearchBar {...search} />
      </div>
    </header>
  )
}
