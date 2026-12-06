// Per-tile shortcuts (2.3): any tile or launch group can have its own global shortcut (Edit dialog → Shortcut).
// They work from anywhere, even while Nova is hidden in the tray, and in every profile (a shortcut is the tile's own,
// not the layout's). Registered with globalShortcut like the Nova / dock / Quick bar shortcuts; one another app
// already holds is reported back so the Edit dialog can say so.
import { globalShortcut, ipcMain } from 'electron'
import type { LaunchItem } from '@shared/types'
import { allItems } from '@shared/profiles'
import { cleanHotkey } from '@shared/settings'
import { findItem, getConfig } from './store'
import { launchItem } from './launcher'
import { getWindow, isNovaSender } from './windows'
import { showNotification } from './notify'
import { QUIET } from './dev'
import { log } from './log'

/** accelerator → tile id, for the ones that registered. */
const registered = new Map<string, string>()
/** Shortcuts some tile wants that another app already holds. */
let taken: string[] = []

/** Tell the hub a tile was opened somewhere else (shortcut, dock, Quick bar), so its "most used" counts follow. */
export function reportLaunched(id: string, newTarget?: string): void {
  getWindow('main')?.webContents.send('item:launched', { id, newTarget })
}

function failed(name: string, why: string): void {
  if (QUIET) log('tile shortcut failed (quiet):', name, why)
  else showNotification(`Couldn’t open ${name}`, why, true)
}

async function fire(id: string): Promise<void> {
  const item = findItem(id)
  if (!item) return
  log('tile shortcut:', item.name)
  try {
    const r = await launchItem(item)
    if (r.ok) reportLaunched(id, r.newTarget)
    else failed(item.name, r.error ?? '')
  } catch (err) {
    failed(item.name, (err as Error).message)
  }
}

/** Register what the config asks for and drop what it no longer does. Safe to call on every config save. */
export function applyTileHotkeys(reserved: string[]): void {
  const want = new Map<string, LaunchItem>()
  for (const item of allItems(getConfig())) {
    const key = cleanHotkey(item.hotkey)
    // The first tile wins a duplicate; Nova's own shortcuts always win.
    if (key && !want.has(key) && !reserved.includes(key)) want.set(key, item)
  }
  for (const [key, id] of registered) {
    if (want.get(key)?.id === id) continue
    globalShortcut.unregister(key)
    registered.delete(key)
  }
  const nowTaken: string[] = []
  for (const [key, item] of want) {
    if (registered.has(key)) continue
    let ok: boolean
    try {
      ok = globalShortcut.register(key, () => void fire(item.id))
    } catch {
      ok = false
    }
    if (ok) registered.set(key, item.id)
    else nowTaken.push(key)
  }
  if (nowTaken.join() !== taken.join() && nowTaken.length) log('tile shortcuts taken by another app:', nowTaken.join(', '))
  taken = nowTaken
}

export function tileHotkeysTaken(): string[] {
  return taken
}

/**
 * The Edit dialog's shortcut recorder: is this one free? 'ok' (free, or already one of Nova's), 'taken' (another app
 * holds it), 'invalid'. Checking means registering it for a moment and letting go again.
 */
export function testHotkey(accelerator: unknown): 'ok' | 'taken' | 'invalid' {
  const key = cleanHotkey(accelerator)
  if (!key) return 'invalid'
  if (registered.has(key) || globalShortcut.isRegistered(key)) return 'ok'
  try {
    if (!globalShortcut.register(key, () => {})) return 'taken'
    globalShortcut.unregister(key)
    return 'ok'
  } catch {
    return 'invalid'
  }
}

export function initHotkeys(): void {
  ipcMain.handle('hotkey:test', (e, accelerator: unknown) => (isNovaSender(e.sender) ? testHotkey(accelerator) : 'invalid'))
}
