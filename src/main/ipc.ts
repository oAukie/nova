// IPC handlers behind window.api (see src/preload/index.ts and NovaApi in src/shared/types.ts).
import { app, BrowserWindow, dialog, ipcMain, nativeImage, shell, type OpenDialogOptions } from 'electron'
import { promises as fs } from 'fs'
import { basename, extname, join } from 'path'
import { applyPendingRestore, exportBackup, readRestoreSource } from './backup'
import type { HubCommand, LaunchResult, PickedPath, ThemeExport, ThemeImport } from '@shared/types'
import { findItem, getConfig, paths, saveConfig } from './store'
import { appInfo, showWindow } from './behavior'
import { launchItem, revealItem } from './launcher'
import { iconsForPaths, scanStartApps } from './scanners/apps'
import { scanGames } from './scanners/games'
import { fetchFavicon, importBackground, importBackgroundData, importImage, MAX_BACKGROUND } from './icons'
import { steamPlaytime, steamWideArt } from './scanners/steam'
import { achievementDetail, scanAchievements } from './scanners/achievements'
import { epicWideArt } from './scanners/epic'
import { switchProfile } from './profiles'
import { broadcastOthers, getWindow, isNovaSender, senderRole } from './windows'
import { reportLaunched } from './hotkeys'
import { hideQuick } from './quick'
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { addToNotes, loadNotes, saveNotes, saveNotesSync } from './notes'
import { checkForUpdates, getUpdateStatus, installUpdate } from './updater'
import { log } from './log'
import { DRY_LAUNCH } from './dev'
import { listBrowsers } from './browsers'
import { cleanColors, cleanTheme, withDefaults } from '@shared/settings'
import { paletteFrom } from '@shared/palette'
import { readThemeFile, THEME_FILE_MAX, themeFileOf } from '@shared/theme'
import { randomUUID } from 'crypto'
import { webTarget } from '@shared/search'

const PROGRAM_EXTS = ['.exe', '.lnk', '.bat', '.cmd', '.url', '.appref-ms']
const FOCUS_PRESETS = ['25/5', '50/10', '90/15']

/** A name usable as a file name (no control characters or <>:"/\|?*), else `fallback`. */
function fileSafe(name: string, fallback: string): string {
  return (
    [...name]
      .filter((ch) => ch.charCodeAt(0) >= 32 && !'<>:"/\\|?*'.includes(ch))
      .join('')
      .trim()
      .replace(/\.+$/, '')
      .slice(0, 80) || fallback
  )
}

/** Only well-formed commands reach the hub. */
function cleanCommand(raw: unknown): HubCommand | null {
  const c = raw as Partial<HubCommand> | null
  switch (c?.type) {
    case 'settings':
    case 'storage':
    case 'edit':
    case 'screen-time':
    case 'shortcuts':
      return { type: c.type }
    case 'work-mode':
    case 'clock-seconds':
      return { type: c.type, on: !!(c as { on?: unknown }).on }
    case 'focus': {
      const preset = (c as { preset?: unknown }).preset
      return typeof preset === 'string' && FOCUS_PRESETS.includes(preset)
        ? { type: 'focus', preset: preset as '25/5' }
        : null
    }
    case 'copy-shot':
      return { type: 'copy-shot' }
    case 'recap': {
      const p = (c as { period?: Record<string, unknown> }).period
      const int = (v: unknown, lo: number, hi: number): v is number =>
        typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
      if (p?.kind === 'week' && int(p.back, 0, 60)) return { type: 'recap', period: { kind: 'week', back: p.back } }
      if (p?.kind === 'year' && int(p.year, 2000, 2200))
        return { type: 'recap', period: { kind: 'year', year: p.year } }
      if (p?.kind === 'month' && (p.month === undefined || int(p.month, 1, 12)) && (p.year === undefined || int(p.year, 2000, 2200)))
        return {
          type: 'recap',
          period: {
            kind: 'month',
            ...(p.month !== undefined ? { month: p.month as number } : {}),
            ...(p.year !== undefined ? { year: p.year as number } : {})
          }
        }
      return null
    }
    default:
      return null
  }
}

/**
 * The current desktop wallpaper file: the path Windows keeps in HKCU\Control Panel\Desktop (read-only query), else
 * Windows' own copy (TranscodedWallpaper). Null for a plain color background.
 */
function desktopWallpaper(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper'],
      { windowsHide: true },
      (err, out) => {
        const fromReg = err ? '' : (/WallPaper\s+REG_SZ\s+(.+)/i.exec(out)?.[1] ?? '').trim()
        const transcoded = join(
          app.getPath('appData'),
          'Microsoft',
          'Windows',
          'Themes',
          'TranscodedWallpaper'
        )
        resolve(
          fromReg && existsSync(fromReg) ? fromReg : existsSync(transcoded) ? transcoded : null
        )
      }
    )
  })
}

export function registerIpc(): void {
  ipcMain.handle('config:get', () => {
    const c = getConfig()
    log('config sent to UI', c.sections.map((s) => `${s.title}:${s.items.length}`).join(' '))
    return c
  })
  // Follow-ups (settings, running apps, timer, old pictures) run as config save hooks (see index.ts).
  ipcMain.handle('config:save', async (e, next: unknown) => {
    if (!isNovaSender(e.sender)) return
    const saving = saveConfig(next) // updates main's copy right away
    broadcastOthers(e.sender, 'config:changed', getConfig()) // e.g. the dock follows the hub's changes
    await saving
  })
  ipcMain.handle('profile:switch', (e, id: unknown) => {
    if (isNovaSender(e.sender) && typeof id === 'string') switchProfile(id, 'picked in Nova')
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
    await applyPendingRestore() // saveConfig runs the save hooks (settings, tracking, …)
  })

  ipcMain.handle('update:get', () => getUpdateStatus())
  ipcMain.handle('update:check', () => checkForUpdates())
  ipcMain.on('update:install', () => installUpdate())

  ipcMain.handle('item:launch', async (e, id: string): Promise<LaunchResult> => {
    const item = findItem(id)
    if (!item) return { ok: false, error: 'That tile no longer exists.' }
    try {
      const r = await launchItem(item)
      // The hub counts its own launches; one from the dock or the Quick bar is passed on so "most used" follows.
      if (r.ok && senderRole(e.sender) !== 'main') reportLaunched(item.id, r.newTarget)
      return r
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  // The Quick bar (or a jump list entry) asks the hub for something: bring it forward and pass the command on.
  ipcMain.on('hub:command', (e, raw: unknown) => {
    const command = isNovaSender(e.sender) ? cleanCommand(raw) : null
    const main = getWindow('main')
    if (!command || !main) return
    // A focus round, Work Mode or the clock's seconds only change settings (the Quick bar says so itself); the others
    // open something in the hub, so the bar steps aside for it.
    if (command.type !== 'focus' && command.type !== 'work-mode' && command.type !== 'clock-seconds') {
      if (senderRole(e.sender) === 'quick') hideQuick()
      showWindow()
    }
    main.webContents.send('hub:command', command)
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
  // 2.6: installed browsers for "Open in" (ids, names, icons; never the exe paths).
  ipcMain.handle('browsers:list', (e) => (isNovaSender(e.sender) ? listBrowsers() : []))

  // Settings → Background → Image.
  ipcMain.handle('background:pick', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: OpenDialogOptions = {
      title: 'Choose a background picture',
      properties: ['openFile'],
      filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]
    }
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (res.canceled || !res.filePaths[0]) return null
    return importBackground(res.filePaths[0]).catch(() => null)
  })
  // Themes (2.6): a .novatheme file where the user picks. DRY_LAUNCH: no dialogs; export writes into the data folder
  // and import reads theme-import.novatheme from there.
  ipcMain.handle('theme:export', async (e, raw: unknown, withPicture: unknown): Promise<ThemeExport> => {
    const win = isNovaSender(e.sender) ? BrowserWindow.fromWebContents(e.sender) : null
    const theme = cleanTheme(raw)
    if (!win || !theme) return { ok: false, error: 'That theme can’t be exported.' }
    let picture: string | undefined
    if (withPicture === true && theme.backgroundImage) {
      const data = await fs.readFile(join(paths.icons, theme.backgroundImage)).catch(() => null)
      if (data && data.length <= MAX_BACKGROUND) picture = data.toString('base64')
    }
    const base = `${fileSafe(theme.name, 'Nova theme')}.novatheme`
    let target: string | undefined
    if (DRY_LAUNCH) target = join(paths.root, base)
    else {
      const res = await dialog.showSaveDialog(win, {
        title: 'Export theme',
        defaultPath: join(app.getPath('documents'), base),
        filters: [{ name: 'Nova theme', extensions: ['novatheme'] }]
      })
      target = res.canceled ? undefined : res.filePath
    }
    if (!target) return { ok: false }
    await fs.writeFile(target, JSON.stringify(themeFileOf(theme, picture), null, 1), 'utf8')
    log('theme: exported', theme.name, picture ? '(with its picture)' : '', DRY_LAUNCH ? target : '')
    return { ok: true, name: basename(target) }
  })
  ipcMain.handle('theme:import', async (e): Promise<ThemeImport> => {
    const win = isNovaSender(e.sender) ? BrowserWindow.fromWebContents(e.sender) : null
    if (!win) return { ok: false }
    let file: string | undefined
    if (DRY_LAUNCH) file = join(paths.root, 'theme-import.novatheme')
    else {
      const res = await dialog.showOpenDialog(win, {
        title: 'Import a theme',
        properties: ['openFile'],
        filters: [{ name: 'Nova theme', extensions: ['novatheme'] }]
      })
      file = res.canceled ? undefined : res.filePaths[0]
    }
    if (!file) return { ok: false }
    const stat = await fs.stat(file).catch(() => null)
    if (!stat?.isFile()) return { ok: false, error: 'That file couldn’t be read.' }
    if (stat.size > THEME_FILE_MAX) return { ok: false, error: 'That file is too big to be a Nova theme.' }
    let parsed: unknown
    try {
      parsed = JSON.parse((await fs.readFile(file, 'utf8')).trimStart())
    } catch {
      parsed = null
    }
    const read = readThemeFile(parsed, `theme-${randomUUID().slice(0, 8)}`)
    if (!read) return { ok: false, error: 'That isn’t a Nova theme file.' }
    if (read.picture) {
      const name = await importBackgroundData(Buffer.from(read.picture, 'base64')).catch(() => null)
      if (!name) return { ok: false, error: 'The picture in that theme isn’t one Nova can use.' }
      read.theme.backgroundImage = name
    }
    log('theme: imported', read.theme.name, read.picture ? '(with a picture)' : '')
    return { ok: true, theme: read.theme }
  })
  // Adaptive accent (2.6): colors from a game cover (plain file names in the icons folder only; cached per file),
  // and the hub's choice passed on to the dock and the Quick bar.
  const palettes = new Map<string, [string, string] | null>()
  ipcMain.handle('art:palette', (e, file: unknown) => {
    if (!isNovaSender(e.sender) || typeof file !== 'string' || !/^[\w.-]{1,160}$/.test(file) || file.startsWith('.'))
      return null
    if (palettes.has(file)) return palettes.get(file) ?? null
    let colors: [string, string] | null = null
    try {
      const img = nativeImage.createFromPath(join(paths.icons, file))
      if (!img.isEmpty())
        colors = paletteFrom(img.resize({ width: 32, height: 32, quality: 'good' }).toBitmap(), 'bgra')
    } catch {
      colors = null
    }
    if (palettes.size >= 300) palettes.clear()
    palettes.set(file, colors)
    return colors
  })
  let adaptive: [string, string] | null = null
  ipcMain.on('look:accent', (e, raw: unknown) => {
    if (senderRole(e.sender) !== 'main') return
    const next = cleanColors(raw) ?? null
    if (next?.join() === adaptive?.join()) return
    adaptive = next
    broadcastOthers(e.sender, 'look:accent', adaptive)
  })
  ipcMain.handle('look:get-accent', (e) => (isNovaSender(e.sender) ? adaptive : null))

  ipcMain.handle('background:wallpaper', async () => {
    const file = await desktopWallpaper()
    return file ? importBackground(file).catch(() => null) : null
  })

  // Steam playtime (fresh) and wide art for the game spotlight (copied/downloaded on demand).
  ipcMain.handle('games:stats', () => steamPlaytime().catch(() => ({})))
  ipcMain.handle('games:art', async (_e, key: unknown) => {
    if (typeof key !== 'string') return null
    const steam = /^steam:(\d+)$/.exec(key)
    if (steam) return steamWideArt(steam[1]).catch(() => null)
    const epic = /^epic:([\w.-]+)$/.exec(key)
    if (epic) return epicWideArt(epic[1]).catch(() => null)
    // Others: whatever wide art the library entry carries.
    const g = (await scanGames()).find((x) => x.key === key)
    return g?.hero ? { hero: g.hero, logo: g.logo } : null
  })

  // Steam achievement progress (read from Steam's local stats files).
  ipcMain.handle('games:achievements', (e) => (isNovaSender(e.sender) ? scanAchievements().catch(() => ({})) : {}))
  ipcMain.handle('games:achievement-detail', (e, key: unknown) =>
    isNovaSender(e.sender) && typeof key === 'string' ? achievementDetail(key).catch(() => null) : null
  )

  ipcMain.handle('notes:get', () => loadNotes())
  ipcMain.handle('notes:save', (_e, data: unknown) => saveNotes(data))
  ipcMain.handle('notes:add-todo', (e, text: unknown) => (isNovaSender(e.sender) ? addToNotes('todo', text) : undefined))
  ipcMain.handle('notes:append', (e, text: unknown) => (isNovaSender(e.sender) ? addToNotes('note', text) : undefined))
  ipcMain.on('notes:save-sync', (e, data: unknown) => {
    try {
      saveNotesSync(data)
      e.returnValue = true
    } catch {
      e.returnValue = false
    }
  })
}
