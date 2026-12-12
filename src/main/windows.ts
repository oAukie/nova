// Nova's windows: the main hub, the mini dock, the Quick bar, the in-game panel and the side screen (3.0). Modules that push live data (media, timer, running
// apps) or only run a helper while someone is looking go through here, so every window is served the same way.
import { BrowserWindow, ipcMain, type WebContents } from 'electron'
import { join } from 'path'
import { watchWindow } from './health'

export type WindowRole = 'main' | 'dock' | 'quick' | 'panel' | 'side'

/**
 * Every Nova page (3.1): the preload bridge only, inside Chromium's sandbox, no Node, isolated from the page. The
 * preload needs nothing but `electron` (contextBridge + ipcRenderer), which a sandboxed preload may use.
 */
export const novaWebPreferences = (extra: Electron.WebPreferences = {}): Electron.WebPreferences => ({
  preload: join(__dirname, '../preload/index.js'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  ...extra
})

const windows = new Map<WindowRole, BrowserWindow>()
/** webContents ids whose page reported itself hidden (minimized, fully covered). */
const pageHidden = new Set<number>()
const watchers = new Set<() => void>()
const reloadHooks = new Set<(webContentsId: number) => void>()

const notify = (): void => {
  for (const w of watchers) w()
}

const live = (w: BrowserWindow | undefined): w is BrowserWindow => !!w && !w.isDestroyed()

export function registerWindow(role: WindowRole, win: BrowserWindow): void {
  windows.set(role, win)
  watchWindow(win, role === 'main' ? 'window' : role)
  const wcId = win.webContents.id
  for (const ev of ['show', 'hide', 'minimize', 'restore'] as const) win.on(ev as 'show', notify)
  // A reload drops the page's subscriptions without unsubscribing.
  win.webContents.on('did-start-loading', () => {
    pageHidden.delete(wcId)
    for (const h of reloadHooks) h(wcId)
    notify()
  })
  win.on('closed', () => {
    if (windows.get(role) === win) windows.delete(role)
    pageHidden.delete(wcId)
    for (const h of reloadHooks) h(wcId)
    notify()
  })
}

export function getWindow(role: WindowRole): BrowserWindow | null {
  const w = windows.get(role)
  return live(w) ? w : null
}

/** IPC guard: only Nova's own pages may call in. */
export function isNovaSender(sender: WebContents): boolean {
  for (const w of windows.values()) if (live(w) && w.webContents === sender) return true
  return false
}

export function senderRole(sender: WebContents): WindowRole | null {
  for (const [role, w] of windows) if (live(w) && w.webContents === sender) return role
  return null
}

/** Send to every Nova window. */
export function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of windows.values()) if (live(w)) w.webContents.send(channel, ...args)
}

/** The window is on screen and its page isn't hidden. */
export function isViewing(w: BrowserWindow): boolean {
  return live(w) && w.isVisible() && !w.isMinimized() && !pageHidden.has(w.webContents.id)
}

export function anyViewing(): boolean {
  return [...windows.values()].some(isViewing)
}

/** Called whenever a window shows/hides/minimizes or a page's visibility changes. Returns an unsubscribe. */
export function onViewersChange(cb: () => void): () => void {
  watchers.add(cb)
  return () => watchers.delete(cb)
}

function setPageVisible(sender: WebContents, visible: boolean): void {
  if (visible) pageHidden.delete(sender.id)
  else pageHidden.add(sender.id)
  notify()
}

/**
 * A live feed `<channel>:update` that pages subscribe to with `<channel>:subscribe` (true/false) and pause with
 * `<channel>:active` (page visibility). Returns `wanted()`: some window that is on screen has subscribed.
 * `onChange` runs whenever that may have changed; `onSubscribe` gets the page that just subscribed.
 */
export function liveFeed(
  channel: string,
  onChange: () => void,
  onSubscribe?: (sender: WebContents) => void
): () => boolean {
  const counts = new Map<number, number>()
  ipcMain.on(`${channel}:subscribe`, (e, on: boolean) => {
    if (!isNovaSender(e.sender)) return
    counts.set(e.sender.id, Math.max(0, (counts.get(e.sender.id) ?? 0) + (on ? 1 : -1)))
    if (on) onSubscribe?.(e.sender)
    onChange()
  })
  ipcMain.on(`${channel}:active`, (e, visible: boolean) => {
    if (!isNovaSender(e.sender)) return
    setPageVisible(e.sender, !!visible)
  })
  reloadHooks.add((id) => {
    counts.delete(id)
  })
  watchers.add(onChange)
  return () =>
    [...windows.values()].some((w) => isViewing(w) && (counts.get(w.webContents.id) ?? 0) > 0)
}

/** Send to every Nova window except the one that caused it (e.g. a config save from the hub reaches the dock). */
export function broadcastOthers(sender: WebContents, channel: string, ...args: unknown[]): void {
  for (const w of windows.values()) if (live(w) && w.webContents !== sender) w.webContents.send(channel, ...args)
}
