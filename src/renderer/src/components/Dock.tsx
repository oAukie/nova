// The mini dock's page (?view=dock): a floating bar with favorite tiles, now playing and the focus timer.
// The window itself lives in src/main/dock.ts; this page only reports its natural width (dockFit) so the window
// hugs it. Drag any empty part of the bar to move it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { MoreVertical, Pause, Play, SkipForward } from 'lucide-react'
import type { LaunchItem, MediaState, NovaConfig, TimerState } from '@shared/types'
import { withDefaults } from '@shared/settings'
import { activeProfileOf, allItems } from '@shared/profiles'
import { isDistraction, workModeReason, workSections } from '@shared/workMode'
import { ACCENTS } from '../lib/visuals'
import { recentItems } from '../lib/search'
import { useRunning } from '../state/board'
import { useTimerState } from '../state/timer'
import { ItemIcon } from './ItemIcon'
import { NovaLogo } from './TitleBar'

const MAX_TILES = 12

/**
 * The dock's tiles: the ones the user kept in it, else the ones they open most, else the first few. In Work Mode,
 * distracting tiles step aside here too.
 */
function dockItems(config: NovaConfig | null, work: boolean): LaunchItem[] {
  if (!config) return []
  const ids = withDefaults(config.settings).dockItems
  const all = allItems(config)
  const kept = ids
    .map((id) => all.find((i) => i.id === id))
    .filter((i): i is LaunchItem => !!i && !(work && isDistraction(i)))
  if (kept.length) return kept.slice(0, MAX_TILES)
  const sections = work ? workSections(config.sections) : config.sections
  const recent = recentItems(sections, 6)
  return recent.length ? recent : sections.flatMap((s) => s.items).slice(0, 6)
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

function useTimer(): { timer: TimerState | null; now: number } {
  const timer = useTimerState()
  const [now, setNow] = useState(0)
  const ticking = !!timer?.running
  useEffect(() => {
    if (!ticking) return
    const tick = (): void => setNow(Date.now())
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [ticking])
  return { timer, now }
}

const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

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
  const accent = (config ? activeProfileOf(config)?.accent : undefined) ?? settings.accent

  useEffect(() => {
    const [a, b] = (ACCENTS[accent] ?? ACCENTS.nova).colors
    document.documentElement.style.setProperty('--accent', a)
    document.documentElement.style.setProperty('--accent-2', b)
  }, [accent])

  const { timer, now } = useTimer()
  const work = workModeReason(config, timer) !== null
  const items = useMemo(() => dockItems(config, work), [config, work])
  const running = useRunning(!!config && settings.showRunning)
  const media = useMedia(!!config && settings.showMedia)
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

  const launch = (item: LaunchItem): void => {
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
  }

  const timerOn = !!timer && timer.phase !== 'idle'
  const left = timer ? (timer.running && timer.endsAt ? timer.endsAt - now : timer.remainingMs) : 0
  const frac = timer && timer.durationMs ? Math.min(1, Math.max(0, 1 - left / timer.durationMs)) : 0

  return (
    <div className="dock-wrap">
      <div ref={panel} className="dock-panel">
        <button className="dock-logo" title="Open Nova" onClick={() => window.api.showMain()}>
          <NovaLogo size={20} glow />
        </button>
        <span className="dock-sep" />
        {items.map((item) => (
          <button
            key={item.id}
            className={`dock-tile ${launching === item.id ? 'launching' : ''} ${failed === item.id ? 'failed' : ''}`}
            title={failed === item.id ? `Couldn’t open ${item.name}` : item.name}
            onClick={() => launch(item)}
            onContextMenu={(e) => {
              e.preventDefault()
              window.api.dockMenu(item.id)
            }}
          >
            <ItemIcon item={item} size={34} />
            {running.has(item.id) && <span className="dock-dot" />}
          </button>
        ))}
        {items.length === 0 && (
          <span className="px-2 text-[12px] text-ink-faint">Pin tiles in Nova first</span>
        )}

        {media && (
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
                <span className="truncate text-[10.5px] text-ink-faint">
                  {media.artist || media.app}
                </span>
              </span>
              {media.canToggle && (
                <button
                  className="dock-btn"
                  title={media.playing ? 'Pause' : 'Play'}
                  onClick={() => window.api.mediaControl('toggle')}
                >
                  {media.playing ? (
                    <Pause size={14} fill="currentColor" />
                  ) : (
                    <Play size={14} fill="currentColor" />
                  )}
                </button>
              )}
              {media.canNext && (
                <button
                  className="dock-btn"
                  title="Next"
                  onClick={() => window.api.mediaControl('next')}
                >
                  <SkipForward size={14} fill="currentColor" />
                </button>
              )}
            </div>
          </>
        )}

        {timerOn && timer && (
          <>
            <span className="dock-sep" />
            <button
              className="dock-timer"
              title={timer.running ? 'Pause the focus timer' : 'Resume the focus timer'}
              onClick={() => window.api.timerControl(timer.running ? 'pause' : 'start')}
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
              <span className="text-[12.5px] font-semibold tabular-nums text-ink">
                {clock(left)}
              </span>
              {!timer.running && <Pause size={11} className="text-ink-faint" />}
            </button>
          </>
        )}

        <button className="dock-more" title="Dock menu" onClick={() => window.api.dockMenu()}>
          <MoreVertical size={14} />
        </button>
      </div>
    </div>
  )
}
