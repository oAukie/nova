import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Music2, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import type { MediaCommand, MediaState } from '@shared/types'

/** After playback pauses, keep the bar up this long so it can be resumed from Nova. */
const PAUSE_HOLD_MS = 2 * 60_000

function useNowPlaying(enabled: boolean): {
  media: MediaState | null
  control: (cmd: MediaCommand) => void
} {
  const [media, setMedia] = useState<MediaState | null>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let hold: ReturnType<typeof setTimeout> | undefined
    const off = window.api.onMedia((m) => {
      setMedia(m)
      clearTimeout(hold)
      // Appear while something plays; something already paused when Nova opens stays hidden.
      if (m?.playing) setShown(true)
      else if (m) hold = setTimeout(() => setShown(false), PAUSE_HOLD_MS)
      else setShown(false)
    })
    // Pause the watcher while the window is minimized or fully covered. Report the current state right away:
    // after a reload the old page's last "hidden" can arrive after the new page subscribed.
    const onVisibility = (): void => window.api.setMediaActive(!document.hidden)
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(hold)
      off()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled])

  const control = useCallback((cmd: MediaCommand) => {
    window.api.mediaControl(cmd)
    // Flip the button right away; the helper confirms a moment later.
    if (cmd === 'toggle') setMedia((m) => (m ? { ...m, playing: !m.playing } : m))
  }, [])

  return { media: enabled && shown ? media : null, control }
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
  disabled,
  onClick,
  children
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid h-8 w-8 place-items-center rounded-full text-ink-dim transition-colors hover:bg-white/[0.08] hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}

/** Compact now-playing bar above the search box. Slides in while music or video plays. */
export function NowPlaying({ enabled }: { enabled: boolean }): React.JSX.Element {
  const { media, control } = useNowPlaying(enabled)
  const subtitle = media ? [media.artist, media.app].filter(Boolean).join(' · ') : ''

  return (
    <AnimatePresence>
      {media && (
        <motion.div
          key="now-playing"
          initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
          exit={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
          transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
          className="glass spot relative flex h-[60px] w-[440px] max-w-full items-center gap-3 overflow-hidden rounded-2xl pl-2.5 pr-2"
        >
          {media.art && (
            <img
              src={media.art}
              alt=""
              aria-hidden
              className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover opacity-[0.18] blur-2xl"
            />
          )}
          <div className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-white/[0.06] shadow-[0_4px_14px_rgba(0,0,0,0.35)]">
            {media.art ? (
              <img src={media.art} alt="" className="h-full w-full object-cover" />
            ) : (
              <Music2 size={18} className="text-ink-faint" />
            )}
          </div>
          <div className="relative min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-[13.5px] font-medium text-ink" title={media.title}>
                {media.title}
              </span>
              {media.playing && <Equalizer />}
            </div>
            <div className="truncate text-[12px] text-ink-faint">{subtitle}</div>
          </div>
          <div className="relative flex shrink-0 items-center gap-0.5">
            <ControlButton label="Previous" disabled={!media.canPrev} onClick={() => control('prev')}>
              <SkipBack size={15} fill="currentColor" />
            </ControlButton>
            <button
              aria-label={media.playing ? 'Pause' : 'Play'}
              title={media.playing ? 'Pause' : 'Play'}
              disabled={!media.canToggle}
              onClick={() => control('toggle')}
              className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-accent to-accent-2 text-[#0b0d18] shadow-[0_4px_16px_color-mix(in_srgb,var(--accent)_45%,transparent)] transition-transform hover:scale-105 active:scale-95 disabled:opacity-40"
            >
              {media.playing ? (
                <Pause size={15} fill="currentColor" />
              ) : (
                <Play size={15} fill="currentColor" className="translate-x-[1px]" />
              )}
            </button>
            <ControlButton label="Next" disabled={!media.canNext} onClick={() => control('next')}>
              <SkipForward size={15} fill="currentColor" />
            </ControlButton>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
