// The Quick bar: a small search box that pops up over whatever you're doing (its own shortcut, Settings → Behavior),
// with the hub's search inside: your tiles, apps and games on the PC, math, conversions, commands and reminders. It's
// a third window running the same renderer with ?view=quick (renderer/src/components/QuickBar.tsx).
//
// It opens on the monitor the mouse is on, takes focus (you're about to type), and hides again on Esc, after opening
// something, or as soon as you click anywhere else. The window is made once and kept (hidden), so it opens instantly.
import { app, BrowserWindow, globalShortcut, ipcMain, screen } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { withDefaults, type FullSettings } from '@shared/settings'
import { getConfig } from './store'
import { registerWindow, senderRole } from './windows'
import { QUIET } from './dev'
import { log } from './log'
import icon from '../../resources/icon.png?asset'

const WIDTH = 680
/** Just the search box (the page reports its real height with quick:fit). */
const MIN_HEIGHT = 84
const MAX_HEIGHT = 560
/** Warm the window this long after startup, so the first press is instant too. */
const WARM_MS = 8000

let win: BrowserWindow | null = null
let ready = false
let showWhenReady = false
/** Set once the bar really has focus after a show; a blur before that (Windows sends some) isn't "clicked away". */
let hadFocus = false
let height = MIN_HEIGHT
let hotkey = ''
let hotkeyOk = true
/** The shortcut last asked for in Settings ('' = none). */
let tried = ''
let warmTimer: ReturnType<typeof setTimeout> | undefined

function create(): BrowserWindow {
  const w = new BrowserWindow({
    width: WIDTH,
    height,
    title: 'Nova quick search',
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
  registerWindow('quick', w)
  ready = false
  w.on('ready-to-show', () => {
    ready = true
    if (showWhenReady) show()
  })
  // Clicking anywhere else puts it away (like the Start menu's search).
  w.on('focus', () => {
    hadFocus = true
  })
  w.on('blur', () => {
    if (hadFocus && !w.isDestroyed() && w.isVisible() && !w.webContents.isDevToolsOpened()) w.hide()
  })
  w.on('closed', () => {
    if (win === w) win = null
  })
  if (is.dev && process.env['ELECTRON_RENDERER_URL'])
    w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?view=quick`)
  else w.loadFile(join(__dirname, '../renderer/index.html'), { query: { view: 'quick' } })
  return w
}

/** Centered near the top of the monitor the mouse is on. */
function place(w: BrowserWindow): void {
  // Dev testing while the user plays on the main monitor: never open over it, whatever the mouse does.
  const primary = screen.getPrimaryDisplay()
  const display = QUIET
    ? (screen.getAllDisplays().find((d) => d.id !== primary.id) ?? primary)
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const area = display.workArea
  w.setBounds({
    x: Math.round(area.x + (area.width - WIDTH) / 2),
    y: Math.round(area.y + area.height * 0.18),
    width: WIDTH,
    height
  })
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
  win.webContents.send('quick:shown')
  if (QUIET) {
    // Dev testing while the user is busy: appear without taking focus (tests type through the debug port).
    win.showInactive()
  } else {
    win.show()
    win.focus()
  }
  win.setAlwaysOnTop(true, 'pop-up-menu')
}

export function hideQuick(): void {
  if (win && !win.isDestroyed() && win.isVisible()) win.hide()
}

/** The shortcut: open it, or put it away when it's already open. */
export function toggleQuick(show_?: boolean): void {
  const open = !!win && !win.isDestroyed() && win.isVisible()
  if (show_ === false || (show_ === undefined && open)) hideQuick()
  else show()
}

export function quickHotkeyState(): { quickHotkey: string; quickHotkeyOk: boolean } {
  // The key that was asked for (also when another app has it), so Settings can say so instead of 'Checking…'.
  return { quickHotkey: tried, quickHotkeyOk: hotkeyOk }
}

/** Settings → Behavior: the Quick bar's shortcut. Safe to call on every config save. */
export function applyQuickSettings(settings: FullSettings): void {
  const want = settings.quickHotkey
  if (want === hotkey && hotkeyOk) return
  if (hotkey) globalShortcut.unregister(hotkey)
  hotkey = ''
  hotkeyOk = true
  tried = want
  if (want) {
    try {
      hotkeyOk = globalShortcut.register(want, () => toggleQuick())
    } catch {
      hotkeyOk = false
    }
    if (hotkeyOk) hotkey = want
    else log('quick: shortcut taken', want)
  }
  // Keep a warm window only while there's a shortcut to open it with.
  clearTimeout(warmTimer)
  if (hotkey && !win) warmTimer = setTimeout(() => (win ??= create()), WARM_MS)
}

export function initQuick(): void {
  ipcMain.on('quick:hide', (e) => {
    if (senderRole(e.sender) === 'quick') hideQuick()
  })
  ipcMain.on('quick:fit', (e, h: unknown) => {
    if (senderRole(e.sender) !== 'quick' || !win || win.isDestroyed() || typeof h !== 'number') return
    const next = Math.round(Math.min(Math.max(h, MIN_HEIGHT), MAX_HEIGHT))
    if (next === height) return
    height = next
    const b = win.getBounds()
    win.setBounds({ x: b.x, y: b.y, width: WIDTH, height })
  })
  app.on('will-quit', () => {
    clearTimeout(warmTimer)
    if (hotkey) globalShortcut.unregister(hotkey)
  })
  applyQuickSettings(withDefaults(getConfig().settings))
}

/** The hub really closed (Nova is quitting): the Quick bar goes too, so nothing keeps Nova alive. */
export function destroyQuick(): void {
  clearTimeout(warmTimer)
  if (win && !win.isDestroyed()) win.destroy()
}
