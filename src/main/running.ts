// Which tiles' apps and games are running right now (the dots on tiles).
//
// resources/running-helper.ps1 prints the set of running program paths whenever it changes. It only runs while the
// board wants it: a renderer subscribed, the page is visible, and the window is shown and not minimized. Matching:
//   - app with a known program (Start menu shortcut or a pinned .exe): a process with the same file name runs
//     from that program's folder or below (Discord, for one, runs from a versioned subfolder)
//   - Store app (AppID "Name_publisher!App"): a process inside its WindowsApps package folder
//   - game: a process inside the game's install folder (Steam / Epic library)
// Websites and folders never get a dot.
import { BrowserWindow, ipcMain } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { win32 as path } from 'path'
import type { LaunchItem, LibraryGame, StartApp } from '@shared/types'
import { gameKey } from '@shared/games'
import { getConfig } from './store'
import { scanStartApps } from './scanners/apps'
import { scanGames } from './scanners/games'
import { log } from './log'
import helperScript from '../../resources/running-helper.ps1?asset&asarUnpack'

type Matcher = (paths: string[]) => boolean

const lower = (s: string): string => s.toLowerCase()

function exeMatcher(exe: string): Matcher | null {
  const full = lower(path.normalize(exe))
  if (!/^[a-z]:\\.+\.exe$/.test(full)) return null
  const dir = path.dirname(full) + '\\'
  const name = path.basename(full)
  return (paths) =>
    paths.some((p) => p === full || (p.startsWith(dir) && path.basename(p) === name))
}

function folderMatcher(folder: string): Matcher | null {
  const dir = lower(path.normalize(folder)).replace(/\\?$/, '\\')
  if (!/^[a-z]:\\.+\\$/.test(dir)) return null
  return (paths) => paths.some((p) => p.startsWith(dir))
}

/** Store apps: "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App" runs from WindowsApps\Microsoft.WindowsCalculator_<ver>_..._8wekyb3d8bbwe\. */
function packageMatcher(appId: string): Matcher | null {
  const m = /^(.+)_([a-z0-9]{13})!/i.exec(appId)
  if (!m) return null
  const pkg = `\\windowsapps\\${lower(m[1])}_`
  const pub = `_${lower(m[2])}\\`
  return (paths) => paths.some((p) => p.includes(pkg) && p.includes(pub))
}

function matcherFor(
  item: LaunchItem,
  apps: Map<string, StartApp>,
  games: Map<string, LibraryGame>
): Matcher | null {
  if (item.kind === 'web') return null
  const key = gameKey(item.target)
  if (key) {
    const dir = games.get(key)?.installDir
    return dir ? folderMatcher(dir) : null
  }
  // A plain "C:\...\x.exe" target matches directly. Start menu IDs like "{7C5A40EF-…}\Steam\Steam.exe" also end in
  // .exe but start with a known-folder GUID, so they fall through to the Start app's resolved program below.
  const direct = /\.exe$/i.test(item.target) ? exeMatcher(item.target) : null
  if (direct) return direct
  if (item.kind === 'path') return null // folders and documents
  const app = apps.get(lower(item.target))
  if (app?.exe) return exeMatcher(app.exe)
  return packageMatcher(item.target)
}

let refresh: (() => void) | null = null

/** Re-match after the layout changed (a new tile may already be running). */
export function refreshRunning(): void {
  refresh?.()
}

export function initRunning(win: BrowserWindow): void {
  let subscribers = 0
  let pageVisible = true
  let proc: ChildProcessWithoutNullStreams | null = null
  let paths: string[] = []
  let apps = new Map<string, StartApp>()
  let games = new Map<string, LibraryGame>()
  let sent = ''

  const send = (): void => {
    if (win.isDestroyed()) return
    const ids: string[] = []
    if (paths.length) {
      for (const section of getConfig().sections)
        for (const item of section.items)
          if (matcherFor(item, apps, games)?.(paths)) ids.push(item.id)
    }
    const key = ids.join(',')
    if (key === sent) return
    sent = key
    win.webContents.send('running:update', ids)
  }
  refresh = send

  const loadLists = (): void => {
    // Both are cached after startup; this never forces a rescan.
    scanStartApps()
      .then((list) => {
        apps = new Map(list.map((a) => [lower(a.appId), a]))
        send()
      })
      .catch(() => {})
    scanGames()
      .then((list) => {
        games = new Map(list.map((g) => [g.key, g]))
        send()
      })
      .catch(() => {})
  }

  const wanted = (): boolean =>
    subscribers > 0 && pageVisible && !win.isDestroyed() && win.isVisible() && !win.isMinimized()

  const start = (): void => {
    if (proc) return
    loadLists()
    const p = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        helperScript,
        '-NovaPid',
        String(process.pid)
      ],
      { windowsHide: true }
    )
    proc = p
    let buf = ''
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (chunk: string) => {
      buf += chunk
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line.startsWith('P ')) continue
        paths = line.slice(2).split('|').filter(Boolean)
        send()
      }
    })
    p.stderr.on('data', (d) => log('running helper stderr:', String(d).trim().slice(0, 300)))
    p.on('error', (err) => log('running helper failed to start:', err.message))
    p.on('exit', () => {
      if (proc === p) proc = null
    })
  }

  const stop = (): void => {
    const p = proc
    if (!p) return
    proc = null
    p.stdin.end() // the helper exits when its input closes
    setTimeout(() => {
      if (p.exitCode === null) p.kill()
    }, 2000)
  }

  const update = (): void => (wanted() ? start() : stop())

  ipcMain.on('running:subscribe', (e, on: boolean) => {
    if (e.sender !== win.webContents) return
    subscribers = Math.max(0, subscribers + (on ? 1 : -1))
    if (on) {
      sent = '' // a fresh page needs the current list
      send()
    }
    update()
  })
  ipcMain.on('running:active', (e, visible: boolean) => {
    if (e.sender !== win.webContents) return
    pageVisible = !!visible
    update()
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
