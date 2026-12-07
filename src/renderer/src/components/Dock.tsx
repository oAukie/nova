// The mini dock's page (?view=dock): a floating bar with favorite tiles, now playing and the focus timer.
// The window itself lives in src/main/dock.ts; this page only reports its natural width (dockFit) so the window
// hugs it. Drag any empty part of the bar to move it.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MoreVertical, Pause, Play, SkipForward } from 'lucide-react'
import type { LaunchItem, MediaState, NovaConfig, TimerState } from '@shared/types'
import { withDefaults } from '@shared/settings'
import { allItems, sectionTiles } from '@shared/profiles'
import { isDistraction, workModeReason, workSections } from '@shared/workMode'
import { lookOf } from '@shared/theme'
import { recentItems } from '../lib/search'
import { useRunning } from '../state/board'
import { useTimerState } from '../state/timer'
import { useHabits, type Habits } from '../state/habits'
import { ItemIcon } from './ItemIcon'
import { NovaLogo } from './TitleBar'

const MAX_TILES = 12

/**
 * The dock's tiles: the ones the user kept in it, else the ones they open most, else the first few. In Work Mode,
 * distracting tiles step aside here too.
 */
function dockItems(config: NovaConfig | null, work: boolean, habits: Habits): LaunchItem[] {
  if (!config) return []
  const ids = withDefaults(config.settings).dockItems
  const all = allItems(config)
  const kept = ids
    .map((id) => all.find((i) => i.id === id))
    .filter((i): i is LaunchItem => !!i && !(work && isDistraction(i)))
  if (kept.length) return kept.slice(0, MAX_TILES)
  const sections = work ? workSections(config.sections) : config.sections
  const recent = recentItems(sections, 6, habits)
  return recent.length ? recent : sections.flatMap(sectionTiles).slice(0, 6)
}

function useMedia(enabled: boolean): MediaState | null {
  const [media, setMedia] = useState<MediaState | null>(null)
  useEffect(() => {
    if (!enabled) return
    const off = window.api.onMedia(setMedia)
    const onVisibility = (): void => window.api.setMediaActive(!document.hidden)
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVisibility)
      setMedia(null)
    }
  }, [enabled])
  return enabled ? media : null
}

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!ticking) return
    const tick = (): void => setNow(Date.now())
    tick()
    const id = setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick) // throttled while hidden: catch up when shown
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [ticking])
  return now
}

const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Each part re-renders on its own: the timer every second, now playing on each media update, the tiles only when
// the config, running apps or a launch change. React re-assigns a small click "trap" (element.onclick) on every
// re-render of an element with onClick, so re-rendering the whole bar twice a second left thousands of throw-away
// listener objects for the garbage collector (2.3 soak test).

const DockTile = memo(function DockTile({
  item,
  running,
  launching,
  failed,
  onLaunch
}: {
  item: LaunchItem
  running: boolean
  launching: boolean
  failed: boolean
  onLaunch: (item: LaunchItem) => void
}): React.JSX.Element {
  return (
    <button
      className={`dock-tile ${launching ? 'launching' : ''} ${failed ? 'failed' : ''}`}
      title={failed ? `Couldn’t open ${item.name}` : item.name}
      onClick={() => onLaunch(item)}
      onContextMenu={(e) => {
        e.preventDefault()
        window.api.dockMenu(item.id)
      }}
    >
      <ItemIcon item={item} size={34} />
      {running && <span className="dock-dot" />}
    </button>
  )
})

// Stable handlers: a new function each render would make React re-assign the click trap every time.
const mediaToggle = (): void => window.api.mediaControl('toggle')
const mediaNext = (): void => window.api.mediaControl('next')

const DockMedia = memo(function DockMedia({
  enabled
}: {
  enabled: boolean
}): React.JSX.Element | null {
  const media = useMedia(enabled)
  if (!media) return null
  return (
    <>
      <span className="dock-sep" />
      <div
        className="dock-media"
        title={`${media.title}${media.artist ? ` · ${media.artist}` : ''} (${media.app})`}
      >
        {media.art ? (
          <img src={media.art} alt="" className="dock-art" draggable={false} />
        ) : (
          <span className="dock-art dock-art-empty" />
        )}
        <span className="dock-media-text">
          <span className="truncate text-[12px] text-ink">{media.title || media.app}</span>
          <span className="truncate text-[10.5px] text-ink-faint">{media.artist || media.app}</span>
        </span>
        {media.canToggle && (
          <button
            className="dock-btn"
            title={media.playing ? 'Pause' : 'Play'}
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
          <button className="dock-btn" title="Next" onClick={mediaNext}>
            <SkipForward size={14} fill="currentColor" />
          </button>
        )}
      </div>
    </>
  )
})

const DockTimer = memo(function DockTimer({ timer }: { timer: TimerState }): React.JSX.Element {
  const now = useNow(timer.running)
  const running = timer.running
  const onClick = useCallback(() => window.api.timerControl(running ? 'pause' : 'start'), [running])
  const left = timer.running && timer.endsAt ? timer.endsAt - now : timer.remainingMs
  const frac = timer.durationMs ? Math.min(1, Math.max(0, 1 - left / timer.durationMs)) : 0
  return (
    <>
      <span className="dock-sep" />
      <button
        className="dock-timer"
        title={timer.running ? 'Pause the focus timer' : 'Resume the focus timer'}
        onClick={onClick}
      >
        <svg width="26" height="26" viewBox="0 0 26 26" className="-rotate-90">
          <circle cx="13" cy="13" r="10.5" className="dock-ring-track" />
          <circle
            cx="13"
            cy="13"
            r="10.5"
            className={`dock-ring ${timer.phase === 'focus' ? '' : 'break'}`}
            strokeDasharray={2 * Math.PI * 10.5}
            strokeDashoffset={2 * Math.PI * 10.5 * (1 - frac)}
          />
        </svg>
        <span className="text-[12.5px] font-semibold tabular-nums text-ink">{clock(left)}</span>
        {!timer.running && <Pause size={11} className="text-ink-faint" />}
      </button>
    </>
  )
})

export function Dock(): React.JSX.Element {
  const [config, setConfig] = useState<NovaConfig | null>(null)
  useEffect(() => {
    window.api
      .getConfig()
      .then(setConfig)
      .catch(() => {})
    return window.api.onConfigChanged(setConfig)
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

  const timer = useTimerState()
  const work = workModeReason(config, timer) !== null
  const habits = useHabits(true)
  const items = useMemo(() => dockItems(config, work, habits), [config, work, habits])
  const running = useRunning(!!config && settings.showRunning)
  const [launching, setLaunching] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  // Report the bar's natural width so the window fits it (plus room for the shadow).
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = panel.current
    if (!el) return
    const ro = new ResizeObserver(() =>
      window.api.dockFit(Math.ceil(el.getBoundingClientRect().width) + 16)
    )
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const launch = useCallback((item: LaunchItem): void => {
    setLaunching(item.id)
    setTimeout(() => setLaunching((id) => (id === item.id ? null : id)), 650)
    window.api
      .launch(item.id)
      .then((r) => {
        if (r.ok) return
        setFailed(item.id)
        setTimeout(() => setFailed((id) => (id === item.id ? null : id)), 1600)
      })
      .catch(() => {})
  }, [])

  const timerOn = !!timer && timer.phase !== 'idle'

  return (
    <div className="dock-wrap">
      <div ref={panel} className="dock-panel">
        <button className="dock-logo" title="Open Nova" onClick={() => window.api.showMain()}>
          <NovaLogo size={20} glow />
        </button>
        <span className="dock-sep" />
        {items.map((item) => (
          <DockTile
            key={item.id}
            item={item}
            running={running.has(item.id)}
            launching={launching === item.id}
            failed={failed === item.id}
            onLaunch={launch}
          />
        ))}
        {items.length === 0 && (
          <span className="px-2 text-[12px] text-ink-faint">Pin tiles in Nova first</span>
        )}

        <DockMedia enabled={!!config && settings.showMedia} />
        {timerOn && timer && <DockTimer timer={timer} />}

        <button className="dock-more" title="Dock menu" onClick={() => window.api.dockMenu()}>
          <MoreVertical size={14} />
        </button>
      </div>
    </div>
  )
}
