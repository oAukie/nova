// Now playing and a ticking clock for the small windows (mini dock, in-game panel). The hub's Now playing card has
// its own richer hook (components/NowPlaying.tsx).
import { useEffect, useState } from 'react'
import type { MediaState } from '@shared/types'

/** The media feed while enabled (null otherwise); pauses while this page is hidden. */
export function useMedia(enabled: boolean): MediaState | null {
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

/** Date.now(), refreshed every second while ticking (0 until the first tick). */
export function useNow(ticking: boolean): number {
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
