// Screenshots & clips: the newest files from the folders where Steam, Windows Game Bar, NVIDIA, Medal, Overwolf
// and Radeon save them (plus folders the user adds). Read-only: Nova lists the files and makes small thumbnails
// in its own icons folder. The renderer only ever gets ids and thumbnail names; opening, showing in the folder
// and copying look the real path up here.
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, shell } from 'electron'
import { createHash } from 'crypto'
import { existsSync, promises as fs, watch, type FSWatcher } from 'fs'
import { basename, extname, join } from 'path'
import type { CaptureItem, CaptureSource, LibraryGame } from '@shared/types'
import { withDefaults } from '@shared/settings'
import { getConfig, paths } from './store'
import { steamRoot } from './scanners/steam'
import { scanGames } from './scanners/games'
import { isNovaSender, liveFeed, broadcast } from './windows'
import { DRY_LAUNCH } from './dev'
import { log } from './log'

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'])
const VIDEO = new Set(['.mp4', '.mkv', '.mov', '.webm', '.avi'])
/** How many of the newest captures the renderer gets (the gallery shows them all). */
const LIST = 60
/** Thumbnails kept in the icons folder (thumb-*.jpg). */
const KEEP_THUMBS = 200
/** Don't stat more files than this in one scan (huge folders). */
const MAX_FILES = 6000
const RESCAN_AFTER_MS = 30_000

interface Found {
  path: string
  item: CaptureItem
}

let byId = new Map<string, string>()
let items: CaptureItem[] = []
let scannedAt = 0
let scanning: Promise<void> | null = null
let watchers: FSWatcher[] = []
let watchedKey = ''
let lastSources: CaptureSource[] = []
let rescanTimer: ReturnType<typeof setTimeout> | undefined

const idFor = (p: string): string => createHash('sha1').update(p.toLowerCase()).digest('hex').slice(0, 16)
const thumbName = (id: string): string => `thumb-${id}.jpg`
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

/** The folders Nova knows about, whether they exist on this PC, and whether they're switched on. */
export async function captureSources(): Promise<CaptureSource[]> {
  const s = withDefaults(getConfig().settings)
  const videos = app.getPath('videos')
  const home = app.getPath('home')
  const steam = await steamRoot().catch(() => null)
  const known: Omit<CaptureSource, 'on' | 'custom'>[] = [
    ...(steam ? [{ id: 'steam', label: 'Steam screenshots', path: join(steam, 'userdata') }] : []),
    { id: 'gamebar', label: 'Windows Game Bar', path: join(videos, 'Captures') },
    { id: 'nvidia', label: 'NVIDIA', path: join(videos, 'NVIDIA') },
    { id: 'medal', label: 'Medal', path: join(videos, 'Medal') },
    { id: 'medal2', label: 'Medal', path: join(home, 'Medal', 'Clips') },
    { id: 'overwolf', label: 'Overwolf / Outplayed', path: join(videos, 'Overwolf') },
    { id: 'radeon', label: 'AMD Radeon ReLive', path: join(videos, 'Radeon ReLive') }
  ]
  const found = known
    .filter((k) => existsSync(k.path))
    .map((k) => ({ ...k, on: !s.captureOff.includes(k.id), custom: false }))
  const custom = s.captureFolders.map((p, i) => ({
    id: `custom:${i}`,
    label: basename(p) || p,
    path: p,
    on: !s.captureOff.includes(`custom:${i}`),
    custom: true
  }))
  return [...found, ...custom]
}

/** Files under `dir`, up to `depth` folders down. */
async function walk(dir: string, depth: number, out: { path: string; rel: string[] }[], rel: string[] = []): Promise<void> {
  if (out.length >= MAX_FILES) return
  let entries: import('fs').Dirent[]
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return
    const full = join(dir, e.name)
    if (e.isDirectory()) {
      if (depth > 0 && e.name.toLowerCase() !== 'thumbnails') await walk(full, depth - 1, out, [...rel, e.name])
    } else {
      const ext = extname(e.name).toLowerCase()
      if (IMAGE.has(ext) || VIDEO.has(ext)) out.push({ path: full, rel })
    }
  }
}

/** "Fortnite 2026-12-02 21-40-12.png" (Game Bar) → "Fortnite". */
const gameBarName = (file: string): string | undefined =>
  /^(.+?)\s+\d{4}[-.]\d{2}[-.]\d{2}[\s_]/.exec(basename(file, extname(file)))?.[1]?.trim() || undefined

async function scanSource(src: CaptureSource, library: LibraryGame[]): Promise<Found[]> {
  const byName = new Map(library.map((g) => [norm(g.name), g]))
  const files: { path: string; rel: string[] }[] = []
  if (src.id === 'steam') {
    // userdata/<account>/760/remote/<appid>/screenshots/*.jpg
    const accounts = await fs.readdir(src.path).catch(() => [] as string[])
    for (const acc of accounts) {
      const remote = join(src.path, acc, '760', 'remote')
      const apps = await fs.readdir(remote).catch(() => [] as string[])
      for (const appid of apps) {
        const dir = join(remote, appid, 'screenshots')
        const names = await fs.readdir(dir).catch(() => [] as string[])
        for (const n of names) if (IMAGE.has(extname(n).toLowerCase())) files.push({ path: join(dir, n), rel: [appid] })
        if (files.length >= MAX_FILES) break
      }
    }
  } else {
    await walk(src.path, 3, files)
  }

  const found: Found[] = []
  for (const f of files) {
    let st: import('fs').Stats
    try {
      st = await fs.stat(f.path)
    } catch {
      continue
    }
    if (!st.isFile() || st.size === 0) continue
    const ext = extname(f.path).toLowerCase()
    let game: string | undefined
    let gameKey: string | undefined
    if (src.id === 'steam') {
      gameKey = `steam:${f.rel[0]}`
      game = library.find((g) => g.key === gameKey)?.name
    } else {
      // Game Bar names files after the game; NVIDIA / Overwolf / ReLive / Medal use a folder per game.
      const guess = (src.id === 'gamebar' ? gameBarName(f.path) : undefined) ?? f.rel[0]
      const g = guess ? byName.get(norm(guess)) : undefined
      game = g?.name ?? guess
      gameKey = g?.key
    }
    const id = idFor(f.path)
    found.push({
      path: f.path,
      item: {
        id,
        kind: VIDEO.has(ext) ? 'video' : 'image',
        name: basename(f.path),
        ...(game ? { game } : {}),
        ...(gameKey ? { gameKey } : {}),
        takenAt: Math.round(st.mtimeMs),
        source: src.id
      }
    })
  }
  return found
}

/** Steam keeps its own small thumbnails next to the screenshots. */
const steamThumb = (p: string): string => join(p, '..', 'thumbnails', basename(p))

async function makeThumb(f: Found): Promise<boolean> {
  const out = join(paths.icons, thumbName(f.item.id))
  if (existsSync(out)) return true
  try {
    if (f.item.source === 'steam' && existsSync(steamThumb(f.path))) {
      const img = nativeImage.createFromPath(steamThumb(f.path))
      if (!img.isEmpty()) {
        await fs.writeFile(out, img.resize({ width: 320, quality: 'good' }).toJPEG(82))
        return true
      }
    }
    // Windows' own thumbnail (works for videos too).
    const img = await nativeImage.createThumbnailFromPath(f.path, { width: 320, height: 180 })
    if (img.isEmpty()) return false
    await fs.writeFile(out, img.toJPEG(82))
    return true
  } catch {
    return false
  }
}

async function pruneThumbs(keep: Set<string>): Promise<void> {
  const names = await fs.readdir(paths.icons).catch(() => [] as string[])
  const thumbs = names.filter((n) => n.startsWith('thumb-'))
  if (thumbs.length <= KEEP_THUMBS) return
  for (const n of thumbs) if (!keep.has(n)) await fs.unlink(join(paths.icons, n)).catch(() => {})
}

async function scan(): Promise<void> {
  const sources = (await captureSources()).filter((s) => s.on)
  const library = await scanGames().catch(() => [] as LibraryGame[])
  const all = (await Promise.all(sources.map((s) => scanSource(s, library).catch(() => [] as Found[])))).flat()
  all.sort((a, b) => b.item.takenAt - a.item.takenAt)
  const newest = all.slice(0, 300)
  byId = new Map(newest.map((f) => [f.item.id, f.path]))
  // Thumbnails for what the gallery can show, one at a time.
  const shown = newest.slice(0, LIST)
  for (const f of shown) if (await makeThumb(f)) f.item.thumb = thumbName(f.item.id)
  items = newest.map((f) => f.item)
  scannedAt = Date.now()
  await pruneThumbs(new Set(shown.map((f) => thumbName(f.item.id))))
  lastSources = sources
  watchSources(sources)
}

/** Scan (once at a time), unless the last one is recent. */
function refresh(force = false): Promise<void> {
  if (scanning) return scanning
  if (!force && Date.now() - scannedAt < RESCAN_AFTER_MS) return Promise.resolve()
  scanning = scan()
    .catch((err) => log('captures: scan failed', String(err)))
    .finally(() => {
      scanning = null
    })
  return scanning
}

/** New files show up by themselves while the widget is on screen. */
function watchSources(sources: CaptureSource[]): void {
  const key = sources.map((s) => s.path).join('|')
  if (key === watchedKey && watchers.length) return
  for (const w of watchers) w.close()
  watchers = []
  watchedKey = key
  if (!wanted?.()) return
  for (const s of sources) {
    try {
      const w = watch(s.path, { recursive: true }, (_ev, file) => {
        const ext = extname(String(file ?? '')).toLowerCase()
        if (file && !IMAGE.has(ext) && !VIDEO.has(ext)) return
        clearTimeout(rescanTimer)
        rescanTimer = setTimeout(() => {
          refresh(true).then(() => broadcast('captures:update', items.slice(0, LIST)))
        }, 1500)
      })
      w.on('error', () => w.close())
      watchers.push(w)
    } catch {
      /* folder gone */
    }
  }
}

function stopWatching(): void {
  for (const w of watchers) w.close()
  watchers = []
  watchedKey = ''
}

/** Captures taken between two times (session recap), newest first, with thumbnails. Scans if the list is old. */
export async function capturesBetween(start: number, end: number): Promise<CaptureItem[]> {
  await refresh()
  const hits = items.filter((i) => i.takenAt >= start && i.takenAt <= end)
  for (const i of hits.slice(0, 8)) {
    const p = byId.get(i.id)
    if (!i.thumb && p && (await makeThumb({ path: p, item: i }))) i.thumb = thumbName(i.id)
  }
  return hits
}

/** One game's screenshots and clips (the game page), newest first, with thumbnails for the first `n`. */
export async function capturesOf(key: string, name: string, n = 12): Promise<{ items: CaptureItem[]; count: number }> {
  await refresh()
  const lower = name.toLowerCase()
  const hits = items.filter((i) => i.gameKey === key || (!i.gameKey && i.game?.toLowerCase() === lower))
  for (const i of hits.slice(0, n)) {
    const p = byId.get(i.id)
    if (!i.thumb && p && (await makeThumb({ path: p, item: i }))) i.thumb = thumbName(i.id)
  }
  return { items: hits.slice(0, n), count: hits.length }
}

let wanted: (() => boolean) | null = null

export function initCaptures(): void {
  wanted = liveFeed(
    'captures',
    () => {
      if (wanted?.()) refresh().then(() => watchSources(lastSources))
      else stopWatching()
    },
    (sender) => {
      refresh().then(() => {
        if (!sender.isDestroyed()) sender.send('captures:update', items.slice(0, LIST))
      })
    }
  )

  ipcMain.handle('captures:get', async (e) => {
    if (!isNovaSender(e.sender)) return []
    await refresh()
    return items.slice(0, LIST)
  })
  ipcMain.handle('captures:sources', (e) => (isNovaSender(e.sender) ? captureSources() : []))
  ipcMain.handle('captures:pick-folder', async (e) => {
    if (!isNovaSender(e.sender)) return null
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { title: 'Add a screenshots or clips folder', properties: ['openDirectory' as const] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  ipcMain.on('captures:open', (e, id: unknown) => {
    const p = isNovaSender(e.sender) && typeof id === 'string' ? byId.get(id) : undefined
    if (!p) return
    if (DRY_LAUNCH) log('launch (dry): capture', p)
    else shell.openPath(p).catch(() => {})
  })
  ipcMain.on('captures:reveal', (e, id: unknown) => {
    const p = isNovaSender(e.sender) && typeof id === 'string' ? byId.get(id) : undefined
    if (!p) return
    if (DRY_LAUNCH) log('launch (dry): show in folder', p)
    else shell.showItemInFolder(p)
  })
  // Only when the user picks "Copy image" on a screenshot.
  ipcMain.handle('captures:copy', async (e, id: unknown) => {
    const p = isNovaSender(e.sender) && typeof id === 'string' ? byId.get(id) : undefined
    if (!p || !IMAGE.has(extname(p).toLowerCase())) return false
    const img = nativeImage.createFromPath(p)
    if (img.isEmpty()) return false
    const png = new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' })
    await clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  })
}

/** Settings changed (sources switched on/off, a folder added): rescan when someone is looking. */
export function refreshCaptures(): void {
  scannedAt = 0
  if (wanted?.()) refresh(true).then(() => broadcast('captures:update', items.slice(0, LIST)))
}
