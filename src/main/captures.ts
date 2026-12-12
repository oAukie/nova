// Screenshots & clips: the newest files from the folders where Steam, Windows Game Bar, NVIDIA, Medal, Overwolf
// and Radeon save them (plus folders the user adds). Read-only: Nova lists the files and makes small thumbnails
// in its own icons folder. The renderer only ever gets ids and thumbnail names; opening, showing in the folder
// and copying look the real path up here.
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, nativeImage, shell } from 'electron'
import { createHash } from 'crypto'
import { existsSync, promises as fs, watch, type FSWatcher } from 'fs'
import { basename, extname, join } from 'path'
import type { CaptureAlbum, CaptureItem, CaptureSource, LibraryGame } from '@shared/types'
import { withDefaults, type FullSettings } from '@shared/settings'
import { getConfig, paths } from './store'
import { steamRoot } from './scanners/steam'
import { scanGames } from './scanners/games'
import { isNovaSender, liveFeed, broadcast } from './windows'
import { DRY_LAUNCH, QUIET } from './dev'
import { showNotification } from './notify'
import { log } from './log'
import { importBackground } from './icons'
import { DEMO } from './demo'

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
  // Screenshot mode (demo) only reads the folders its config names, never the real capture folders.
  const found = known
    .filter((k) => !DEMO && existsSync(k.path))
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
  // Everything found is kept (ids and times only, ≤ MAX_FILES): albums, favorites and the Rewind look further back
  // than the newest few. Thumbnails are only made for what is on screen.
  const kept = all.slice(0, MAX_FILES)
  byId = new Map(kept.map((f) => [f.item.id, f.path]))
  const starred = await favorites()
  for (const f of kept) if (starred.has(f.item.id)) f.item.fav = true
  // Thumbnails for what the gallery can show, one at a time.
  const shown = kept.slice(0, LIST)
  for (const f of shown) if (await makeThumb(f)) f.item.thumb = thumbName(f.item.id)
  items = kept.map((f) => f.item)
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

/** Thumbnails for the first `n` of a list (made on demand, one at a time). */
async function withThumbs(list: CaptureItem[], n: number): Promise<CaptureItem[]> {
  for (const i of list.slice(0, n)) {
    const p = byId.get(i.id)
    if (!i.thumb && p && (await makeThumb({ path: p, item: i }))) i.thumb = thumbName(i.id)
  }
  return list.slice(0, n)
}

/** One game's screenshots and clips (the game page, an album), newest first, with thumbnails for the first `n`. */
export async function capturesOf(key: string, name: string, n = 12): Promise<{ items: CaptureItem[]; count: number }> {
  await refresh()
  const lower = name.toLowerCase()
  const hits = items.filter((i) => (key && i.gameKey === key) || (!i.gameKey && i.game?.toLowerCase() === lower))
  return { items: await withThumbs(hits, n), count: hits.length }
}

/** Captures taken in a period (the weekly recap and Rewind): how many, and the best `n` (favorites, then newest). */
export async function capturesInRange(from: number, to: number, n: number): Promise<{ items: CaptureItem[]; count: number }> {
  await refresh()
  const hits = items.filter((i) => i.takenAt >= from && i.takenAt < to)
  const best = [...hits.filter((i) => i.fav), ...hits.filter((i) => !i.fav && i.kind === 'image'), ...hits.filter((i) => !i.fav && i.kind !== 'image')]
  return { items: await withThumbs(best, n), count: hits.length }
}

/* ---------------- favorites (2.5) ---------------- */

const metaFile = (): string => join(paths.root, 'captures-meta.json')
let favs: Map<string, number> | null = null

/** Favorite capture ids → when they were starred. Ids are a hash of the file's path, so they last while it stays put. */
async function favorites(): Promise<Map<string, number>> {
  if (favs) return favs
  try {
    const raw = JSON.parse(await fs.readFile(metaFile(), 'utf8')) as { favorites?: Record<string, unknown> }
    favs = new Map(
      Object.entries(raw.favorites ?? {}).filter(
        (e): e is [string, number] => /^[a-f0-9]{16}$/.test(e[0]) && typeof e[1] === 'number'
      )
    )
  } catch {
    favs = new Map()
  }
  return favs
}

async function setFavorite(id: string, on: boolean): Promise<boolean> {
  const map = await favorites()
  if (!byId.has(id)) return false
  if (on) map.set(id, Date.now())
  else map.delete(id)
  const item = items.find((i) => i.id === id)
  if (item) {
    if (on) item.fav = true
    else delete item.fav
  }
  // Favorites of files that no longer exist are kept (the folder may just be switched off); the list stays small.
  const tmp = `${metaFile()}.tmp`
  await fs.writeFile(tmp, JSON.stringify({ favorites: Object.fromEntries(map) }), 'utf8')
  await fs.rename(tmp, metaFile())
  return true
}

/* ---------------- albums (2.5) ---------------- */

/** One album per game (by library key, else the name Nova read from the folder / file), most captures first. */
async function albums(): Promise<CaptureAlbum[]> {
  await refresh()
  const by = new Map<string, { a: CaptureAlbum; newest: CaptureItem }>()
  for (const i of items) {
    const id = i.gameKey ?? (i.game ? `name:${i.game.toLowerCase()}` : 'other')
    const cur = by.get(id)
    if (cur) cur.a.count++
    else
      by.set(id, {
        a: { id, game: i.game ?? 'Other', ...(i.gameKey ? { gameKey: i.gameKey } : {}), count: 1 },
        newest: i
      })
  }
  const list = [...by.values()].sort((x, y) => y.a.count - x.a.count || y.newest.takenAt - x.newest.takenAt)
  for (const { a, newest } of list.slice(0, 40)) {
    const [t] = await withThumbs([newest.kind === 'image' ? newest : (items.find((i) => (i.gameKey ?? `name:${i.game?.toLowerCase()}`) === a.id && i.kind === 'image') ?? newest)], 1)
    if (t?.thumb) a.thumb = t.thumb
  }
  return list.slice(0, 40).map((x) => x.a)
}

/** The items of one album (see albums()), newest first. */
async function albumItems(id: string, n: number): Promise<{ items: CaptureItem[]; count: number }> {
  await refresh()
  const hits = items.filter((i) =>
    id === 'other'
      ? !i.gameKey && !i.game
      : id.startsWith('name:')
        ? !i.gameKey && `name:${i.game?.toLowerCase()}` === id
        : i.gameKey === id
  )
  return { items: await withThumbs(hits, n), count: hits.length }
}

/* ---------------- copy the newest screenshot (2.5) ---------------- */

async function copyImage(p: string): Promise<boolean> {
  if (DRY_LAUNCH) {
    log('copy (dry): image', p)
    return true
  }
  const img = nativeImage.createFromPath(p)
  if (img.isEmpty()) return false
  const png = new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' })
  await clipboard.write([new ClipboardItem({ 'image/png': png })])
  return true
}

/** The shortcut / "copy last screenshot": copies the newest screenshot (not clips). */
export async function copyLastShot(): Promise<{ ok: boolean; game?: string }> {
  await refresh(true)
  const shot = items.find((i) => i.kind === 'image')
  const p = shot ? byId.get(shot.id) : undefined
  if (!shot || !p) return { ok: false }
  const ok = await copyImage(p).catch(() => false)
  log('captures: copied the newest screenshot', ok ? 'ok' : 'failed')
  return { ok, ...(shot.game ? { game: shot.game } : {}) }
}

/* ---------------- the copy-last-screenshot shortcut (2.5) ---------------- */

let shotKey = ''
let shotTried = ''
let shotKeyOk = true

export function shotHotkeyState(): { shotHotkey: string; shotHotkeyOk: boolean } {
  return { shotHotkey: shotTried, shotHotkeyOk: shotKeyOk }
}

async function copyFromShortcut(): Promise<void> {
  const r = await copyLastShot().catch(() => ({ ok: false, game: undefined }) as { ok: boolean; game?: string })
  const title = r.ok ? 'Screenshot copied' : 'No screenshot to copy yet'
  const body = r.ok ? (r.game ?? 'Paste it anywhere') : 'Take one with your game, Steam or Game Bar first.'
  // Silent, and only in the log while testing quietly.
  if (QUIET) log('captures: shortcut (quiet):', title, '·', body)
  else showNotification(title, body, true)
}

/** Settings → Widgets → Screenshots: the shortcut that copies the newest screenshot. Safe on every config save. */
export function applyShotSettings(settings: FullSettings): void {
  const want = settings.shotHotkey
  if (want === shotTried && (shotKeyOk || !want)) return
  if (shotKey) globalShortcut.unregister(shotKey)
  shotKey = ''
  shotTried = want
  shotKeyOk = true
  if (!want) return
  try {
    shotKeyOk = globalShortcut.register(want, () => void copyFromShortcut())
  } catch {
    shotKeyOk = false
  }
  if (shotKeyOk) shotKey = want
  else log('captures: shortcut taken', want)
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
  // Only when the user picks "Copy image" on a screenshot (DRY_LAUNCH: logged, the clipboard is left alone).
  ipcMain.handle('captures:copy', async (e, id: unknown) => {
    const p = isNovaSender(e.sender) && typeof id === 'string' ? byId.get(id) : undefined
    if (!p || !IMAGE.has(extname(p).toLowerCase())) return false
    return copyImage(p)
  })
  // 3.1: "Use as Nova's background": a COPY of the screenshot goes into Nova's own folder as bg-<hash> (≤ 40 MB, a real
  // picture by its first bytes); the screenshot itself is never touched.
  ipcMain.handle('captures:as-background', async (e, id: unknown) => {
    const p = isNovaSender(e.sender) && typeof id === 'string' ? byId.get(id) : undefined
    if (!p || !IMAGE.has(extname(p).toLowerCase())) return null
    const name = await importBackground(p).catch(() => null)
    log('captures: used a screenshot as the background', name ? 'ok' : 'refused')
    return name
  })
  ipcMain.handle('captures:copy-last', (e) => (isNovaSender(e.sender) ? copyLastShot() : { ok: false }))
  ipcMain.handle('captures:favorite', async (e, id: unknown, on: unknown) => {
    if (!isNovaSender(e.sender) || typeof id !== 'string' || typeof on !== 'boolean') return false
    const ok = await setFavorite(id, on)
    if (ok) broadcast('captures:update', items.slice(0, LIST))
    return ok
  })
  ipcMain.handle('captures:albums', (e) => (isNovaSender(e.sender) ? albums() : []))
  ipcMain.handle('captures:album', (e, id: unknown, n: unknown) =>
    isNovaSender(e.sender) && typeof id === 'string' && id.length < 300
      ? albumItems(id, typeof n === 'number' ? Math.min(Math.max(1, Math.floor(n)), 300) : 60)
      : { items: [], count: 0 }
  )
  ipcMain.handle('captures:favorites', async (e) => {
    if (!isNovaSender(e.sender)) return []
    await refresh()
    return withThumbs(
      items.filter((i) => i.fav),
      120
    )
  })
}

/** Settings changed (sources switched on/off, a folder added): rescan when someone is looking. */
export function refreshCaptures(): void {
  scannedAt = 0
  if (wanted?.()) refresh(true).then(() => broadcast('captures:update', items.slice(0, LIST)))
}
