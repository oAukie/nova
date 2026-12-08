// The in-game panel (3.0): a tall side panel that slides in over whatever you're playing (its own shortcut, default
// Ctrl+Alt+G) with what helps mid-game: where you left off, the game's dailies and notebook, the next event, the
// focus timer, now playing, the newest screenshot and achievements. With no game running it shows the timer, music,
// to-dos and events. It's a fourth window running the same renderer with ?view=panel (components/GamePanel.tsx).
//
// It sits on the right edge of the monitor the mouse is on, on top of the game, and goes away on Esc, the shortcut
// again, or a click anywhere else; Windows then hands focus back to the game. It works over windowed and borderless
// games. A game in exclusive full screen owns the display, so nothing (Nova included) can draw over it.
import { app, BrowserWindow, globalShortcut, ipcMain, screen } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { LEFT_OFF_MAX, type GameMeta, type PanelState } from '@shared/types'
import { withDefaults, type FullSettings } from '@shared/settings'
import { getConfig, saveConfig } from './store'
import { broadcast, isNovaSender, registerWindow, senderRole } from './windows'
import { currentGame, onCurrentGameChange, setPanelWatching } from './activity'
import { QUIET } from './dev'
import { log } from './log'
import icon from '../../resources/icon.png?asset'

const WIDTH = 400
/** Warm the window this long after startup, so the first press is instant too. */
const WARM_MS = 10_000

let win: BrowserWindow | null = null
let ready = false
let showWhenReady = false
/** Set once the panel really has focus after a show; a blur before that (Windows sends some) isn't "clicked away". */
let hadFocus = false
let hotkey = ''
let hotkeyOk = true
/** The shortcut last asked for in Settings ('' = none). */
let tried = ''
let warmTimer: ReturnType<typeof setTimeout> | undefined

const state = (): PanelState => ({ game: currentGame(), at: Date.now() })

function create(): BrowserWindow {
  const w = new BrowserWindow({
    width: WIDTH,
    height: 720,
    title: 'Nova panel',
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
  w.setAlwaysOnTop(true, 'pop-up-menu')
  registerWindow('panel', w)
  ready = false
  w.on('ready-to-show', () => {
    ready = true
    if (showWhenReady) show()
  })
  w.on('focus', () => {
    hadFocus = true
  })
  // Clicking back into the game puts it away.
  w.on('blur', () => {
    if (hadFocus && !w.isDestroyed() && w.isVisible() && !w.webContents.isDevToolsOpened()) w.hide()
  })
  w.on('show', () => setPanelWatching(true))
  w.on('hide', () => setPanelWatching(false))
  w.on('closed', () => {
    setPanelWatching(false)
    if (win === w) win = null
  })
  if (is.dev && process.env['ELECTRON_RENDERER_URL'])
    w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?view=panel`)
  else w.loadFile(join(__dirname, '../renderer/index.html'), { query: { view: 'panel' } })
  return w
}

/** The full height of the right edge of the monitor the mouse is on. */
function place(w: BrowserWindow): void {
  // Dev testing while the user plays on the main monitor: never open over it, whatever the mouse does.
  const primary = screen.getPrimaryDisplay()
  const display = QUIET
    ? (screen.getAllDisplays().find((d) => d.id !== primary.id) ?? primary)
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const area = display.workArea
  w.setBounds({ x: area.x + area.width - WIDTH, y: area.y, width: WIDTH, height: area.height })
}

function show(): void {
  if (!win || win.isDestroyed()) win = create()
  if (!ready) {
    showWhenReady = true
    return
  }
  showWhenReady = false
  hadFocus = false
  place(win)
  win.webContents.send('panel:state', state(), true)
  if (QUIET) {
    // Dev testing while the user is busy: appear without taking focus (tests drive it through the debug port).
    win.showInactive()
  } else {
    win.show()
    win.focus()
  }
  win.setAlwaysOnTop(true, 'pop-up-menu')
}

export function hidePanel(): void {
  if (win && !win.isDestroyed() && win.isVisible()) win.hide()
}

/** The shortcut, the tray, `--panel`: open it, or put it away when it's already open. */
export function togglePanel(show_?: boolean): void {
  const open = !!win && !win.isDestroyed() && win.isVisible()
  if (show_ === false || (show_ === undefined && open)) hidePanel()
  else show()
}

export function panelHotkeyState(): { panelHotkey: string; panelHotkeyOk: boolean } {
  // The key that was asked for (also when another app has it), so Settings can say so instead of 'Checking…'.
  return { panelHotkey: tried, panelHotkeyOk: hotkeyOk }
}

/** Settings → Behavior: the panel's shortcut. Safe to call on every config save. */
export function applyPanelSettings(settings: FullSettings): void {
  const want = settings.panelHotkey
  if (want === hotkey && hotkeyOk) return
  if (hotkey) globalShortcut.unregister(hotkey)
  hotkey = ''
  hotkeyOk = true
  tried = want
  if (want) {
    try {
      hotkeyOk = globalShortcut.register(want, () => togglePanel())
    } catch {
      hotkeyOk = false
    }
    if (hotkeyOk) hotkey = want
    else log('panel: shortcut taken', want)
  }
  // Keep a warm window only while there's a shortcut to open it with.
  clearTimeout(warmTimer)
  if (hotkey && !win) warmTimer = setTimeout(() => (win ??= create()), WARM_MS)
}

const GAME_KEY = /^(steam|epic|xbox|riot):[\w.!-]{1,200}$/

/** Where you left off, from a window that doesn't own the config (the panel): saved here, then every window hears. */
function saveLeftOff(key: unknown, text: unknown): Promise<boolean> {
  if (typeof key !== 'string' || !GAME_KEY.test(key)) return Promise.resolve(false)
  if (text !== null && typeof text !== 'string') return Promise.resolve(false)
  const clean = (text ?? '').replace(/\s+/g, ' ').trim().slice(0, LEFT_OFF_MAX)
  const config = getConfig()
  const games: Record<string, GameMeta> = { ...config.games }
  const was = games[key]
  if (clean) games[key] = { ...was, leftOff: { text: clean, at: Date.now() } }
  else if (was?.leftOff) {
    const rest: GameMeta = { ...was }
    delete rest.leftOff
    if (Object.keys(rest).length) games[key] = rest
    else delete games[key]
  } else return Promise.resolve(true)
  const saving = saveConfig({ ...config, games })
  broadcast('config:changed', getConfig())
  return saving.then(
    () => true,
    (err) => {
      log('panel: left-off save failed', String(err))
      return false
    }
  )
}

export function initPanel(): void {
  ipcMain.on('panel:hide', (e) => {
    if (senderRole(e.sender) === 'panel') hidePanel()
  })
  ipcMain.on('panel:toggle', (e) => {
    if (isNovaSender(e.sender)) togglePanel()
  })
  ipcMain.handle('panel:state', (e) => (senderRole(e.sender) === 'panel' ? state() : null))
  ipcMain.handle('games:left-off', (e, key: unknown, text: unknown) =>
    isNovaSender(e.sender) ? saveLeftOff(key, text) : false
  )
  // A game started or closed while the panel is open.
  onCurrentGameChange(() => {
    if (win && !win.isDestroyed() && win.isVisible())
      win.webContents.send('panel:state', state(), false)
  })
  app.on('will-quit', () => {
    clearTimeout(warmTimer)
    if (hotkey) globalShortcut.unregister(hotkey)
  })
  applyPanelSettings(withDefaults(getConfig().settings))
}

/** The hub really closed (Nova is quitting): the panel goes too, so nothing keeps Nova alive. */
export function destroyPanel(): void {
  clearTimeout(warmTimer)
  if (win && !win.isDestroyed()) win.destroy()
}
