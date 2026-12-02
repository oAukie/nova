// The grand opening: light converges, the Nova star ignites, the name settles in, then the star flies
// into the title bar while the darkness opens from the center to reveal the hub. Any key or click skips.
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { SPARK_PATH, STAR_PATH } from '../lib/visuals'

type Phase = 'gather' | 'ignite' | 'title' | 'land'

interface Props {
  greeting: string
  /** The title bar logo slot the star lands in. */
  targetRef: RefObject<HTMLElement | null>
  /** The hub should start appearing (backdrop is opening). */
  onReveal: () => void
  /** The overlay is finished and can be removed. */
  onDone: () => void
}

/* Deterministic "random" layout so renders stay pure and the show looks the same every time. */
function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}
const rand = seeded(20261202)
const PARTICLES = Array.from({ length: 48 }, () => {
  const a = rand() * Math.PI * 2
  const d = 26 + rand() * 36 // vmin from the center
  return {
    x: Math.cos(a) * d,
    y: Math.sin(a) * d,
    size: 1.5 + rand() * 2.6,
    delay: rand() * 0.45,
    dur: 0.75 + rand() * 0.5,
    alt: rand() < 0.45
  }
})
const STREAKS = Array.from({ length: 12 }, (_, i) => ({
  angle: i * 30 + rand() * 16 - 8,
  delay: 0.04 + rand() * 0.28,
  len: 20 + rand() * 18 // vmin
}))

const STAR = 136 // px
const CENTER = '44%' // vertical position of the star

export function Intro({ greeting, targetRef, onReveal, onDone }: Props): React.JSX.Element {
  const [phase, setPhase] = useState<Phase>('gather')
  const [landTo, setLandTo] = useState<{ x: number; y: number } | null>(null)
  const landed = useRef(false)
  const callbacks = useRef({ onReveal, onDone })
  const gid = useId()

  useEffect(() => {
    callbacks.current = { onReveal, onDone }
  })

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const land = (): void => {
      if (landed.current) return
      landed.current = true
      const r = targetRef.current?.getBoundingClientRect()
      const cx = window.innerWidth / 2
      const cy = window.innerHeight * 0.44
      setLandTo(
        r ? { x: r.left + r.width / 2 - cx, y: r.top + r.height / 2 - cy } : { x: 0, y: -cy }
      )
      setPhase('land')
      callbacks.current.onReveal()
      timers.push(setTimeout(() => callbacks.current.onDone(), 850))
    }
    timers.push(setTimeout(() => setPhase((p) => (p === 'gather' ? 'ignite' : p)), 480))
    timers.push(setTimeout(() => setPhase((p) => (p === 'ignite' ? 'title' : p)), 1000))
    timers.push(setTimeout(land, 2200))

    const skip = (e: Event): void => {
      if (landed.current) return
      e.preventDefault()
      e.stopPropagation()
      land()
    }
    window.addEventListener('keydown', skip, true)
    window.addEventListener('pointerdown', skip, true)
    return () => {
      timers.forEach(clearTimeout)
      window.removeEventListener('keydown', skip, true)
      window.removeEventListener('pointerdown', skip, true)
    }
  }, [targetRef])

  const ignited = phase !== 'gather'
  const titled = phase === 'title'
  const landing = phase === 'land'

  return (
    <div
      className="fixed inset-0 z-[80] overflow-hidden"
      style={{ pointerEvents: landing ? 'none' : 'auto' }}
      aria-hidden
    >
      {/* Darkness that opens from the center to reveal the hub. */}
      <motion.div
        className="intro-backdrop absolute inset-0"
        initial={{ '--hole': '0px' }}
        animate={{ '--hole': landing ? '2900px' : '0px' }}
        transition={{ duration: 0.9, ease: [0.65, 0, 0.35, 1] }}
      />

      {/* Light streaks and particles rushing into the center. */}
      <div className="absolute left-1/2" style={{ top: CENTER }}>
        {STREAKS.map((s, i) => (
          <div
            key={i}
            className="absolute left-0 top-0"
            style={{ transform: `rotate(${s.angle}deg)` }}
          >
            <motion.div
              className="intro-streak"
              style={{ width: `${s.len}vmin` }}
              initial={{ x: '72vmin', opacity: 0, scaleX: 0.25 }}
              animate={{ x: '2vmin', opacity: [0, 1, 0], scaleX: [0.25, 1, 0.08] }}
              transition={{ duration: 0.7, delay: s.delay, ease: [0.55, 0, 0.8, 0.25] }}
            />
          </div>
        ))}
        {PARTICLES.map((p, i) => (
          <motion.span
            key={i}
            className={`intro-dot ${p.alt ? 'alt' : ''}`}
            style={{
              width: p.size,
              height: p.size,
              marginLeft: -p.size / 2,
              marginTop: -p.size / 2
            }}
            initial={{ x: `${p.x}vmin`, y: `${p.y}vmin`, opacity: 0 }}
            animate={{ x: `${p.x * 0.06}vmin`, y: `${p.y * 0.06}vmin`, opacity: [0, 1, 0] }}
            transition={{ duration: p.dur, delay: p.delay, ease: [0.55, 0, 0.85, 0.2] }}
          />
        ))}
      </div>

      {/* The star: ignites with a bloom and shockwave, then flies into the title bar. */}
      <motion.div
        className="absolute left-1/2"
        style={{ top: CENTER }}
        initial={false}
        animate={
          landing && landTo
            ? { x: landTo.x, y: landTo.y, scale: 18 / STAR }
            : { x: 0, y: 0, scale: 1 }
        }
        transition={{ duration: 0.8, ease: [0.65, 0, 0.25, 1] }}
      >
        {ignited && (
          <>
            <motion.div
              className="intro-bloom"
              initial={{ scale: 0.1, opacity: 0 }}
              animate={landing ? { scale: 0.5, opacity: 0 } : { scale: 1, opacity: [0, 1, 0.65] }}
              transition={{ duration: landing ? 0.45 : 1.1, ease: 'easeOut' }}
            />
            <motion.div
              className="intro-ring"
              initial={{ scale: 0.2, opacity: 0.95 }}
              animate={{ scale: 5.5, opacity: 0 }}
              transition={{ duration: 1.15, ease: [0.1, 0.7, 0.3, 1] }}
            />
            <motion.div
              className="intro-ring thin"
              initial={{ scale: 0.2, opacity: 0.6 }}
              animate={{ scale: 8, opacity: 0 }}
              transition={{ duration: 1.5, delay: 0.12, ease: [0.1, 0.7, 0.3, 1] }}
            />
            <motion.svg
              width={STAR}
              height={STAR}
              viewBox="0 0 24 24"
              className="intro-star"
              style={{ marginLeft: -STAR / 2, marginTop: -STAR / 2 }}
              initial={{ scale: 0, rotate: -135, opacity: 0 }}
              animate={{ scale: [0, 1.28, 1], rotate: 0, opacity: 1 }}
              transition={{ duration: 0.85, times: [0, 0.6, 1], ease: [0.2, 0.9, 0.3, 1] }}
            >
              <defs>
                <linearGradient id={`${gid}-g`} x1="0.1" y1="0" x2="0.9" y2="1">
                  <stop offset="0" stopColor="#ffffff" />
                  <stop offset="0.35" stopColor="var(--accent)" />
                  <stop offset="1" stopColor="var(--accent-2)" />
                </linearGradient>
              </defs>
              <path d={STAR_PATH} fill={`url(#${gid}-g)`} />
              <motion.path
                d={SPARK_PATH}
                fill="var(--accent-2)"
                initial={{ opacity: 0, scale: 0 }}
                animate={{ opacity: 0.95, scale: 1 }}
                transition={{ delay: 0.45, duration: 0.4, ease: 'backOut' }}
                style={{ transformOrigin: '19.5px 4.6px' }}
              />
            </motion.svg>
          </>
        )}
      </motion.div>

      {/* NOVA + greeting. */}
      <AnimatePresence>
        {titled && (
          <motion.div
            className="absolute inset-x-0 text-center"
            style={{ top: `calc(${CENTER} + ${STAR / 2 + 34}px)` }}
            exit={{ opacity: 0, y: -14, filter: 'blur(8px)' }}
            transition={{ duration: 0.35 }}
          >
            <motion.div
              className="intro-word"
              initial={{ letterSpacing: '0.95em', paddingLeft: '0.95em' }}
              animate={{ letterSpacing: '0.42em', paddingLeft: '0.42em' }}
              transition={{ duration: 1.1, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {'NOVA'.split('').map((ch, i) => (
                <motion.span
                  key={i}
                  className="inline-block"
                  initial={{ opacity: 0, y: 20, filter: 'blur(12px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  transition={{ delay: 0.07 * i, duration: 0.65, ease: [0.2, 0.8, 0.2, 1] }}
                >
                  {ch}
                </motion.span>
              ))}
            </motion.div>
            <motion.div
              className="mt-4 font-display text-[16px] text-ink-dim"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.45, duration: 0.6 }}
            >
              {greeting}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        className="absolute inset-x-0 bottom-8 text-center text-[10.5px] uppercase tracking-[0.28em] text-ink-faint"
        initial={{ opacity: 0 }}
        animate={{ opacity: landing ? 0 : 0.65 }}
        transition={{ delay: landing ? 0 : 0.9, duration: 0.4 }}
      >
        Press any key to skip
      </motion.div>
    </div>
  )
}
