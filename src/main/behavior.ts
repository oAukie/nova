// App-level behavior driven by Settings: global hotkey, tray + close-to-tray, and start at login.
//
// Safety: start at login writes a Windows startup entry (HKCU Run). It is only ever applied by the
// installed app (app.isPackaged). Running from source never touches it, since a dev entry would point
// at the wrong program anyway.
import { app, BrowserWindow, globalShortcut, Menu, nativeImage, Tray } from 'electron'
import type { AppInfo, Settings } from '@shared/types'
import { SOLID_BG, withDefaults, type FullSettings } from '@shared/settings'
import { paths } from './store'
import { setAutoUpdate } from './updater'
import { setMediaSource } from './media'
import trayIcon from '../../resources/tray.png?asset'

let win: BrowserWindow | null = null
let current: FullSettings = withDefaults({})
let tray: Tray | null = null
let registeredHotkey = ''
let hotkeyOk = true
let quitting = false

/** Bring Nova to the front, restoring it from minimized or the tray. */
export function showWindow(): void {
  if (!win || win.isDestroyed()) return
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
  app.quit()
}

function ensureTray(on: boolean): void {
  if (on && !tray) {
    tray = new Tray(nativeImage.createFromPath(trayIcon))
    tray.setToolTip('Nova')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Nova', click: showWindow },
        { type: 'separator' },
        { label: 'Quit Nova', click: quitForReal }
      ])
    )
    tray.on('click', showWindow)
  } else if (!on && tray) {
    tray.destroy()
    tray = null
    // Without a tray there'd be no way back to a hidden window.
    if (win && !win.isDestroyed() && !win.isVisible()) win.show()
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
  win.setBackgroundMaterial(surface === 'glass' ? 'acrylic' : 'none')
  win.setBackgroundColor(surface === 'glass' ? '#00000000' : SOLID_BG)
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
  applyLoginItem(current.startAtLogin)
  setAutoUpdate(current.autoUpdate)
  applySurface(current.surface)
  setMediaSource(current.mediaSource)
}

export function initBehavior(window: BrowserWindow, settings: Settings): void {
  win = window
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  // Close-to-tray: the window's ✕ hides Nova; "Quit Nova" in the tray menu really quits.
  win.on('close', (e) => {
    if (current.closeToTray && !quitting) {
      e.preventDefault()
      win?.hide()
    }
  })
  applySettings(settings)
}

export function appInfo(): AppInfo {
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    hotkey: registeredHotkey,
    hotkeyOk,
    loginItem: app.isPackaged ? app.getLoginItemSettings().openAtLogin : null,
    dataPath: paths.root
  }
}
