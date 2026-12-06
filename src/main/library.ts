// Library extras (2.4): Steam update state on covers, the game page's details, sizes for Settings → Storage, and
// "Uninstall…" / "Open folder" for a game. Everything here is read-only; uninstalling only opens the launcher's own
// dialog (Steam) or Windows' Installed apps page, and the user decides there.
import { ipcMain, shell } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import type { GameDetail, GameDownloads, GameSize, LibraryGame } from '@shared/types'
import { scanGames } from './scanners/games'
import { steamDownloads } from './scanners/steam'
import { achievementList } from './scanners/achievements'
import { sessionsOf } from './activity'
import { capturesOf } from './captures'
import { broadcast, isNovaSender, liveFeed } from './windows'
import { paths } from './store'
import { DRY_LAUNCH, FAKE_DOWNLOADS } from './dev'
import { getConfig } from './store'
import { allItems } from '@shared/profiles'
import { gameKey } from '@shared/games'
import { log } from './log'

// ---- "Is it ready?": Steam's update / download state, polled while a Nova window that shows covers is on screen.

const POLL_MS = 5000
let downloads: GameDownloads = {}
let sentKey = ''
let timer: ReturnType<typeof setInterval> | null = null

async function poll(): Promise<void> {
  const next = FAKE_DOWNLOADS ? await fakeDownloads() : await steamDownloads().catch(() => ({}) as GameDownloads)
  downloads = next
  const key = JSON.stringify(next)
  if (key === sentKey) return
  sentKey = key
  broadcast('downloads:update', next)
}

/** Dev (NOVA_FAKE_DOWNLOADS): every state on four Steam games, pinned ones first. */
async function fakeDownloads(): Promise<GameDownloads> {
  const steam = (await scanGames()).filter((g) => g.source === 'steam').map((g) => g.key)
  const cfg = getConfig()
  const pinned = new Set(cfg ? allItems(cfg).map((i) => gameKey(i.target)) : [])
  const keys = [...steam.filter((k) => pinned.has(k)), ...steam.filter((k) => !pinned.has(k))].slice(0, 4)
  const moving = (Date.now() / 1000 / 60) % 1
  const states: GameDownloads[string][] = [
    { state: 'queued', bytesLeft: 2.1e9 },
    { state: 'paused', progress: 0.4, bytesLeft: 3e9 },
    { state: 'downloading', progress: moving, bytesLeft: 5e9 * (1 - moving) },
    { state: 'installing', progress: 0.8 }
  ]
  return Object.fromEntries(keys.map((k, i) => [k, states[i]]))
}

// ---- Sizes: Steam and Epic record them; Xbox and Riot folders are measured once and remembered.

interface SizeCache {
  version: 1
  sizes: Record<string, { bytes: number; at: number; dir: string }>
}
const SIZE_TTL_MS = 7 * 86_400_000
let sizeCache: SizeCache | null = null
const sizeFile = (): string => join(paths.root, 'game-sizes.json')

async function loadSizes(): Promise<SizeCache> {
  if (sizeCache) return sizeCache
  try {
    const raw = JSON.parse(await fs.readFile(sizeFile(), 'utf8')) as SizeCache
    sizeCache = raw.version === 1 && raw.sizes && typeof raw.sizes === 'object' ? raw : { version: 1, sizes: {} }
  } catch {
    sizeCache = { version: 1, sizes: {} }
  }
  return sizeCache
}

/** Adds up every file under a folder (no symlinks / junctions followed), giving way to other work now and then. */
async function folderBytes(dir: string): Promise<number> {
  let total = 0
  let files = 0
  const stack = [dir]
  while (stack.length) {
    const d = stack.pop() as string
    const entries = await fs.readdir(d, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      const p = join(d, e.name)
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) stack.push(p)
      else if (e.isFile()) {
        total += (await fs.stat(p).catch(() => null))?.size ?? 0
        if (++files % 500 === 0) await new Promise((r) => setImmediate(r))
      }
    }
  }
  return total
}

const measuring = new Map<string, Promise<number | undefined>>()

/** A game's size: the launcher's own number, else a (cached) measurement of its folder. */
async function sizeOf(g: LibraryGame): Promise<{ bytes?: number; measured: boolean }> {
  if (g.sizeBytes) return { bytes: g.sizeBytes, measured: false }
  if (!g.installDir) return { measured: true }
  const cache = await loadSizes()
  const hit = cache.sizes[g.key]
  if (hit && hit.dir === g.installDir && Date.now() - hit.at < SIZE_TTL_MS) return { bytes: hit.bytes, measured: true }
  let job = measuring.get(g.key)
  if (!job) {
    const dir = g.installDir
    job = folderBytes(dir)
      .then(async (bytes) => {
        cache.sizes[g.key] = { bytes, at: Date.now(), dir }
        await fs.writeFile(sizeFile(), JSON.stringify(cache)).catch(() => {})
        return bytes
      })
      .catch(() => undefined)
      .finally(() => measuring.delete(g.key))
    measuring.set(g.key, job)
  }
  return { bytes: await job, measured: true }
}

async function findGame(key: unknown): Promise<LibraryGame | undefined> {
  if (typeof key !== 'string' || key.length > 300) return undefined
  return (await scanGames()).find((g) => g.key === key)
}

export function initLibrary(): void {
  const wanted = liveFeed(
    'downloads',
    () => {
      if (wanted() && !timer) {
        void poll()
        timer = setInterval(() => void poll(), POLL_MS)
      } else if (!wanted() && timer) {
        clearInterval(timer)
        timer = null
      }
    },
    (sender) => sender.send('downloads:update', downloads)
  )

  // The game page. A size the launcher doesn't record comes later from games:size (measuring takes a moment).
  ipcMain.handle('games:detail', async (e, key: unknown): Promise<GameDetail | null> => {
    if (!isNovaSender(e.sender)) return null
    const g = await findGame(key)
    if (!g) return null
    const [achievements, captures] = await Promise.all([
      g.source === 'steam' ? achievementList(g.key).catch(() => null) : Promise.resolve(null),
      capturesOf(g.key, g.name).catch(() => ({ items: [], count: 0 }))
    ])
    return {
      key: g.key,
      sizeBytes: g.sizeBytes,
      installDir: g.installDir,
      sessions: sessionsOf(g.key),
      achievements: achievements ?? undefined,
      captures: captures.items,
      captureCount: captures.count,
      uninstall: g.source === 'steam' ? 'launcher' : 'windows'
    }
  })

  // One game's size (measured when the launcher doesn't record it). Can take a few seconds for a big folder.
  ipcMain.handle('games:size', async (e, key: unknown): Promise<number | null> => {
    if (!isNovaSender(e.sender)) return null
    const g = await findGame(key)
    return g ? ((await sizeOf(g)).bytes ?? null) : null
  })

  // Every installed game's size, for Settings → Storage. Folders that need measuring are measured one by one.
  ipcMain.handle('games:sizes', async (e): Promise<GameSize[]> => {
    if (!isNovaSender(e.sender)) return []
    const out: GameSize[] = []
    for (const g of await scanGames()) {
      const s = await sizeOf(g)
      if (s.bytes !== undefined) out.push({ key: g.key, sizeBytes: s.bytes, measured: s.measured })
    }
    return out.sort((a, b) => b.sizeBytes - a.sizeBytes)
  })

  ipcMain.handle('games:open-folder', async (e, key: unknown): Promise<boolean> => {
    if (!isNovaSender(e.sender)) return false
    const g = await findGame(key)
    if (!g?.installDir) return false
    if (DRY_LAUNCH) {
      log('launch (dry): open folder', g.installDir)
      return true
    }
    return (await shell.openPath(g.installDir)) === ''
  })

  // Uninstall never happens here: Steam's own uninstall dialog, or Windows' Installed apps page for the others.
  ipcMain.handle('games:uninstall', async (e, key: unknown): Promise<boolean> => {
    if (!isNovaSender(e.sender)) return false
    const g = await findGame(key)
    if (!g) return false
    const steam = /^steam:(\d+)$/.exec(g.key)
    const url = steam ? `steam://uninstall/${steam[1]}` : 'ms-settings:appsfeatures'
    if (DRY_LAUNCH) {
      log('launch (dry): uninstall opens', url)
      return true
    }
    await shell.openExternal(url)
    return true
  })
}
