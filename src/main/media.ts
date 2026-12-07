// Now playing: what Windows' media controls report (Spotify, YouTube in a browser, Media Player, ...).
//
// resources/media-helper.ps1 does the WinRT work in one long-running PowerShell process and prints a JSON line
// whenever something changes. It only runs while the header bar wants it: a renderer subscribed, the page is
// visible, and the window is shown and not minimized. Closing its stdin makes it exit by itself.
import { app, ipcMain, nativeImage } from 'electron'
import { paletteFrom } from '@shared/palette'
import { broadcast, isNovaSender, liveFeed } from './windows'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import type { MediaCommand, MediaState, StartApp } from '@shared/types'
import { scanStartApps } from './scanners/apps'
import { launchItem } from './launcher'
import { createMediaSim, type MediaSim } from './mediaSim'
import { log } from './log'
import helperScript from '../../resources/media-helper.ps1?asset&asarUnpack'

// Dev-only: a pretend player instead of the real helper (see mediaSim.ts). Never in the installed app.
const FAKE_MEDIA = !app.isPackaged && process.env.NOVA_FAKE_MEDIA === '1'

const SIMPLE: MediaCommand[] = ['toggle', 'next', 'prev', 'shuffle', 'repeat']

// Accent colors from the art (2.6), worked out once per picture: 32×32 is plenty for two colors.
let paletteArt = ''
let palette: [string, string] | null = null
function paletteOf(art: string | undefined): [string, string] | null {
  if (!art) return null
  if (art === paletteArt) return palette
  paletteArt = art
  try {
    const img = nativeImage.createFromDataURL(art)
    palette = img.isEmpty()
      ? null
      : paletteFrom(img.resize({ width: 32, height: 32, quality: 'good' }).toBitmap(), 'bgra')
  } catch {
    palette = null
  }
  return palette
}
const RESTART_MS = 5000
const MAX_RESTARTS = 3
// Opening one of these through the Start menu would start a new browser window, not show the playing tab.
const BROWSERS = /chrome|msedge|edge|firefox|brave|opera|vivaldi|arc\b/i

interface HelperLine {
  none?: boolean
  appId?: string
  title?: string
  artist?: string
  playing?: boolean
  canToggle?: boolean
  canPrev?: boolean
  canNext?: boolean
  durationMs?: number
  positionMs?: number
  positionAt?: number
  canSeek?: boolean
  shuffle?: boolean | null
  repeat?: string | null
  art?: string | null
}

// Media session app IDs → names, for apps the Start menu scan doesn't cover.
const KNOWN_APPS: [RegExp, string][] = [
  [/spotify/i, 'Spotify'],
  [/msedge/i, 'Microsoft Edge'],
  [/chrome/i, 'Google Chrome'],
  [/firefox/i, 'Firefox'],
  [/brave/i, 'Brave'],
  [/opera/i, 'Opera'],
  [/zunemusic/i, 'Media Player'],
  [/zunevideo/i, 'Movies & TV'],
  [/vlc/i, 'VLC'],
  [/discord/i, 'Discord']
]

let startApps: StartApp[] = []
function refreshStartApps(): void {
  // Cached after startup; never forces a rescan.
  scanStartApps()
    .then((apps) => (startApps = apps))
    .catch(() => {})
}

function appName(appId: string): string {
  const fromStart = startApps.find((a) => a.appId.toLowerCase() === appId.toLowerCase())
  if (fromStart) return fromStart.name
  for (const [re, name] of KNOWN_APPS) if (re.test(appId)) return name
  const base = (appId.split('!').pop() ?? '').split(/[\\/]/).pop()?.replace(/\.exe$/i, '') ?? ''
  return base ? base[0].toUpperCase() + base.slice(1) : 'Media'
}

/** The Start menu entry for the playing app, if Nova can safely open it (only real Start menu apps). */
function startAppFor(appId: string, name: string): StartApp | undefined {
  if (!appId || BROWSERS.test(appId)) return undefined
  const id = appId.toLowerCase()
  return (
    startApps.find((a) => a.appId.toLowerCase() === id) ??
    startApps.find((a) => !a.isGame && a.name.toLowerCase() === name.toLowerCase())
  )
}

let source: 'any' | 'spotify' = 'any'
let sendToHelper: ((line: string) => void) | null = null

/** Settings → Now playing → "Show music from". Safe to call before initMedia. */
export function setMediaSource(next: 'any' | 'spotify'): void {
  if (next === source) return
  source = next
  sendToHelper?.(`only ${source}`)
}

export function initMedia(): void {
  let proc: ChildProcessWithoutNullStreams | null = null
  let sim: MediaSim | null = null
  let restarts = 0
  let restartTimer: ReturnType<typeof setTimeout> | null = null
  let current: MediaState | null = null
  let currentAppId = ''
  let track = ''

  const send = (): void => broadcast('media:update', current)

  const handle = (raw: HelperLine): void => {
    if (raw.none || !raw.title) {
      current = null
      currentAppId = ''
      track = ''
      return send()
    }
    const appId = raw.appId ?? ''
    const key = `${appId}|${raw.title}|${raw.artist}`
    const art = raw.art ?? (key === track ? current?.art : undefined)
    track = key
    currentAppId = appId
    const name = appName(appId)
    const repeat = raw.repeat === 'none' || raw.repeat === 'track' || raw.repeat === 'list' ? raw.repeat : null
    current = {
      title: raw.title,
      artist: raw.artist ?? '',
      app: name,
      playing: !!raw.playing,
      canToggle: !!raw.canToggle,
      canPrev: !!raw.canPrev,
      canNext: !!raw.canNext,
      durationMs: Math.max(0, Number(raw.durationMs) || 0),
      positionMs: Math.max(0, Number(raw.positionMs) || 0),
      positionAt: Number(raw.positionAt) || Date.now(),
      canSeek: !!raw.canSeek,
      shuffle: typeof raw.shuffle === 'boolean' ? raw.shuffle : null,
      repeat,
      canOpen: !!startAppFor(appId, name),
      art: art || undefined
    }
    const colors = paletteOf(art || undefined)
    if (colors) current.palette = colors
    send()
  }

  // Runs while the hub or the dock is on screen and showing now playing.
  const wanted = liveFeed(
    'media',
    () => update(),
    (sender) => sender.send('media:update', current)
  )

  const start = (): void => {
    if (proc || sim) return
    refreshStartApps()
    if (FAKE_MEDIA) {
      const s = createMediaSim((line) => handle(line as HelperLine))
      sim = s
      sendToHelper = (line) => s.send(line)
      if (source !== 'any') s.send(`only ${source}`)
      return
    }
    const p = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperScript],
      { windowsHide: true }
    )
    proc = p
    sendToHelper = (line) => {
      if (proc === p && p.stdin.writable) p.stdin.write(`${line}\n`)
    }
    if (source !== 'any') sendToHelper(`only ${source}`)
    let buf = ''
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (chunk: string) => {
      buf += chunk
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        try {
          handle(JSON.parse(line) as HelperLine)
          restarts = 0
        } catch {
          /* ignore a malformed line */
        }
      }
    })
    p.stderr.on('data', (d) => log('media helper stderr:', String(d).trim().slice(0, 300)))
    p.on('error', (err) => log('media helper failed to start:', err.message))
    p.on('exit', (code) => {
      if (proc === p) {
        proc = null
        sendToHelper = null
      }
      // Exited on its own (not because we closed it): try again a few times.
      if (code !== 0 && wanted() && restarts < MAX_RESTARTS) {
        restarts++
        log('media helper exited with', code, '- restarting')
        restartTimer = setTimeout(update, RESTART_MS)
      }
    })
  }

  const stop = (): void => {
    if (restartTimer) clearTimeout(restartTimer)
    restartTimer = null
    if (sim) {
      sim.stop()
      sim = null
      sendToHelper = null
    }
    const p = proc
    if (!p) return
    proc = null
    sendToHelper = null
    p.stdin.end() // the helper exits when its input closes
    setTimeout(() => {
      if (p.exitCode === null) p.kill()
    }, 2000)
  }

  function update(): void {
    if (wanted()) start()
    else stop()
  }

  ipcMain.on('media:control', (e, cmd: MediaCommand, value?: number) => {
    if (!isNovaSender(e.sender)) return
    if (cmd === 'open') {
      const app = current ? startAppFor(currentAppId, current.app) : undefined
      if (app)
        launchItem({ id: 'media', kind: 'app', name: app.name, target: app.appId }).catch(() => {})
      return
    }
    if (!sendToHelper) return
    if (cmd === 'seek') {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0)
        sendToHelper(`seek ${Math.round(value)}`)
      return
    }
    if (SIMPLE.includes(cmd)) sendToHelper(cmd)
  })
  app.on('will-quit', stop)
}
