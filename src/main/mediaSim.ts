// Dev-only stand-in for resources/media-helper.ps1, used when running from source with NOVA_FAKE_MEDIA=1.
// A pretend player that supports everything (seek, shuffle, repeat), so the now-playing card can be tested
// without touching the user's real music apps. Speaks the same line format as the helper.

export interface MediaSim {
  send(line: string): void
  stop(): void
}

const TRACKS = [
  { title: 'Starlight Drive', artist: 'Neon Harbor', ms: 214_000, hue: 280 },
  { title: 'Glass Horizon', artist: 'Neon Harbor', ms: 198_000, hue: 190 },
  { title: 'Midnight Orbit', artist: 'Low Tide Radio', ms: 241_000, hue: 330 }
]

const art = (hue: number): string =>
  'data:image/svg+xml;base64,' +
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><defs><linearGradient id="g" x2="0" y2="1">` +
      `<stop offset="0" stop-color="hsl(${hue},70%,22%)"/><stop offset="1" stop-color="hsl(${hue + 50},90%,62%)"/>` +
      `</linearGradient></defs><rect width="256" height="256" fill="url(#g)"/>` +
      `<circle cx="128" cy="150" r="64" fill="hsl(${hue + 80},95%,70%)" opacity=".85"/></svg>`
  ).toString('base64')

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
      appId: 'Test Player',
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
