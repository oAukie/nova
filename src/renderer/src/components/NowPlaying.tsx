import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Music2, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react'
import type { MediaCommand, MediaState } from '@shared/types'
import type { FullSettings } from '@shared/settings'

/** Settings → Now playing → "When paused": how long the bar stays after playback pauses. */
const HOLD_MS = { soon: 6000, '2m': 2 * 60_000, always: Infinity } as const
/** Mouse wheel and arrow keys skip this much. */
const STEP_MS = 5000

export interface NowPlayingPrefs {
  enabled: boolean
  style: FullSettings['mediaStyle']
  hold: FullSettings['mediaHold']
  glow: boolean
  /** Told the art's colors while the card is shown (null when it isn't, or the art is grey): the adaptive accent. */
  onPalette?: (colors: [string, string] | null) => void
}

type Control = (cmd: MediaCommand, value?: number) => void

const positionOf = (m: MediaState, now: number): number => {
  const elapsed = m.playing ? Math.max(0, now - m.positionAt) : 0
  const pos = m.positionMs + elapsed
  return m.durationMs > 0 ? Math.min(pos, m.durationMs) : pos
}

const trackOf = (m: MediaState): string => `${m.app}|${m.title}|${m.artist}`

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

function useNowPlaying(
  enabled: boolean,
  hold: NowPlayingPrefs['hold']
): { media: MediaState | null; control: Control } {
  const [media, setMedia] = useState<MediaState | null>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (!enabled) return
    // Pending "hide after the pause" timer. Started once when playback pauses; later updates while still paused
    // (some apps report every second) must not restart it.
    let timer: ReturnType<typeof setTimeout> | undefined
    const cancel = (): void => {
      clearTimeout(timer)
      timer = undefined
    }
    const off = window.api.onMedia((m) => {
      setMedia(m)
      if (!m) {
        cancel()
        return setShown(false)
      }
      // Show while something plays (or always, if the user keeps it); after a pause, linger a while.
      if (m.playing || hold === 'always') {
        cancel()
        setShown(true)
      } else if (!timer) {
        timer = setTimeout(() => setShown(false), HOLD_MS[hold])
      }
    })
    // Pause the watcher while the window is minimized or fully covered. Report the current state right away:
    // after a reload the old page's last "hidden" can arrive after the new page subscribed.
    const onVisibility = (): void => window.api.setMediaActive(!document.hidden)
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancel()
      off()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, hold])

  const control = useCallback<Control>((cmd, value) => {
    window.api.mediaControl(cmd, value)
    // Show the result right away; the helper confirms a moment later.
    const now = Date.now()
    setMedia((m) => {
      if (!m) return m
      switch (cmd) {
        case 'toggle':
          return { ...m, playing: !m.playing, positionMs: positionOf(m, now), positionAt: now }
        case 'seek':
          return value === undefined ? m : { ...m, positionMs: value, positionAt: now }
        case 'shuffle':
          return m.shuffle === null ? m : { ...m, shuffle: !m.shuffle }
        case 'repeat':
          return m.repeat === null
            ? m
            : {
                ...m,
                repeat: m.repeat === 'none' ? 'list' : m.repeat === 'list' ? 'track' : 'none'
              }
        default:
          return m
      }
    })
  }, [])

  return { media: enabled && shown ? media : null, control }
}

/** Current time, ticking 4x a second while `active`. */
function useTicker(active: boolean): number {
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!active) return
    const tick = (): void => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 250)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [active])
  return now
}

function Equalizer(): React.JSX.Element {
  return (
    <span className="eq" aria-hidden>
      <i />
      <i />
      <i />
    </span>
  )
}

function ControlButton({
  label,
  size = 'md',
  disabled,
  active,
  onClick,
  children
}: {
  label: string
  size?: 'sm' | 'md'
  disabled?: boolean
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      className={`relative grid shrink-0 place-items-center rounded-full transition-colors hover:bg-white/[0.08] disabled:opacity-30 disabled:hover:bg-transparent ${
        size === 'sm' ? 'h-6 w-6' : 'h-7 w-7'
      } ${active ? 'text-accent-2' : 'text-ink-dim hover:text-ink'}`}
    >
      {children}
      {active && (
        <span className="absolute -bottom-[1px] h-[3px] w-[3px] rounded-full bg-accent-2" />
      )}
    </button>
  )
}

/** Seek track: click or drag to jump (applied on release); arrow keys skip 5 s. */
function SeekTrack({
  pos,
  duration,
  scrubbing,
  slim,
  onScrub,
  onCommit
}: {
  pos: number
  duration: number
  scrubbing: boolean
  slim?: boolean
  onScrub: (ms: number) => void
  onCommit: (ms: number) => void
}): React.JSX.Element {
  const pct = duration > 0 ? Math.min(100, (pos / duration) * 100) : 0
  const at = (e: React.PointerEvent<HTMLDivElement>): number => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * duration)
  }
  const rail = scrubbing
    ? slim
      ? 'h-[5px]'
      : 'h-[6px]'
    : slim
      ? 'h-[3px] group-hover:h-[5px]'
      : 'h-[4px] group-hover:h-[6px]'
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Position in track"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration / 1000)}
      aria-valuenow={Math.round(pos / 1000)}
      aria-valuetext={`${fmt(pos)} of ${fmt(duration)}`}
      className={`group relative min-w-0 flex-1 cursor-pointer touch-none rounded-full outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${
        slim ? 'h-3' : 'h-4'
      }`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        onScrub(at(e))
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) onScrub(at(e))
      }}
      onPointerUp={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        e.currentTarget.releasePointerCapture(e.pointerId)
        onCommit(at(e))
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        const next = pos + (e.key === 'ArrowRight' ? STEP_MS : -STEP_MS)
        onCommit(Math.min(duration, Math.max(0, next)))
      }}
    >
      <div
        className={`absolute inset-x-0 top-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-white/[0.12] transition-[height] duration-150 ${rail}`}
      >
        <div
          className={`h-full rounded-full bg-gradient-to-r from-accent to-accent-2 ${
            scrubbing ? '' : 'transition-[width] duration-300 ease-linear'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div
        className={`pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_10px_rgba(0,0,0,0.5)] transition-opacity ${
          scrubbing
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
        }`}
        style={{ left: `${pct}%` }}
      />
    </div>
  )
}

function Card({
  media,
  prefs,
  control
}: {
  media: MediaState
  prefs: NowPlayingPrefs
  control: Control
}): React.JSX.Element {
  const now = useTicker(media.playing)
  // Stable click handlers: the card re-renders 4x a second while playing, and a new function each time makes React
  // re-assign a click trap on every button (thousands of throw-away listener objects an hour, 2.3 soak test).
  const on = useMemo(
    () => ({
      open: () => control('open'),
      prev: () => control('prev'),
      toggle: () => control('toggle'),
      next: () => control('next'),
      shuffle: () => control('shuffle'),
      repeat: () => control('repeat')
    }),
    [control]
  )
  // Where the user is pointing while dragging the seek bar or scrolling the wheel (sent on release / after a
  // short pause). Tied to the track, so a song change drops it.
  const [scrub, setScrub] = useState<{ ms: number; track: string } | null>(null)
  const wheelTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(wheelTimer.current), [])

  const track = trackOf(media)
  const scrubMs = scrub && scrub.track === track ? scrub.ms : null
  const pos = scrubMs ?? positionOf(media, now)
  const seekable = media.canSeek && media.durationMs > 0
  const expanded = prefs.style === 'expanded'
  const subtitle = [media.artist, media.app].filter(Boolean).join(' · ')

  const startScrub = (ms: number): void => setScrub({ ms, track })
  const commit = (ms: number): void => {
    clearTimeout(wheelTimer.current)
    setScrub(null)
    control('seek', ms)
  }
  const onWheel = (e: React.WheelEvent): void => {
    if (!seekable || (e.deltaY === 0 && e.deltaX === 0)) return
    const dir = e.deltaY < 0 || e.deltaX > 0 ? 1 : -1 // wheel up (or right) = forward
    const next = Math.min(media.durationMs, Math.max(0, pos + dir * STEP_MS))
    startScrub(next)
    clearTimeout(wheelTimer.current)
    wheelTimer.current = setTimeout(() => commit(next), 350)
  }

  const art = (
    <button
      type="button"
      onClick={media.canOpen ? on.open : undefined}
      title={media.canOpen ? `Open ${media.app}` : undefined}
      tabIndex={media.canOpen ? 0 : -1}
      className={`relative grid shrink-0 place-items-center overflow-hidden bg-white/[0.06] shadow-[0_4px_14px_rgba(0,0,0,0.35)] ${
        expanded ? 'h-[60px] w-[60px] rounded-xl' : 'h-10 w-10 rounded-lg'
      } ${media.canOpen ? 'cursor-pointer transition-transform hover:scale-105' : 'cursor-default'}`}
    >
      {media.art ? (
        <img src={media.art} alt="" className="h-full w-full object-cover" />
      ) : (
        <Music2 size={18} className="text-ink-faint" />
      )}
    </button>
  )

  const transport = (
    <div className="flex shrink-0 items-center gap-0.5">
      <ControlButton label="Previous" disabled={!media.canPrev} onClick={on.prev}>
        <SkipBack size={14} fill="currentColor" />
      </ControlButton>
      <button
        aria-label={media.playing ? 'Pause' : 'Play'}
        title={media.playing ? 'Pause' : 'Play'}
        disabled={!media.canToggle}
        onClick={on.toggle}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-accent-2 text-[#0b0d18] shadow-[0_4px_16px_color-mix(in_srgb,var(--accent)_45%,transparent)] transition-transform hover:scale-105 active:scale-95 disabled:opacity-40"
      >
        {media.playing ? (
          <Pause size={14} fill="currentColor" />
        ) : (
          <Play size={14} fill="currentColor" className="translate-x-[1px]" />
        )}
      </button>
      <ControlButton label="Next" disabled={!media.canNext} onClick={on.next}>
        <SkipForward size={14} fill="currentColor" />
      </ControlButton>
    </div>
  )

  const titleLine = (
    <div className="flex min-w-0 items-center gap-2">
      <span
        className={`truncate text-[13.5px] text-ink ${expanded ? 'font-semibold' : 'font-medium'}`}
        title={media.title}
      >
        {media.title}
      </span>
      {media.playing && <Equalizer />}
    </div>
  )

  const RepeatIcon = media.repeat === 'track' ? Repeat1 : Repeat
  const hasModes = media.shuffle !== null || media.repeat !== null

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
      exit={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
      transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
      onWheel={onWheel}
      className={`now-playing glass spot relative flex w-[440px] max-w-full items-center gap-3 overflow-hidden rounded-2xl ${
        expanded ? 'h-[76px] pl-2 pr-2.5' : 'h-[60px] pl-2.5 pr-2'
      }`}
    >
      {prefs.glow && media.art && (
        <img
          src={media.art}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover opacity-[0.22] blur-2xl"
        />
      )}
      <div className="relative">{art}</div>

      {expanded ? (
        <div className="relative flex min-w-0 flex-1 flex-col justify-center gap-0.5">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              {titleLine}
              <div className="truncate text-[11.5px] text-ink-faint">{subtitle}</div>
            </div>
            {transport}
          </div>
          {(seekable || hasModes) && (
            <div className="flex h-6 items-center gap-1.5 text-[10.5px] tabular-nums text-ink-faint">
              {media.shuffle !== null && (
                <ControlButton
                  size="sm"
                  label={media.shuffle ? 'Shuffle is on' : 'Shuffle'}
                  active={media.shuffle}
                  onClick={on.shuffle}
                >
                  <Shuffle size={12} />
                </ControlButton>
              )}
              {seekable ? (
                <>
                  <span className={`w-9 shrink-0 text-right ${scrubMs !== null ? 'text-ink' : ''}`}>
                    {fmt(pos)}
                  </span>
                  <SeekTrack
                    pos={pos}
                    duration={media.durationMs}
                    scrubbing={scrubMs !== null}
                    onScrub={startScrub}
                    onCommit={commit}
                  />
                  <span className="w-9 shrink-0">{fmt(media.durationMs)}</span>
                </>
              ) : (
                <span className="flex-1" />
              )}
              {media.repeat !== null && (
                <ControlButton
                  size="sm"
                  label={
                    media.repeat === 'none'
                      ? 'Repeat'
                      : media.repeat === 'list'
                        ? 'Repeat all'
                        : 'Repeat one'
                  }
                  active={media.repeat !== 'none'}
                  onClick={on.repeat}
                >
                  <RepeatIcon size={12} />
                </ControlButton>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="relative min-w-0 flex-1">
            {titleLine}
            <div className="truncate text-[12px] tabular-nums text-ink-faint">
              {scrubMs !== null ? `${fmt(scrubMs)} / ${fmt(media.durationMs)}` : subtitle}
            </div>
          </div>
          <div className="relative">{transport}</div>
          {seekable && (
            <div className="absolute inset-x-3 bottom-[2px] flex">
              <SeekTrack
                slim
                pos={pos}
                duration={media.durationMs}
                scrubbing={scrubMs !== null}
                onScrub={startScrub}
                onCommit={commit}
              />
            </div>
          )}
        </>
      )}
    </motion.div>
  )
}

/** Now-playing card above the search box. Slides in while music or video plays; scroll on it to skip. */
export function NowPlaying({ prefs }: { prefs: NowPlayingPrefs }): React.JSX.Element {
  const { media, control } = useNowPlaying(prefs.enabled, prefs.hold)
  // While the card is up (playing, or within "When paused"), its art's colors can lead the accent (2.6).
  const p0 = media?.palette?.[0]
  const p1 = media?.palette?.[1]
  const onPalette = prefs.onPalette
  useEffect(() => {
    onPalette?.(p0 && p1 ? [p0, p1] : null)
  }, [p0, p1, onPalette])
  return (
    <AnimatePresence>
      {media && <Card key="now-playing" media={media} prefs={prefs} control={control} />}
    </AnimatePresence>
  )
}
