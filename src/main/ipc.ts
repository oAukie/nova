// IPC handlers behind window.api (see src/preload/index.ts and NovaApi in src/shared/types.ts).
import { app, BrowserWindow, dialog, ipcMain, shell, type OpenDialogOptions } from 'electron'
import { promises as fs } from 'fs'
import { basename, extname, join } from 'path'
import { applyPendingRestore, exportBackup, readRestoreSource } from './backup'
import type { LaunchResult, PickedPath } from '@shared/types'
import { findItem, getConfig, paths, saveConfig } from './store'
import { appInfo, applySettings } from './behavior'
import { launchItem, revealItem } from './launcher'
import { iconsForPaths, scanStartApps } from './scanners/apps'
import { scanGames } from './scanners/games'
import { fetchFavicon, importImage } from './icons'
import { loadNotes, saveNotes, saveNotesSync } from './notes'
import { checkForUpdates, getUpdateStatus, installUpdate } from './updater'
import { log } from './log'
import { withDefaults } from '@shared/settings'
import { webTarget } from '@shared/search'

const PROGRAM_EXTS = ['.exe', '.lnk', '.bat', '.cmd', '.url', '.appref-ms']

export function registerIpc(): void {
  ipcMain.handle('config:get', () => {
    const c = getConfig()
    log('config sent to UI', c.sections.map((s) => `${s.title}:${s.items.length}`).join(' '))
    return c
  })
  ipcMain.handle('config:save', (_e, next: unknown) => {
    const saved = saveConfig(next)
    applySettings(getConfig().settings) // hotkey / tray / start-at-login follow the settings
    return saved
  })
  ipcMain.handle('app:info', () => appInfo())
  ipcMain.handle('app:open-data-folder', async () => {
    await shell.openPath(paths.root)
  })

  ipcMain.handle('backup:export', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const stamp = new Date().toISOString().slice(0, 10)
    const options = {
      title: 'Back up Nova',
      defaultPath: join(app.getPath('documents'), `Nova backup ${stamp}.novabackup`),
      filters: [{ name: 'Nova backup', extensions: ['novabackup'] }]
    }
    const res = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (res.canceled || !res.filePath) return null
    return exportBackup(res.filePath)
  })
  ipcMain.handle('backup:choose-restore', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: OpenDialogOptions = {
      title: 'Restore Nova from a backup',
      properties: ['openFile'],
      filters: [{ name: 'Nova backup or config.json', extensions: ['novabackup', 'json'] }]
    }
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (res.canceled || !res.filePaths[0]) return null
    return readRestoreSource(res.filePaths[0])
  })
  ipcMain.handle('backup:apply-restore', async () => {
    await applyPendingRestore()
    applySettings(getConfig().settings)
  })

  ipcMain.handle('update:get', () => getUpdateStatus())
  ipcMain.handle('update:check', () => checkForUpdates())
  ipcMain.on('update:install', () => installUpdate())

  ipcMain.handle('item:launch', async (_e, id: string): Promise<LaunchResult> => {
    const item = findItem(id)
    if (!item) return { ok: false, error: 'That tile no longer exists.' }
    try {
      return await launchItem(item)
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  // Search results that aren't pinned. The renderer only names them; main checks they really are a Start
  // menu app or an installed library game before opening anything.
  ipcMain.handle('found:launch', async (_e, kind: unknown, key: unknown): Promise<LaunchResult> => {
    if (typeof key !== 'string' || !key) return { ok: false, error: 'Unknown item.' }
    try {
      if (kind === 'game') {
        const game = (await scanGames()).find((g) => g.key === key)
        if (!game) return { ok: false, error: 'That game isn’t installed anymore.' }
        return await launchItem({ id: 'found', kind: 'game', name: game.name, target: game.target })
      }
      if (kind === 'app') {
        const found = (await scanStartApps()).find((a) => a.appId === key)
        if (!found) return { ok: false, error: 'That app isn’t in the Start menu anymore.' }
        return await launchItem({
          id: 'found',
          kind: found.isGame ? 'game' : 'app',
          name: found.name,
          target: found.appId
        })
      }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
    return { ok: false, error: 'Unknown item.' }
  })

  ipcMain.handle('web:search', async (_e, query: unknown) => {
    if (typeof query !== 'string') return false
    const target = webTarget(query, withDefaults(getConfig().settings).searchEngine)
    if (!target || !/^https?:\/\//i.test(target.url)) return false
    await shell.openExternal(target.url)
    return true
  })

  ipcMain.handle('item:reveal', (_e, id: string) => {
    const item = findItem(id)
    if (item) revealItem(item)
  })

  ipcMain.handle('apps:scan', (_e, force?: boolean) => scanStartApps(!!force))
  ipcMain.handle('games:scan', (_e, force?: boolean) => scanGames(!!force))

  ipcMain.handle(
    'paths:pick',
    async (e, kind: 'folder' | 'file' | 'program'): Promise<PickedPath[]> => {
      const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
      const options: OpenDialogOptions =
        kind === 'folder'
          ? { title: 'Add folders', properties: ['openDirectory', 'multiSelections'] }
          : kind === 'program'
            ? {
                title: 'Add a program',
                properties: ['openFile', 'multiSelections'],
                filters: [{ name: 'Programs', extensions: PROGRAM_EXTS.map((x) => x.slice(1)) }]
              }
            : { title: 'Add files', properties: ['openFile', 'multiSelections'] }
      const res = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      if (res.canceled) return []

      const picked: PickedPath[] = await Promise.all(
        res.filePaths.map(async (p) => {
          const isDirectory = (await fs.stat(p)).isDirectory()
          const ext = extname(p).toLowerCase()
          const name =
            isDirectory || !PROGRAM_EXTS.includes(ext) ? basename(p) : basename(p, extname(p))
          return { path: p, name: name || p, isDirectory }
        })
      )
      // Folders get a styled glyph tile in the renderer; files and programs get their real icon.
      const icons = await iconsForPaths(
        picked.filter((p) => !p.isDirectory).map((p) => p.path)
      ).catch(() => new Map())
      return picked.map((p) => ({ ...p, icon: icons.get(p.path) }))
    }
  )

  ipcMain.handle('image:pick', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: OpenDialogOptions = {
      title: 'Choose an icon image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'ico'] }]
    }
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (res.canceled || !res.filePaths[0]) return null
    return importImage(res.filePaths[0])
  })

  ipcMain.handle('favicon:fetch', (_e, url: string) => fetchFavicon(url))

  ipcMain.handle('notes:get', () => loadNotes())
  ipcMain.handle('notes:save', (_e, data: unknown) => saveNotes(data))
  ipcMain.on('notes:save-sync', (e, data: unknown) => {
    try {
      saveNotesSync(data)
      e.returnValue = true
    } catch {
      e.returnValue = false
    }
  })
}
