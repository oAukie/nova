// Now playing: what Windows' media controls report (Spotify, YouTube in a browser, Media Player, ...).
//
// resources/media-helper.ps1 does the WinRT work in one long-running PowerShell process and prints a JSON line
// whenever something changes. It only runs while the header bar wants it: a renderer subscribed, the page is
// visible, and the window is shown and not minimized. Closing its stdin makes it exit by itself.
import { BrowserWindow, ipcMain } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import type { MediaCommand, MediaState } from '@shared/types'
import { scanStartApps } from './scanners/apps'
import { log } from './log'
import helperScript from '../../resources/media-helper.ps1?asset&asarUnpack'

const COMMANDS: MediaCommand[] = ['toggle', 'next', 'prev']
const RESTART_MS = 5000
const MAX_RESTARTS = 3

interface HelperLine {
  none?: boolean
  appId?: string
  title?: string
  artist?: string
  playing?: boolean
  canToggle?: boolean
  canPrev?: boolean
  canNext?: boolean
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

const startNames = new Map<string, string>()
function appName(appId: string): string {
  const fromStart = startNames.get(appId.toLowerCase())
  if (fromStart) return fromStart
  for (const [re, name] of KNOWN_APPS) if (re.test(appId)) return name
  const base = (appId.split('!').pop() ?? '').split(/[\\/]/).pop()?.replace(/\.exe$/i, '') ?? ''
  return base ? base[0].toUpperCase() + base.slice(1) : 'Media'
}

export function initMedia(win: BrowserWindow): void {
  let subscribers = 0
  let pageVisible = true
  let proc: ChildProcessWithoutNullStreams | null = null
  let restarts = 0
  let restartTimer: ReturnType<typeof setTimeout> | null = null
  let current: MediaState | null = null
  let track = ''

  const send = (): void => {
    if (!win.isDestroyed()) win.webContents.send('media:update', current)
  }

  const handle = (raw: HelperLine): void => {
    if (raw.none || !raw.title) {
      current = null
      track = ''
      return send()
    }
    const key = `${raw.appId}|${raw.title}|${raw.artist}`
    const art = raw.art ?? (key === track ? current?.art : undefined)
    track = key
    current = {
      title: raw.title,
      artist: raw.artist ?? '',
      app: appName(raw.appId ?? ''),
      playing: !!raw.playing,
      canToggle: !!raw.canToggle,
      canPrev: !!raw.canPrev,
      canNext: !!raw.canNext,
      art: art || undefined
    }
    send()
  }

  const wanted = (): boolean =>
    subscribers > 0 && pageVisible && !win.isDestroyed() && win.isVisible() && !win.isMinimized()

  const start = (): void => {
    if (proc) return
    // Friendly app names from the Start menu (cached after startup; never forces a rescan).
    scanStartApps()
      .then((apps) => apps.forEach((a) => startNames.set(a.appId.toLowerCase(), a.name)))
      .catch(() => {})
    const p = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperScript],
      { windowsHide: true }
    )
    proc = p
    log('media helper started', p.pid)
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
      if (proc === p) proc = null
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
    const p = proc
    if (!p) return
    proc = null
    log('media helper stopped', p.pid)
    p.stdin.end() // the helper exits when its input closes
    setTimeout(() => {
      if (p.exitCode === null) p.kill()
    }, 2000)
  }

  function update(): void {
    if (wanted()) start()
    else stop()
  }

  ipcMain.on('media:subscribe', (e, on: boolean) => {
    if (e.sender !== win.webContents) return
    subscribers = Math.max(0, subscribers + (on ? 1 : -1))
    if (on) send()
    update()
  })
  ipcMain.on('media:active', (e, visible: boolean) => {
    if (e.sender !== win.webContents) return
    pageVisible = !!visible
    update()
  })
  ipcMain.on('media:control', (e, cmd: MediaCommand) => {
    if (e.sender !== win.webContents || !COMMANDS.includes(cmd) || !proc) return
    proc.stdin.write(`${cmd}\n`)
  })
  // A reload drops renderer subscriptions without unsubscribing.
  win.webContents.on('did-start-loading', () => {
    subscribers = 0
    pageVisible = true
    update()
  })
  win.on('minimize', update)
  win.on('restore', update)
  win.on('show', update)
  win.on('hide', update)
  win.on('closed', stop)
}
