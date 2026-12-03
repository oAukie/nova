// The mini dock: a small always-on-top bar with favorite tiles, now playing and the focus timer. It's a second
// window running the same renderer with ?view=dock (renderer/src/components/Dock.tsx).
//
// It never takes focus when it appears, remembers where it was dragged (dock-state.json), and hides itself while
// a full-screen game or video is in front ON ITS OWN MONITOR (activity.ts reports which monitor).
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, screen, type Rectangle } from 'electron'
import { join } from 'path'
import { readFileSync, renameSync, writeFileSync } from 'fs'
import { is } from '@electron-toolkit/utils'
import { withDefaults, type FullSettings } from '@shared/settings'
import { allItems } from '@shared/profiles'
import { getConfig, paths, saveConfig } from './store'
import { broadcast, getWindow, isNovaSender, registerWindow, senderRole } from './windows'
import { getFullscreen, onFullscreenChange, setDockWatching, type Fullscreen } from './activity'
import { refreshTrayMenu, setTrayExtras, showWindow } from './behavior'
import { log } from './log'
import icon from '../../resources/icon.png?asset'

/** Window height: the 56px bar plus room for its shadow. */
const HEIGHT = 72
const MIN_WIDTH = 120
const MAX_WIDTH = 1400

interface DockState {
  open: boolean
  /** Centre-bottom anchor of the bar in screen DIPs (the width changes with its contents). */
  cx?: number
  y?: number
}

let dock: BrowserWindow | null = null
/** The dock's page has painted (it shows itself then). */
let ready = false
let wanted = false
/** Opened by "Show the dock when Nova is minimized" (so restoring Nova closes it again). */
let autoShown = false
let state: DockState = { open: false }
let width = 320
let hotkey = ''
let quitting = false
let saveTimer: ReturnType<typeof setTimeout> | undefined

const stateFile = (): string => join(paths.root, 'dock-state.json')

function loadState(): void {
  try {
    const raw = JSON.parse(readFileSync(stateFile(), 'utf8')) as Partial<DockState>
    state = {
      open: raw.open === true,
      ...(Number.isFinite(raw.cx) && Number.isFinite(raw.y) ? { cx: raw.cx, y: raw.y } : {})
    }
  } catch {
    state = { open: false }
  }
}

function saveState(): void {
  try {
    const tmp = `${stateFile()}.tmp`
    writeFileSync(tmp, JSON.stringify(state), 'utf8')
    renameSync(tmp, stateFile())
  } catch (err) {
    log('dock: state not saved', String(err))
  }
}

/** Where the bar goes for a given width: the saved spot if it's still on a screen, else bottom-centre. */
function boundsFor(w: number): Rectangle {
  const saved = state.cx !== undefined && state.y !== undefined ? { x: state.cx, y: state.y } : null
  const onScreen = saved && screen.getAllDisplays().some((d) => contains(d.workArea, saved))
  let cx: number
  let y: number
  if (saved && onScreen) {
    cx = saved.x
    y = saved.y
  } else {
    // The monitor Nova's window is on (else the primary), a little above the taskbar.
    const main = getWindow('main')
    const display = main ? screen.getDisplayMatching(main.getBounds()) : screen.getPrimaryDisplay()
    cx = display.workArea.x + display.workArea.width / 2
    y = display.workArea.y + display.workArea.height - HEIGHT - 12
  }
  const area = screen.getDisplayNearestPoint({ x: Math.round(cx), y: Math.round(y) }).workArea
  const width = Math.min(w, area.width)
  const x = Math.round(Math.min(Math.max(cx - width / 2, area.x), area.x + area.width - width))
  return { x, y: Math.round(Math.min(Math.max(y, area.y), area.y + area.height - HEIGHT)), width, height: HEIGHT }
}

const contains = (r: Rectangle, p: { x: number; y: number }): boolean =>
  p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height

/** A full-screen window (a game, a video) is on top of the dock's monitor. */
function coveredByFullscreen(fs: Fullscreen): boolean {
  if (!fs.on || !dock || dock.isDestroyed()) return false
  const mine = screen.getDisplayMatching(dock.getBounds()).id
  return fs.monitors.some((m) => screen.getDisplayNearestPoint(screen.screenToDipPoint(m)).id === mine)
}

function create(): BrowserWindow {
  const win = new BrowserWindow({
    ...boundsFor(width),
    title: 'Nova dock',
    icon,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  keepOnTop(win)
  registerWindow('dock', win)
  ready = false
  win.on('ready-to-show', () => {
    ready = true
    apply()
  })
  win.on('moved', () => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      if (win.isDestroyed()) return
      const b = win.getBounds()
      state = { ...state, cx: b.x + b.width / 2, y: b.y }
      saveState()
    }, 400)
  })
  win.on('closed', () => {
    if (dock === win) dock = null
    // Closed from its system menu (Alt+F4): treat it as "hide the dock".
    if (!quitting && wanted) setWanted(false)
  })
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?view=dock`)
  else win.loadFile(join(__dirname, '../renderer/index.html'), { query: { view: 'dock' } })
  return win
}

/**
 * Always on top. Not Electron's default level ("floating"): on Windows that slots the window in right behind the
 * taskbar, and on Windows 11 that quietly drops "topmost", so other windows covered the dock.
 */
function keepOnTop(win: BrowserWindow): void {
  win.setAlwaysOnTop(true, 'pop-up-menu')
}

/** Make the window match `wanted` and the full-screen state. */
function apply(): void {
  if (!wanted) {
    if (dock && !dock.isDestroyed() && dock.isVisible()) dock.hide()
    setDockWatching(false)
    return
  }
  if (!dock || dock.isDestroyed()) {
    dock = create() // shows itself on ready-to-show
    setDockWatching(true)
    return
  }
  setDockWatching(true)
  if (!ready) return
  if (coveredByFullscreen(getFullscreen())) {
    if (dock.isVisible()) {
      dock.hide()
      log('dock: hidden while something is full screen on its monitor')
    }
  } else if (!dock.isVisible()) {
    dock.showInactive() // never takes focus
    keepOnTop(dock)
  }
}

function setWanted(on: boolean, auto = false): void {
  wanted = on
  autoShown = on && auto
  if (!auto) {
    state = { ...state, open: on }
    saveState()
  }
  apply()
  broadcast('dock:open', wanted)
  refreshTrayMenu()
}

/** Show (true), hide (false) or toggle (undefined) the dock. */
export function toggleDock(show?: boolean): void {
  setWanted(show ?? !wanted)
}

/** Settings → Behavior: the dock's shortcut. */
export function applyDockSettings(settings: FullSettings): void {
  if (settings.dockHotkey === hotkey) return
  if (hotkey) globalShortcut.unregister(hotkey)
  hotkey = ''
  if (!settings.dockHotkey) return
  try {
    if (globalShortcut.register(settings.dockHotkey, () => toggleDock())) hotkey = settings.dockHotkey
    else log('dock: shortcut taken', settings.dockHotkey)
  } catch {
    log('dock: shortcut refused', settings.dockHotkey)
  }
}

function dockMenu(id: unknown): void {
  if (!dock || dock.isDestroyed()) return
  const config = getConfig()
  const s = withDefaults(config.settings)
  const item = typeof id === 'string' ? allItems(config).find((i) => i.id === id) : undefined
  const pinned = !!item && s.dockItems.includes(item.id)
  const setItems = (ids: string[]): void => {
    saveConfig({ ...config, settings: { ...config.settings, dockItems: ids } }).catch(() => {})
    broadcast('config:changed', getConfig())
  }
  Menu.buildFromTemplate([
    ...(item
      ? [
          pinned
            ? { label: `Remove ${item.name} from the dock`, click: () => setItems(s.dockItems.filter((x) => x !== item.id)) }
            : { label: `Keep ${item.name} in the dock`, click: () => setItems([...s.dockItems, item.id].slice(0, 12)) },
          { type: 'separator' as const }
        ]
      : []),
    { label: 'Open Nova', click: showWindow },
    { label: 'Hide the dock', click: () => toggleDock(false) }
  ]).popup({ window: dock })
}

export function initDock(main: BrowserWindow): void {
  loadState()
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => {
    clearTimeout(saveTimer)
    if (hotkey) globalShortcut.unregister(hotkey)
  })
  // The dock belongs to the hub: when the hub really closes, so does the dock (so Nova can quit).
  main.on('closed', () => {
    quitting = true
    if (dock && !dock.isDestroyed()) dock.destroy()
  })

  // "Show the dock when Nova is minimized" (or hidden to the tray); restoring Nova puts it away again.
  const away = (): void => {
    if (withDefaults(getConfig().settings).dockWhenMinimized && !wanted && !quitting) setWanted(true, true)
  }
  const back = (): void => {
    if (autoShown && main.isVisible() && !main.isMinimized()) setWanted(false, true)
  }
  main.on('minimize', away)
  main.on('hide', away)
  main.on('restore', back)
  main.on('show', back)

  onFullscreenChange(() => apply())
  screen.on('display-removed', () => {
    if (dock && !dock.isDestroyed()) dock.setBounds(boundsFor(dock.getBounds().width))
  })

  ipcMain.on('dock:toggle', (e, show: unknown) => {
    if (isNovaSender(e.sender)) toggleDock(typeof show === 'boolean' ? show : undefined)
  })
  ipcMain.handle('dock:get', (e) => (isNovaSender(e.sender) ? wanted : false))
  ipcMain.on('dock:fit', (e, w: unknown) => {
    if (senderRole(e.sender) !== 'dock' || !dock || dock.isDestroyed() || typeof w !== 'number') return
    const next = Math.round(Math.min(Math.max(w, MIN_WIDTH), MAX_WIDTH))
    if (next === width && dock.getBounds().width === next) return
    width = next
    const b = dock.getBounds()
    const cx = b.x + b.width / 2
    const area = screen.getDisplayMatching(b).workArea
    const x = Math.round(Math.min(Math.max(cx - next / 2, area.x), area.x + area.width - next))
    dock.setBounds({ x, y: b.y, width: next, height: HEIGHT })
  })
  ipcMain.on('dock:menu', (e, id: unknown) => {
    if (senderRole(e.sender) === 'dock') dockMenu(id)
  })
  ipcMain.on('main:show', (e) => {
    if (isNovaSender(e.sender)) showWindow()
  })

  setTrayExtras(() => [{ label: 'Mini dock', type: 'checkbox', checked: wanted, click: () => toggleDock() }])
  applyDockSettings(withDefaults(getConfig().settings))
  if (state.open) setWanted(true)
}
