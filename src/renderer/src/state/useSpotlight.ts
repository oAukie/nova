import { useEffect } from 'react'

/**
 * Cursor spotlight. One pointer listener, at most one style update per frame:
 * - :root --mx / --my  (viewport px) drive a soft ambient light behind the whole window
 * - the `.spot` element under the cursor gets --sx / --sy (its own px) for its glow + edge highlight
 */
export function useSpotlight(): void {
  useEffect(() => {
    const root = document.documentElement
    let frame = 0
    let last: PointerEvent | null = null

    const apply = (): void => {
      frame = 0
      const e = last
      if (!e) return
      root.style.setProperty('--mx', `${e.clientX}px`)
      root.style.setProperty('--my', `${e.clientY}px`)
      const el = (e.target instanceof Element ? e.target.closest('.spot') : null) as HTMLElement | null
      if (el) {
        const r = el.getBoundingClientRect()
        el.style.setProperty('--sx', `${e.clientX - r.left}px`)
        el.style.setProperty('--sy', `${e.clientY - r.top}px`)
      }
    }
    const onMove = (e: PointerEvent): void => {
      last = e
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const onLeave = (): void => {
      last = null
      root.style.setProperty('--mx', '-9999px')
      root.style.setProperty('--my', '-9999px')
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
    }
  }, [])
}
