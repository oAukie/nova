// Dev-only stand-in for resources/media-helper.ps1, used when running from source with NOVA_FAKE_MEDIA=1.
// A pretend player that supports everything (seek, shuffle, repeat), so the now-playing card can be tested
// without touching the user's real music apps. Speaks the same line format as the helper.
import { nativeImage } from 'electron'
import { DEMO } from './demo'

export interface MediaSim {
  send(line: string): void
  stop(): void
}

const TRACKS = [
  { title: 'Starlight Drive', artist: 'Neon Harbor', ms: 214_000, hue: 280 },
  { title: 'Glass Horizon', artist: 'Neon Harbor', ms: 198_000, hue: 190 },
  { title: 'Midnight Orbit', artist: 'Low Tide Radio', ms: 241_000, hue: 330 }
]

/** HSL (degrees, 0-1, 0-1) → [r, g, b] 0-255. */
function hsl(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number): number => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as [number, number, number]
}

// A PNG (not SVG: Electron's nativeImage can't read SVG, and the adaptive accent reads the art like a real one):
// a vertical gradient from a dark to a bright hue with a round "sun" of a third hue in the middle.
const art = (hue: number): string => {
  const size = 96
  const px = Buffer.alloc(size * size * 4)
  const sun = hsl(hue + 80, 0.95, 0.7)
  for (let y = 0; y < size; y++) {
    const t = y / (size - 1)
    const top = hsl(hue, 0.7, 0.22)
    const bottom = hsl(hue + 50, 0.9, 0.62)
    for (let x = 0; x < size; x++) {
      const inSun = (x - size / 2) ** 2 + (y - size * 0.58) ** 2 < (size / 4) ** 2
      const [r, g, b] = inSun ? sun : top.map((c, i) => Math.round(c + (bottom[i] - c) * t))
      px.set([b, g, r, 255], (y * size + x) * 4) // BGRA
    }
  }
  return nativeImage.createFromBitmap(px, { width: size, height: size }).toDataURL()
}

export function createMediaSim(emit: (line: Record<string, unknown>) => void): MediaSim {
  let i = 0
  let playing = true
  let base = 42_000 // position (ms) as of `at`
  let at = Date.now()
  let shuffle = false
  let repeat: 'none' | 'list' | 'track' = 'none'
  let only = 'any'
  let sentArt = -1

  const pos = (): number => Math.min(TRACKS[i].ms, base + (playing ? Date.now() - at : 0))
  const setPos = (ms: number): void => {
    base = Math.max(0, Math.min(TRACKS[i].ms, ms))
    at = Date.now()
  }
  const go = (next: number): void => {
    i = (next + TRACKS.length) % TRACKS.length
    setPos(0)
  }

  const report = (): void => {
    if (only === 'spotify') return emit({ none: true })
    const t = TRACKS[i]
    emit({
      appId: DEMO ? 'Music' : 'Test Player',
      title: t.title,
      artist: t.artist,
      playing,
      canToggle: true,
      canPrev: true,
      canNext: true,
      durationMs: t.ms,
      positionMs: Math.round(pos()),
      positionAt: Date.now(),
      canSeek: true,
      shuffle,
      repeat,
      art: sentArt === i ? null : art(t.hue)
    })
    sentArt = i
  }

  const timer = setInterval(() => {
    if (playing && pos() >= TRACKS[i].ms) {
      if (repeat === 'track') setPos(0)
      else go(shuffle ? i + 1 + Math.floor(Math.random() * (TRACKS.length - 1)) : i + 1)
    }
    report()
  }, 1000)
  setTimeout(report, 50)

  return {
    send(line) {
      const [cmd, arg] = line.trim().split(/\s+/, 2)
      if (cmd === 'toggle') {
        setPos(pos())
        playing = !playing
      } else if (cmd === 'next') go(i + 1)
      else if (cmd === 'prev') {
        if (pos() > 3000) setPos(0)
        else go(i - 1)
      } else if (cmd === 'shuffle') shuffle = !shuffle
      else if (cmd === 'repeat') repeat = repeat === 'none' ? 'list' : repeat === 'list' ? 'track' : 'none'
      else if (cmd === 'seek' && Number.isFinite(Number(arg))) setPos(Number(arg))
      else if (cmd === 'only') {
        only = arg === 'spotify' ? 'spotify' : 'any'
        sentArt = -1
      }
      setTimeout(report, 250)
    },
    stop() {
      clearInterval(timer)
    }
  }
}
