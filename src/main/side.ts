// The side screen (3.0): one page of Nova shown full size on another monitor, like a dashboard (Settings → Side
// screen: on/off, which monitor, which page). A fifth window running the same renderer with ?view=side
// (components/SideScreen.tsx). It shows and launches; it has no edit mode and never writes the layout. The few
// things it can change (the focus timer's settings, game events) go through main, like the in-game panel's.
//
// It's a normal window (not on top) with no taskbar button that fills the chosen monitor's work area. It appears
// without taking focus. When that monitor goes away the window closes, and it comes back with the monitor.
import { app, BrowserWindow, ipcMain, screen, type Display } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import type { Settings, SideDisplay } from '@shared/types'
import { cleanSettings, SOLID_BG, withDefaults, type FullSettings } from '@shared/settings'
import { getConfig, saveConfig } from './store'
import { addTrayExtras, refreshTrayMenu } from './behavior'
import { broadcast, isNovaSender, novaWebPreferences, registerWindow } from './windows'
import { QUIET, SIDE_WINDOWED } from './dev'
import { log } from './log'
import icon from '../../resources/icon.png?asset'

/** NOVA_SIDE_WINDOWED (dev): a small window in the monitor's corner instead of the whole monitor. */
const WINDOWED = { width: 960, height: 540, margin: 16 }

let win: BrowserWindow | null = null
let wanted = false
let displayId = ''
/** The window may really close (Nova is quitting); otherwise ✕ / Alt+F4 switches the side screen off. */
let closing = false
let where = ''

/** The monitor it goes on: the chosen one, else the first that isn't the main one. Null = none (wait). */
function pickDisplay(): Display | null {
  const all = screen.getAllDisplays()
  const primary = screen.getPrimaryDisplay()
  const others = all.filter((d) => d.id !== primary.id)
  const chosen = displayId ? all.find((d) => String(d.id) === displayId) : undefined
  if (displayId && !chosen) return null // that monitor is unplugged or off: it comes back with it
  const d = chosen ?? others[0] ?? null
  // Dev testing while the user plays on the main monitor: never there.
  if (QUIET && d?.id === primary.id) return others[0] ?? null
  return d
}

function boundsOn(d: Display): Electron.Rectangle {
  const a = d.workArea
  if (!SIDE_WINDOWED) return a
  const width = Math.min(WINDOWED.width, a.width)
  const height = Math.min(WINDOWED.height, a.height)
  return {
    x: a.x + a.width - width - WINDOWED.margin,
    y: a.y + a.height - height - WINDOWED.margin,
    width,
    height
  }
}

function create(d: Display): BrowserWindow {
  const w = new BrowserWindow({
    ...boundsOn(d),
    title: 'Nova side screen',
    icon,
    show: false,
    frame: false,
    backgroundColor: SOLID_BG,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    webPreferences: novaWebPreferences()
  })
  registerWindow('side', w)
  w.on('ready-to-show', () => {
    const now = pickDisplay()
    if (!now || w.isDestroyed()) return
    w.setBounds(boundsOn(now))
    w.showInactive()
  })
  // Windows signing out or shutting down closes windows without 'before-quit' (3.1): let it go and keep the setting,
  // so the side screen comes back at the next sign-in.
  const ending = (): void => {
    closing = true
  }
  w.on('query-session-end', ending)
  w.on('session-end', ending)
  // ✕ / Alt+F4 means "not now": switch it off (Settings and the tray can turn it back on).
  w.on('close', (e) => {
    if (closing) return
    e.preventDefault()
    setSideScreen(false)
  })
  w.on('closed', () => {
    if (win === w) win = null
  })
  if (is.dev && process.env['ELECTRON_RENDERER_URL'])
    w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?view=side`)
  else w.loadFile(join(__dirname, '../renderer/index.html'), { query: { view: 'side' } })
  return w
}

function destroy(): void {
  if (!win || win.isDestroyed()) return
  closing = true
  win.destroy()
  closing = false
  win = null
}

/** Shows, moves or removes the window to match the settings and the monitors plugged in. */
function update(): void {
  const d = wanted ? pickDisplay() : null
  const at = d ? `${d.id}:${JSON.stringify(boundsOn(d))}` : ''
  if (at !== where) {
    log(
      'side screen:',
      d
        ? `on display ${d.id} (${d.workArea.width}×${d.workArea.height})`
        : wanted
          ? 'waiting for its monitor'
          : 'off'
    )
    where = at
  }
  if (!d) return destroy()
  if (!win || win.isDestroyed()) {
    win = create(d) // shows itself once its page is ready
    return
  }
  win.setBounds(boundsOn(d))
  if (!win.isVisible()) win.showInactive()
}

/** The tray's switch, ✕ on the window, the hub's commands: saved like any settings change (every window hears). */
export function setSideScreen(on: boolean): void {
  const config = getConfig()
  void saveConfig({ ...config, settings: { ...config.settings, sideScreen: on } })
  broadcast('config:changed', getConfig())
}

/** Runs after every config save. */
export function applySideSettings(settings: FullSettings): void {
  const changed = wanted !== settings.sideScreen
  wanted = settings.sideScreen
  displayId = settings.sideDisplay
  update()
  if (changed) refreshTrayMenu()
}

function displays(): SideDisplay[] {
  const primary = screen.getPrimaryDisplay()
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    label: d.label || `Monitor ${i + 1}`,
    width: d.size.width,
    height: d.size.height,
    primary: d.id === primary.id
  }))
}

/** What a page that doesn't own the config may change in Settings (the side screen's focus timer). */
const PATCHABLE = ['timerPreset', 'timerSound', 'workDuringFocus', 'showTimer'] as const

function patchSettings(raw: unknown): Promise<boolean> {
  if (!raw || typeof raw !== 'object') return Promise.resolve(false)
  const picked: Record<string, unknown> = {}
  for (const key of PATCHABLE) if (key in raw) picked[key] = (raw as Record<string, unknown>)[key]
  const clean: Settings = cleanSettings(picked)
  if (!Object.keys(clean).length) return Promise.resolve(false)
  const config = getConfig()
  const saving = saveConfig({ ...config, settings: { ...config.settings, ...clean } })
  broadcast('config:changed', getConfig())
  return saving.then(
    () => true,
    (err) => {
      log('settings patch failed', String(err))
      return false
    }
  )
}

export function initSide(): void {
  ipcMain.handle('side:displays', (e) => (isNovaSender(e.sender) ? displays() : []))
  ipcMain.handle('settings:patch', (e, patch: unknown) =>
    isNovaSender(e.sender) ? patchSettings(patch) : false
  )
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed'] as const)
    screen.on(ev as 'display-added', update)
  addTrayExtras(() => [
    { label: 'Side screen', type: 'checkbox', checked: wanted, click: () => setSideScreen(!wanted) }
  ])
  app.on('before-quit', () => {
    closing = true
  })
  applySideSettings(withDefaults(getConfig().settings))
}

/** The hub really closed (Nova is quitting): the side screen goes too, so nothing keeps Nova alive. */
export function destroySide(): void {
  destroy()
}
