// App-level behavior driven by Settings: global hotkey, tray + close-to-tray, and start at login.
//
// Safety: start at login writes a Windows startup entry (HKCU Run). It is only ever applied by the
// installed app (app.isPackaged). Running from source never touches it, since a dev entry would point
// at the wrong program anyway.
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Tray,
  type MenuItemConstructorOptions
} from 'electron'
import { execFile } from 'child_process'
import type { AppInfo, Settings } from '@shared/types'
import { SOLID_BG, withDefaults, type FullSettings } from '@shared/settings'
import { lookOf } from '@shared/theme'
import { configWritten, getConfig, paths } from './store'
import { switchProfile } from './profiles'
import { setAutoUpdate } from './updater'
import { setMediaSource } from './media'
import { setQuitReason } from './health'
import { timerRunning } from './timer'
import { quickHotkeyState } from './quick'
import { panelHotkeyState, togglePanel } from './panel'
import { shotHotkeyState } from './captures'
import { tileHotkeysTaken } from './hotkeys'
import { isNovaSender } from './windows'
import { FAKE_PAD, FAST_EVENTS, QUIET } from './dev'
import { log } from './log'
import trayIcon from '../../resources/tray.png?asset'

let win: BrowserWindow | null = null
let current: FullSettings = withDefaults({})
let tray: Tray | null = null
let registeredHotkey = ''
let hotkeyOk = true
let quitting = false
/** Windows is signing out / shutting down: never hold the window open then. */
let sessionEnding = false
/** The close-ask was answered with "quit": let the next close through. */
let closeForReal = false
let askFallback: ReturnType<typeof setTimeout> | undefined

/** Bring Nova to the front, restoring it from minimized or the tray. */
export function showWindow(): void {
  if (!win || win.isDestroyed()) return
  if (QUIET) {
    // Dev testing while the user plays: bring it up without taking focus.
    if (win.isMinimized() || !win.isVisible()) win.showInactive()
    return
  }
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

/** Hotkey: if Nova is already in front, put it away; otherwise bring it forward. */
function toggleWindow(): void {
  if (!win || win.isDestroyed()) return
  if (win.isVisible() && !win.isMinimized() && win.isFocused()) {
    if (current.closeToTray) win.hide()
    else win.minimize()
  } else {
    showWindow()
  }
}

function quitForReal(): void {
  quitting = true
  setQuitReason('tray: Quit Nova')
  app.quit()
}

/** Extra tray entries other modules add (the mini dock's and the side screen's switches). */
const trayExtraFns: (() => MenuItemConstructorOptions[])[] = []
const trayExtras = (): MenuItemConstructorOptions[] => trayExtraFns.flatMap((fn) => fn())
let traySignature = ''

export function addTrayExtras(fn: () => MenuItemConstructorOptions[]): void {
  trayExtraFns.push(fn)
  refreshTrayMenu()
}

/** Rebuilds the tray menu when what it shows changed (profiles, the active one, extras). */
export function refreshTrayMenu(): void {
  if (!tray) return
  const config = getConfig()
  const extras = trayExtras()
  const signature = JSON.stringify([
    config.activeProfile,
    config.profiles.map((p) => [p.id, p.name]),
    extras.map((e) => [e.label, e.checked])
  ])
  if (signature === traySignature) return
  traySignature = signature
  const profiles: MenuItemConstructorOptions[] =
    config.profiles.length > 1
      ? [
          {
            label: 'Profile',
            submenu: config.profiles.map((p) => ({
              label: p.name,
              type: 'radio',
              checked: p.id === config.activeProfile,
              click: () => switchProfile(p.id, 'tray')
            }))
          }
        ]
      : []
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Nova', click: showWindow },
      ...profiles,
      ...extras,
      { label: 'In-game panel', click: () => togglePanel(true) },
      { type: 'separator' },
      { label: 'Quit Nova', click: quitForReal }
    ])
  )
}

function ensureTray(on: boolean): void {
  if (on && !tray) {
    tray = new Tray(nativeImage.createFromPath(trayIcon))
    tray.setToolTip('Nova')
    traySignature = ''
    refreshTrayMenu()
    tray.on('click', showWindow)
  } else if (!on && tray) {
    tray.destroy()
    tray = null
    // Without a tray there'd be no way back to a hidden window.
    if (win && !win.isDestroyed() && !win.isVisible()) {
      if (QUIET) win.showInactive()
      else win.show()
    }
  }
}

/** Extra line in the tray icon's tooltip (e.g. the focus timer's time left); null = just "Nova". */
export function setTrayStatus(text: string | null): void {
  tray?.setToolTip(text ? `Nova · ${text}` : 'Nova')
}

function applyHotkey(accelerator: string): void {
  if (accelerator === registeredHotkey && hotkeyOk) return
  if (registeredHotkey) globalShortcut.unregister(registeredHotkey)
  registeredHotkey = ''
  hotkeyOk = true
  if (!accelerator) return
  try {
    hotkeyOk = globalShortcut.register(accelerator, toggleWindow)
  } catch {
    hotkeyOk = false
  }
  if (hotkeyOk) registeredHotkey = accelerator
}

let appliedSurface: FullSettings['surface'] | null = null

/** Settings → Background: swap the window's material live (the window starts with the saved one). */
function applySurface(surface: FullSettings['surface']): void {
  if (!win || win.isDestroyed() || surface === appliedSurface) return
  const first = appliedSurface === null
  appliedSurface = surface
  if (first) return // createWindow already used it
  log('look: window background', surface)
  win.setBackgroundMaterial(surface === 'glass' ? 'acrylic' : 'none')
  win.setBackgroundColor(surface === 'glass' ? '#00000000' : SOLID_BG)
}

/** The background in use: the active profile's theme (2.6), else Settings → Look. */
function surfaceNow(settings: FullSettings): FullSettings['surface'] {
  try {
    return lookOf(getConfig()).surface
  } catch {
    return settings.surface
  }
}

function applyLoginItem(on: boolean): void {
  if (!app.isPackaged) return // never write a startup entry for a dev build
  if (app.getLoginItemSettings().openAtLogin !== on) app.setLoginItemSettings({ openAtLogin: on })
}

/** Apply settings that affect app behavior. Safe to call on every config save. */
export function applySettings(settings: Settings): void {
  current = withDefaults(settings)
  applyHotkey(current.hotkey)
  ensureTray(current.closeToTray)
  refreshTrayMenu()
  applyLoginItem(current.startAtLogin)
  setAutoUpdate(current.autoUpdate)
  applySurface(surfaceNow(current))
  setMediaSource(current.mediaSource)
}

/**
 * Something only works while Nova is running: game events / reminders, the game-time reminder, the gaming profile
 * switch, a profile schedule, or a focus timer that's counting down. Closing the window would quietly stop it.
 */
function backgroundDuties(): string[] {
  const config = getConfig()
  const duties: string[] = []
  if (config.events?.length) duties.push('events')
  if (current.gameLimitMin > 0) duties.push('game-time reminder')
  if (current.gamingProfile) duties.push('gaming profile')
  if (config.profiles.some((p) => p.schedule?.on)) duties.push('schedule')
  if (timerRunning()) duties.push('focus timer')
  return duties
}

export function initBehavior(window: BrowserWindow, settings: Settings): void {
  win = window
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  win.on('query-session-end', () => {
    sessionEnding = true
  })
  win.on('session-end', () => {
    sessionEnding = true
  })
  // Close-to-tray: the window's ✕ hides Nova; "Quit Nova" in the tray menu really quits.
  // Without it, the first close while Nova has background work asks once (2.3): keep it in the tray, or quit.
  win.on('close', (e) => {
    if (quitting || sessionEnding || closeForReal) return
    if (current.closeToTray) {
      e.preventDefault()
      win?.hide()
      return
    }
    if (current.closeAsked) return
    const duties = backgroundDuties()
    if (!duties.length) return
    e.preventDefault()
    log('close: asking about the tray, because of', duties.join(', '))
    if (win?.isMinimized()) win.restore()
    win?.webContents.send('close:ask')
    // A page that can't answer (crashed, still starting) must not trap the window open.
    clearTimeout(askFallback)
    askFallback = setTimeout(() => {
      log('close: the page did not answer, closing')
      closeForReal = true
      win?.close()
    }, 1500)
  })
  ipcMain.on('close:ack', (e) => {
    if (isNovaSender(e.sender)) clearTimeout(askFallback)
  })
  // The page saved the answer in Settings (closeAsked + closeToTray) before sending it here.
  ipcMain.on('close:choice', (e, choice: unknown) => {
    if (!isNovaSender(e.sender) || !win || win.isDestroyed()) return
    clearTimeout(askFallback)
    if (choice === 'tray') {
      ensureTray(true)
      win.hide()
    } else if (choice === 'quit') {
      // Let the answer reach the disk first, so Nova doesn't ask again next time.
      void configWritten().then(() => {
        closeForReal = true
        if (win && !win.isDestroyed()) win.close()
      })
    }
  })
  applySettings(settings)
}

let windowsClock: Promise<boolean | null> | null = null

/**
 * Whether Windows' own short time format (Settings → Time & language) is 24-hour, so the clock's "Auto" can match it
 * (Chromium only knows the language, e.g. en-US = 12-hour). Read once, read-only: `reg query` of sShortTime.
 */
function windows24h(): Promise<boolean | null> {
  windowsClock ??= new Promise((resolve) => {
    execFile(
      'reg',
      ['query', 'HKCU\\Control Panel\\International', '/v', 'sShortTime'],
      { windowsHide: true, timeout: 5000 },
      (err, out) => {
        const format = /sShortTime\s+REG_SZ\s+(.+)/i.exec(String(out ?? ''))?.[1]?.trim()
        // "HH:mm" / "H:mm" = 24-hour, "h:mm tt" = 12-hour (text in quotes is literal, not a pattern).
        resolve(err || !format ? null : /H/.test(format.replace(/'[^']*'/g, '')))
      }
    )
  })
  return windowsClock
}

export async function appInfo(): Promise<AppInfo> {
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    hotkey: registeredHotkey,
    hotkeyOk,
    ...quickHotkeyState(),
    ...shotHotkeyState(),
    ...panelHotkeyState(),
    tileHotkeysTaken: tileHotkeysTaken(),
    loginItem: app.isPackaged ? app.getLoginItemSettings().openAtLogin : null,
    dataPath: paths.root,
    windows24h: await windows24h(),
    ...(FAST_EVENTS ? { fastEvents: true } : {}),
    ...(FAKE_PAD ? { fakePad: true } : {})
  }
}
