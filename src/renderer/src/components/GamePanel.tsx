// The in-game panel's page (?view=panel, 3.0): a tall card on the right edge of the screen, over the game. The window
// lives in src/main/panel.ts; main tells this page which game is being played ('panel:state') each time it opens
// and whenever that changes. Everything here writes through main (where you left off, notebook, dailies, to-dos), so
// the hub and the game page show the same thing.
//
// With a game: where you left off, dailies, notebook, the next events, focus timer, now playing, its newest
// screenshot and achievements. Without one: the timer, music, to-dos and events.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Copy,
  FolderOpen,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Timer,
  Trophy,
  X
} from 'lucide-react'
import type {
  CaptureItem,
  GameDetail,
  GameEvent,
  NovaConfig,
  PanelState,
  TimerState,
  Todo
} from '@shared/types'
import { withDefaults } from '@shared/settings'
import { allItems } from '@shared/profiles'
import { gameKey } from '@shared/games'
import { lookOf } from '@shared/theme'
import { countdownLabel, nextStart } from '@shared/events'
import { clockFormat, todayKey, whenShort } from '../lib/time'
import { iconUrl } from '../lib/visuals'
import { ClockContext } from '../state/clock'
import { GamebookContext, useGamebookState } from '../state/gamebook'
import { useTimerState } from '../state/timer'
import { useMedia, useNow } from '../state/media'
import { DailiesSection, NotebookSection } from './Gamebook'
import { LeftOffField } from './LeftOffField'
import { NovaLogo } from './TitleBar'

const hide = (): void => window.api.panelHide()

/** "42 min", "1 h 05 min". */
function duration(sec: number): string {
  const m = Math.max(0, Math.floor(sec / 60))
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}

const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** "Playing for 42 min · 2 h 10 min today": ticks on its own so nothing else re-renders. */
function PlayLine({
  since,
  todaySec,
  at
}: {
  since?: number
  todaySec?: number
  at: number
}): React.JSX.Element {
  const now = useNow(!!since)
  const t = now || at
  const parts = [
    since ? `Playing for ${duration((t - since) / 1000)}` : 'Playing now',
    todaySec ? `${duration(todaySec + (since ? Math.max(0, t - at) / 1000 : 0))} today` : null
  ].filter(Boolean)
  return <span className="truncate text-[12px] text-ink-dim">{parts.join(' · ')}</span>
}

function Header({ state }: { state: PanelState | null }): React.JSX.Element {
  const g = state?.game
  const art = g?.cover ?? g?.icon
  return (
    <header className="panel-head">
      {g ? (
        art ? (
          <img
            src={iconUrl(art)}
            alt=""
            className={g.cover ? 'panel-cover' : 'panel-icon'}
            draggable={false}
          />
        ) : (
          <span className="panel-icon grid place-items-center">
            <NovaLogo size={22} />
          </span>
        )
      ) : (
        <span className="panel-icon grid place-items-center">
          <NovaLogo size={24} glow />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15.5px] font-semibold text-ink">
          {g ? g.name : 'No game running'}
        </span>
        {g ? (
          <PlayLine since={g.since} todaySec={g.todaySec} at={state.at} />
        ) : (
          <span className="truncate text-[12px] text-ink-dim">Timer, music, to-dos and events</span>
        )}
      </div>
      <button
        className="icon-btn shrink-0"
        title="Close (Esc)"
        aria-label="Close the panel"
        onClick={hide}
      >
        <X size={16} />
      </button>
    </header>
  )
}

const timerStart = (): void => window.api.timerControl('start')
const timerPause = (): void => window.api.timerControl('pause')
const timerSkip = (): void => window.api.timerControl('skip')

const PanelTimer = memo(function PanelTimer({ timer }: { timer: TimerState }): React.JSX.Element {
  const now = useNow(timer.running)
  const left = timer.running && timer.endsAt && now ? timer.endsAt - now : timer.remainingMs
  const frac = timer.durationMs ? Math.min(1, Math.max(0, 1 - left / timer.durationMs)) : 0
  const label = timer.phase === 'idle' ? 'Focus' : timer.phase === 'focus' ? 'Focus' : 'Break'
  const r = 15
  const c = 2 * Math.PI * r
  return (
    <div className="panel-row">
      <svg width="38" height="38" viewBox="0 0 38 38" className="shrink-0 -rotate-90">
        <circle cx="19" cy="19" r={r} className="dock-ring-track" />
        <circle
          cx="19"
          cy="19"
          r={r}
          className={`dock-ring ${timer.phase === 'focus' || timer.phase === 'idle' ? '' : 'break'}`}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
        />
      </svg>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-[17px] font-semibold tabular-nums text-ink">{clock(left)}</span>
        <span className="text-[11.5px] text-ink-faint">
          {label}
          {timer.phase !== 'idle' && !timer.running ? ' · paused' : ''}
        </span>
      </div>
      <button
        className="panel-btn"
        title={timer.running ? 'Pause' : timer.phase === 'idle' ? 'Start a focus round' : 'Resume'}
        aria-label={timer.running ? 'Pause the timer' : 'Start the timer'}
        onClick={timer.running ? timerPause : timerStart}
      >
        {timer.running ? (
          <Pause size={15} fill="currentColor" />
        ) : (
          <Play size={15} fill="currentColor" />
        )}
      </button>
      {timer.phase !== 'idle' && (
        <button
          className="panel-btn"
          title="Skip to the next round"
          aria-label="Skip"
          onClick={timerSkip}
        >
          <SkipForward size={15} />
        </button>
      )}
    </div>
  )
})

const mediaPrev = (): void => window.api.mediaControl('prev')
const mediaToggle = (): void => window.api.mediaControl('toggle')
const mediaNext = (): void => window.api.mediaControl('next')

const PanelMedia = memo(function PanelMedia({
  enabled
}: {
  enabled: boolean
}): React.JSX.Element | null {
  const media = useMedia(enabled)
  if (!media) return null
  return (
    <div
      className="panel-row"
      title={`${media.title}${media.artist ? ` · ${media.artist}` : ''} (${media.app})`}
    >
      {media.art ? (
        <img src={media.art} alt="" className="panel-art" draggable={false} />
      ) : (
        <span className="panel-art dock-art-empty" />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] text-ink">{media.title || media.app}</span>
        <span className="truncate text-[11.5px] text-ink-faint">{media.artist || media.app}</span>
      </div>
      {media.canPrev && (
        <button className="panel-btn" title="Previous" aria-label="Previous" onClick={mediaPrev}>
          <SkipBack size={14} fill="currentColor" />
        </button>
      )}
      {media.canToggle && (
        <button
          className="panel-btn"
          title={media.playing ? 'Pause' : 'Play'}
          aria-label={media.playing ? 'Pause' : 'Play'}
          onClick={mediaToggle}
        >
          {media.playing ? (
            <Pause size={14} fill="currentColor" />
          ) : (
            <Play size={14} fill="currentColor" />
          )}
        </button>
      )}
      {media.canNext && (
        <button className="panel-btn" title="Next" aria-label="Next" onClick={mediaNext}>
          <SkipForward size={14} fill="currentColor" />
        </button>
      )}
    </div>
  )
})

/** The next two events (the one for this game first when it has one coming). */
function EventsPart({
  events,
  at,
  gameTiles,
  hourCycle
}: {
  events: GameEvent[]
  at: number
  gameTiles: Set<string>
  hourCycle?: 'h12' | 'h23'
}): React.JSX.Element | null {
  const now = useNow(events.length > 0)
  const t = now || at
  const next = events
    .map((ev) => ({ ev, start: nextStart(ev, t) }))
    .filter((x): x is { ev: GameEvent; start: number } => x.start !== null)
    .sort(
      (a, b) =>
        Number(gameTiles.has(b.ev.itemId ?? '')) - Number(gameTiles.has(a.ev.itemId ?? '')) ||
        a.start - b.start
    )
    .slice(0, 2)
  if (!next.length) return null
  return (
    <section className="panel-part" aria-label="Coming up">
      <h3 className="gp-h mb-1.5">Coming up</h3>
      {next.map(({ ev, start }) => (
        <div key={ev.id} className="flex items-center gap-2.5 py-1">
          <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{ev.name}</span>
          <span className="shrink-0 text-[11.5px] text-ink-faint">
            {whenShort(start, todayKey(new Date(t)), hourCycle)}
          </span>
          <span className={`event-count shrink-0 ${start <= t ? 'live' : ''}`}>
            {countdownLabel(start - t)}
          </span>
        </div>
      ))}
    </section>
  )
}

function ShotPart({ shot, count }: { shot: CaptureItem; count: number }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <section className="panel-part" aria-label="Newest screenshot">
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="gp-h">Newest {shot.kind === 'video' ? 'clip' : 'screenshot'}</h3>
        <span className="text-[11.5px] text-ink-faint">{count > 1 ? `${count} in all` : ''}</span>
      </div>
      <div className="panel-shot">
        {shot.thumb ? (
          <img src={iconUrl(shot.thumb)} alt="" draggable={false} />
        ) : (
          <span className="grid h-full place-items-center text-[12px] text-ink-faint">
            {shot.name}
          </span>
        )}
      </div>
      <div className="mt-2 flex gap-2">
        {shot.kind === 'image' && (
          <button
            className="panel-chip"
            onClick={() =>
              void window.api.copyCapture(shot.id).then((ok) => {
                if (!ok) return
                setCopied(true)
                setTimeout(() => setCopied(false), 1600)
              })
            }
          >
            <Copy size={13} /> {copied ? 'Copied' : 'Copy'}
          </button>
        )}
        <button className="panel-chip" onClick={() => window.api.revealCapture(shot.id)}>
          <FolderOpen size={13} /> Show in folder
        </button>
      </div>
    </section>
  )
}

function AchievementsPart({
  list,
  at
}: {
  list: NonNullable<GameDetail['achievements']>
  at: number
}): React.JSX.Element {
  const latest = list.list.filter((a) => a.at > 0).sort((a, b) => b.at - a.at)[0]
  const pct = list.total ? Math.round((list.done / list.total) * 100) : 0
  return (
    <section className="panel-part" aria-label="Achievements">
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="gp-h">Achievements</h3>
        <span className="text-[11.5px] text-ink-faint">
          {list.done} / {list.total} · {pct}%
        </span>
      </div>
      <div className="panel-bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      {latest && (
        <div className="mt-2 flex items-center gap-2 text-[12.5px]">
          <Trophy size={13} className="shrink-0 text-accent-2" />
          <span className="min-w-0 flex-1 truncate text-ink">{latest.name}</span>
          <span className="shrink-0 text-[11.5px] text-ink-faint">
            {whenShort(latest.at, todayKey(new Date(at)))}
          </span>
        </div>
      )}
    </section>
  )
}

/** Open to-dos (read here; ticked in the hub's Notes widget) and a box to add one. */
function TodosPart(): React.JSX.Element {
  const [todos, setTodos] = useState<Todo[] | null>(null)
  const [text, setText] = useState('')
  useEffect(() => {
    let live = true
    const load = (): void => {
      window.api
        .getNotes()
        .then((n) => live && setTodos(n.todos))
        .catch(() => {})
    }
    load()
    const off = window.api.onNotesChanged(load)
    window.addEventListener('focus', load)
    return () => {
      live = false
      off()
      window.removeEventListener('focus', load)
    }
  }, [])
  const open = (todos ?? []).filter((t) => !t.done)
  const add = (): void => {
    const t = text.trim()
    if (!t) return
    setText('')
    void window.api.addTodo(t)
  }
  return (
    <section className="panel-part" aria-label="To-do">
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="gp-h">To-do</h3>
        <span className="text-[11.5px] text-ink-faint">
          {open.length ? `${open.length} open` : 'Nothing open'}
        </span>
      </div>
      <ul className="flex flex-col gap-0.5">
        {open.slice(0, 6).map((t) => (
          <li key={t.id} className="flex items-center gap-2.5 px-1.5 py-1 text-[13px] text-ink">
            <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-accent/70" />
            <span className="min-w-0 flex-1 truncate">{t.text}</span>
          </li>
        ))}
        {open.length > 6 && (
          <li className="px-1.5 text-[11.5px] text-ink-faint">and {open.length - 6} more</li>
        )}
      </ul>
      <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-white/[0.07] px-2.5 py-1 focus-within:border-accent/50">
        <Plus size={14} className="text-ink-faint" />
        <input
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder="Add a to-do"
          aria-label="Add a to-do"
          className="min-w-0 flex-1 bg-transparent py-1 text-[13px] outline-none placeholder:text-ink-faint"
        />
      </div>
    </section>
  )
}

export function GamePanel(): React.JSX.Element {
  const [config, setConfig] = useState<NovaConfig | null>(null)
  const [windows24h, setWindows24h] = useState<boolean | null>(null)
  const [state, setState] = useState<PanelState | null>(null)
  /** Bumped each time the panel opens: replays the slide-in and reloads the game's details. */
  const [opened, setOpened] = useState(0)
  const [detail, setDetail] = useState<{ key: string; detail: GameDetail | null } | null>(null)
  const sheet = useRef<HTMLElement>(null)

  useEffect(() => {
    window.api
      .getConfig()
      .then(setConfig)
      .catch(() => {})
    window.api
      .getAppInfo()
      .then((info) => setWindows24h(info.windows24h))
      .catch(() => {})
    window.api
      .getPanelState()
      .then((s) => s && setState((cur) => cur ?? s))
      .catch(() => {})
    const offConfig = window.api.onConfigChanged(setConfig)
    const offState = window.api.onPanelState((s, shown) => {
      setState(s)
      if (shown) setOpened((n) => n + 1)
    })
    return () => {
      offConfig()
      offState()
    }
  }, [])

  const settings = withDefaults(config?.settings ?? {})
  // The hub's adaptive accent (2.6) when it has one, else the look in use.
  const [adaptive, setAdaptive] = useState<[string, string] | null>(null)
  useEffect(() => window.api.onAdaptiveAccent(setAdaptive), [])
  const [accentA, accentB] = adaptive ?? lookOf(config).accent
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accentA)
    document.documentElement.style.setProperty('--accent-2', accentB)
  }, [accentA, accentB])

  // Esc puts it away (unless a field is using Esc to undo its typing first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if ((e.target as HTMLElement | null)?.closest?.('[data-keycapture="true"]')) return
      hide()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Scroll back to the top each time it opens.
  useEffect(() => {
    sheet.current?.scrollTo({ top: 0 })
  }, [opened])

  const libraryKey = state?.game?.libraryKey
  useEffect(() => {
    if (!libraryKey) return
    let live = true
    window.api
      .gameDetail(libraryKey)
      .then((d) => live && setDetail({ key: libraryKey, detail: d }))
      .catch(() => live && setDetail({ key: libraryKey, detail: null }))
    return () => {
      live = false
    }
  }, [libraryKey, opened])
  const shown = libraryKey && detail?.key === libraryKey ? detail.detail : null

  const gamebook = useGamebookState()
  const timer = useTimerState()
  const clockFmt = useMemo(
    () => clockFormat(settings.clockHours, settings.clockSeconds, windows24h),
    [settings.clockHours, settings.clockSeconds, windows24h]
  )
  const game = state?.game ?? null
  const at = state?.at ?? 0
  const leftOff = libraryKey ? config?.games?.[libraryKey]?.leftOff : undefined
  const saveLeftOff = useCallback(
    (key: string, text: string | null) => void window.api.saveLeftOff(key, text),
    []
  )

  // Tiles that are this game (its events come first under "Coming up").
  const gameTiles = useMemo(() => {
    const ids = new Set<string>()
    if (!config || !game) return ids
    if (game.bookKey.startsWith('tile:')) ids.add(game.bookKey.slice(5))
    if (game.libraryKey)
      for (const i of allItems(config)) if (gameKey(i.target) === game.libraryKey) ids.add(i.id)
    return ids
  }, [config, game])
  const events = config?.events ?? []
  const newest = shown?.captures[0]

  return (
    <ClockContext.Provider value={clockFmt}>
      <GamebookContext.Provider value={gamebook}>
        {/* The see-through strip around the card is still this window: a click there puts the panel away too. */}
        <div className="panel-wrap" onMouseDown={(e) => e.target === e.currentTarget && hide()}>
          <aside key={opened} ref={sheet} className="panel-sheet" aria-label="Nova in-game panel">
            <Header state={state} />
            <div className="panel-body">
              {game && libraryKey && (
                <LeftOffField gameKey={libraryKey} leftOff={leftOff} at={at} onSave={saveLeftOff} />
              )}
              {game && <DailiesSection bookKey={game.bookKey} />}
              {game && <NotebookSection bookKey={game.bookKey} rows={5} />}
              {!game && <TodosPart />}
              <EventsPart
                events={events}
                at={at}
                gameTiles={gameTiles}
                hourCycle={clockFmt.hourCycle}
              />
              <section className="panel-part flex flex-col gap-1.5" aria-label="Timer and music">
                {timer ? (
                  <PanelTimer timer={timer} />
                ) : (
                  <div className="panel-row text-[12.5px] text-ink-faint">
                    <Timer size={15} /> Focus timer
                  </div>
                )}
                <PanelMedia enabled={!!config && settings.showMedia} />
              </section>
              {newest && <ShotPart shot={newest} count={shown?.captureCount ?? 0} />}
              {shown?.achievements && shown.achievements.total > 0 && (
                <AchievementsPart list={shown.achievements} at={at} />
              )}
            </div>
          </aside>
        </div>
      </GamebookContext.Provider>
    </ClockContext.Provider>
  )
}
