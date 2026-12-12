// IPC handlers behind window.api (see src/preload/index.ts and NovaApi in src/shared/types.ts).
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type OpenDialogOptions
} from 'electron'
import { promises as fs } from 'fs'
import { basename, extname, join } from 'path'
import { applyPendingRestore, exportBackup, readRestoreSource } from './backup'
import type { LaunchResult, PickedPath, ThemeExport, ThemeImport } from '@shared/types'
import { findItem, getConfig, paths, saveConfig } from './store'
import { appInfo, showWindow } from './behavior'
import { launchItem, openWebAddress, revealItem } from './launcher'
import { iconsForPaths, scanStartApps } from './scanners/apps'
import { scanGames } from './scanners/games'
import {
  fetchFavicon,
  importBackground,
  importBackgroundData,
  importImage,
  MAX_BACKGROUND
} from './icons'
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
import { DEMO } from './demo'
import { listBrowsers } from './browsers'
import { cleanColors, cleanTheme, withDefaults } from '@shared/settings'
import { paletteFrom } from '@shared/palette'
import { readThemeFile, THEME_FILE_MAX, themeFileOf } from '@shared/theme'
import { randomUUID } from 'crypto'
import { webTarget } from '@shared/search'
import { matchSearchShortcut } from '@shared/searchKeys'
import { cleanCommand } from '@shared/commands'

const PROGRAM_EXTS = ['.exe', '.lnk', '.bat', '.cmd', '.url', '.appref-ms']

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

/** Channels a page that isn't one of Nova's windows tried (logged once each). */
const refused = new Set<string>()
function refuse(channel: string): void {
  if (refused.has(channel)) return
  refused.add(channel)
  log('ipc: refused', channel, 'from a page that isn’t Nova')
}

type Invoke = (e: IpcMainInvokeEvent, ...args: never[]) => unknown
type Message = (e: IpcMainEvent, ...args: never[]) => void

/** 3.1: every channel answers Nova's own windows only (web panel guests and any other page get nothing). */
function handle(channel: string, fn: Invoke): void {
  ipcMain.handle(channel, (e, ...args: unknown[]) => {
    if (!isNovaSender(e.sender)) return refuse(channel)
    return (fn as (e: IpcMainInvokeEvent, ...a: unknown[]) => unknown)(e, ...args)
  })
}
function on(channel: string, fn: Message): void {
  ipcMain.on(channel, (e, ...args: unknown[]) => {
    if (!isNovaSender(e.sender)) {
      e.returnValue = false // a sendSync caller must never hang
      return refuse(channel)
    }
    ;(fn as (e: IpcMainEvent, ...a: unknown[]) => void)(e, ...args)
  })
}

export function registerIpc(): void {
  handle('config:get', () => {
    const c = getConfig()
    log('config sent to UI', c.sections.map((s) => `${s.title}:${s.items.length}`).join(' '))
    return c
  })
  // Follow-ups (settings, running apps, timer, old pictures) run as config save hooks (see index.ts).
  handle('config:save', async (e, next: unknown) => {
    if (!isNovaSender(e.sender)) return
    const saving = saveConfig(next) // updates main's copy right away
    broadcastOthers(e.sender, 'config:changed', getConfig()) // e.g. the dock follows the hub's changes
    await saving
  })
  handle('profile:switch', (e, id: unknown) => {
    if (isNovaSender(e.sender) && typeof id === 'string') switchProfile(id, 'picked in Nova')
  })
  handle('app:info', () => appInfo())
  handle('app:open-data-folder', async () => {
    await shell.openPath(paths.root)
  })

  handle('backup:export', async (e) => {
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
  handle('backup:choose-restore', async (e) => {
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
  handle('backup:apply-restore', async () => {
    await applyPendingRestore() // saveConfig runs the save hooks (settings, tracking, …)
  })

  handle('update:get', () => getUpdateStatus())
  handle('update:check', () => checkForUpdates())
  on('update:install', () => installUpdate())

  handle('item:launch', async (e, id: string): Promise<LaunchResult> => {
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
  on('hub:command', (e, raw: unknown) => {
    const command = isNovaSender(e.sender) ? cleanCommand(raw) : null
    const main = getWindow('main')
    if (!command || !main) return
    // A focus round, Work Mode or the clock's seconds only change settings (the Quick bar says so itself); the others
    // open something in the hub, so the bar steps aside for it.
    if (
      command.type !== 'focus' &&
      command.type !== 'work-mode' &&
      command.type !== 'clock-seconds' &&
      command.type !== 'side'
    ) {
      if (senderRole(e.sender) === 'quick') hideQuick()
      showWindow()
    }
    main.webContents.send('hub:command', command)
  })

  // Search results that aren't pinned. The renderer only names them; main checks they really are a Start
  // menu app or an installed library game before opening anything.
  handle('found:launch', async (_e, kind: unknown, key: unknown): Promise<LaunchResult> => {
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

  handle('web:search', async (e, query: unknown) => {
    if (!isNovaSender(e.sender) || typeof query !== 'string') return false
    const target = webTarget(query, withDefaults(getConfig().settings).searchEngine)
    if (!target || !/^https?:\/\//i.test(target.url)) return false
    if (DRY_LAUNCH) {
      log('launch (dry): web search', target.url)
      return true
    }
    await shell.openExternal(target.url)
    return true
  })

  // 3.0: "yt lofi" → the shortcut's site. Main matches the text against its own settings, so the page can't send an
  // address of its own.
  handle('web:shortcut', async (e, query: unknown) => {
    if (!isNovaSender(e.sender) || typeof query !== 'string' || query.length > 400) return false
    const m = matchSearchShortcut(query, withDefaults(getConfig().settings).searchShortcuts)
    if (!m) return false
    const r = await openWebAddress(m.url, m.shortcut.name)
    return r.ok
  })

  handle('item:reveal', (_e, id: string) => {
    const item = findItem(id)
    if (item) revealItem(item)
  })

  handle('apps:scan', (_e, force?: boolean) => scanStartApps(!!force))
  handle('games:scan', (_e, force?: boolean) => scanGames(!!force))

  handle(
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

  handle('image:pick', async (e) => {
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
    const name = await importImage(res.filePaths[0]).catch(() => null)
    if (!name) {
      log('image: refused a picture (too big or not a picture)')
      const box = {
        type: 'info' as const,
        title: 'Nova',
        message: 'That picture can’t be used.',
        detail: 'Pick a PNG, JPG, WebP, GIF, ICO or SVG file under 10 MB.'
      }
      if (win) await dialog.showMessageBox(win, box)
      else await dialog.showMessageBox(box)
    }
    return name
  })

  handle('favicon:fetch', (_e, url: string) => fetchFavicon(url))
  // 2.6: installed browsers for "Open in" (ids, names, icons; never the exe paths).
  handle('browsers:list', (e) => (isNovaSender(e.sender) ? listBrowsers() : []))

  // Settings → Background → Image.
  handle('background:pick', async (e) => {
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
  handle(
    'theme:export',
    async (e, raw: unknown, withPicture: unknown): Promise<ThemeExport> => {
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
      log(
        'theme: exported',
        theme.name,
        picture ? '(with its picture)' : '',
        DRY_LAUNCH ? target : ''
      )
      return { ok: true, name: basename(target) }
    }
  )
  handle('theme:import', async (e): Promise<ThemeImport> => {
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
    if (stat.size > THEME_FILE_MAX)
      return { ok: false, error: 'That file is too big to be a Nova theme.' }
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
  handle('art:palette', (e, file: unknown) => {
    if (
      !isNovaSender(e.sender) ||
      typeof file !== 'string' ||
      !/^[\w.-]{1,160}$/.test(file) ||
      file.startsWith('.')
    )
      return null
    if (palettes.has(file)) return palettes.get(file) ?? null
    let colors: [string, string] | null = null
    try {
      const img = nativeImage.createFromPath(join(paths.icons, file))
      if (!img.isEmpty())
        colors = paletteFrom(
          img.resize({ width: 32, height: 32, quality: 'good' }).toBitmap(),
          'bgra'
        )
    } catch {
      colors = null
    }
    if (palettes.size >= 300) palettes.clear()
    palettes.set(file, colors)
    return colors
  })
  let adaptive: [string, string] | null = null
  on('look:accent', (e, raw: unknown) => {
    if (senderRole(e.sender) !== 'main') return
    const next = cleanColors(raw) ?? null
    if (next?.join() === adaptive?.join()) return
    adaptive = next
    broadcastOthers(e.sender, 'look:accent', adaptive)
  })
  handle('look:get-accent', (e) => (isNovaSender(e.sender) ? adaptive : null))

  handle('background:wallpaper', async () => {
    const file = await desktopWallpaper()
    return file ? importBackground(file).catch(() => null) : null
  })

  // Steam playtime (fresh) and wide art for the game spotlight (copied/downloaded on demand).
  handle('games:stats', () => steamPlaytime().catch(() => ({})))
  handle('games:art', async (_e, key: unknown) => {
    if (typeof key !== 'string') return null
    // Demo mode (dev): the made-up library carries its own art; Steam and Epic are never asked.
    const steam = DEMO ? null : /^steam:(\d+)$/.exec(key)
    if (steam) return steamWideArt(steam[1]).catch(() => null)
    const epic = DEMO ? null : /^epic:([\w.-]+)$/.exec(key)
    if (epic) return epicWideArt(epic[1]).catch(() => null)
    // Others: whatever wide art the library entry carries.
    const g = (await scanGames()).find((x) => x.key === key)
    return g?.hero ? { hero: g.hero, logo: g.logo } : null
  })

  // Steam achievement progress (read from Steam's local stats files).
  handle('games:achievements', (e) =>
    isNovaSender(e.sender) ? scanAchievements().catch(() => ({})) : {}
  )
  handle('games:achievement-detail', (e, key: unknown) =>
    isNovaSender(e.sender) && typeof key === 'string'
      ? achievementDetail(key).catch(() => null)
      : null
  )

  handle('notes:get', () => loadNotes())
  handle('notes:save', (_e, data: unknown) => saveNotes(data))
  handle('notes:add-todo', (e, text: unknown) =>
    isNovaSender(e.sender) ? addToNotes('todo', text) : undefined
  )
  handle('notes:append', (e, text: unknown) =>
    isNovaSender(e.sender) ? addToNotes('note', text) : undefined
  )
  on('notes:save-sync', (e, data: unknown) => {
    try {
      saveNotesSync(data)
      e.returnValue = true
    } catch {
      e.returnValue = false
    }
  })
}
