// Installed Steam games + cover art from Steam's local library cache (no network).
//
// Steam keeps art in <Steam>/appcache/librarycache/<appid>/ (newer clients put each file in a hashed
// subfolder; older clients used flat "<appid>_library_600x900.jpg" names). We copy what we need into
// Nova's icons folder so tiles keep working even if Steam clears its cache.
import { app } from 'electron'
import { execFile } from 'child_process'
import { existsSync, promises as fs } from 'fs'
import { join, normalize } from 'path'
import { promisify } from 'util'
import type { GameDownloads, GameStats, LibraryGame } from '@shared/types'
import { steamDownloadState } from '@shared/games'
import { paths } from '../store'
import { DEMO, demoPlaytime } from '../demo'
import { log } from '../log'

const execFileP = promisify(execFile)

const NOT_GAME_IDS = new Set(['228980']) // Steamworks Common Redistributables
const NOT_GAME_NAMES = /^(steamworks common redistributables|steam linux runtime|proton\b|steamvr\b)/i

/**
 * Steam's install folder, read from the registry (read-only) with common fallbacks. Kept 5 minutes: each read starts
 * a `reg` process, and a year's Rewind (achievements of every game) asked dozens of times in a row (2.5).
 */
let rootCache: { at: number; value: Promise<string | null> } | null = null
export function steamRoot(): Promise<string | null> {
  if (rootCache && Date.now() - rootCache.at < 5 * 60_000) return rootCache.value
  rootCache = { at: Date.now(), value: readSteamRoot() }
  return rootCache.value
}

async function readSteamRoot(): Promise<string | null> {
  try {
    const { stdout } = await execFileP('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
      windowsHide: true
    })
    const m = /SteamPath\s+REG_SZ\s+(.+)/i.exec(stdout)
    if (m) {
      const p = normalize(m[1].trim())
      if (existsSync(p)) return p
    }
  } catch {
    /* Steam not installed */
  }
  for (const p of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']) if (existsSync(p)) return p
  return null
}

/** All "key" "value" pairs for a key in Valve's KeyValues (VDF/ACF) text. */
function vdfValues(text: string, key: string): string[] {
  const re = new RegExp(`"${key}"\\s+"((?:[^"\\\\]|\\\\.)*)"`, 'gi')
  return [...text.matchAll(re)].map((m) => m[1].replace(/\\\\/g, '\\'))
}

async function libraryFolders(root: string): Promise<string[]> {
  const folders = new Set([root])
  try {
    const text = await fs.readFile(join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8')
    for (const p of vdfValues(text, 'path')) folders.add(normalize(p))
  } catch {
    /* only the main library */
  }
  return [...folders]
}

async function findArt(cacheDir: string, appid: string): Promise<{ cover?: string; hero?: string; logo?: string }> {
  const found = new Map<string, string>()
  const visit = async (dir: string, depth: number): Promise<void> => {
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.isDirectory() && depth < 1) await visit(join(dir, e.name), depth + 1)
      else if (e.isFile() && !found.has(e.name)) found.set(e.name, join(dir, e.name))
    }
  }
  await visit(join(cacheDir, appid), 0)
  const flat = (name: string): string | undefined => {
    const p = join(cacheDir, `${appid}_${name}`)
    return existsSync(p) ? p : undefined
  }
  return {
    cover: found.get('library_600x900.jpg') ?? found.get('library_capsule.jpg') ?? flat('library_600x900.jpg'),
    hero: found.get('library_hero.jpg') ?? flat('library_hero.jpg'),
    logo: found.get('logo.png') ?? flat('logo.png')
  }
}

/** Copies a cached art file into Nova's icons folder (skips if an identical-size copy exists). */
async function importArt(src: string | undefined, name: string): Promise<string | undefined> {
  if (!src) return undefined
  const dest = join(paths.icons, name)
  try {
    const [s, d] = await Promise.all([fs.stat(src), fs.stat(dest).catch(() => null)])
    if (!d || d.size !== s.size) await fs.copyFile(src, dest)
    return name
  } catch {
    return undefined
  }
}

export async function scanSteam(): Promise<LibraryGame[]> {
  const root = await steamRoot()
  if (!root) return []
  const cacheDir = join(root, 'appcache', 'librarycache')
  const games: LibraryGame[] = []
  const seen = new Set<string>()

  for (const lib of await libraryFolders(root)) {
    const steamapps = join(lib, 'steamapps')
    let manifests: string[]
    try {
      manifests = (await fs.readdir(steamapps)).filter((f) => /^appmanifest_\d+\.acf$/i.test(f))
    } catch {
      continue // library drive missing (e.g. unplugged)
    }
    for (const file of manifests) {
      const text = await fs.readFile(join(steamapps, file), 'utf8').catch(() => '')
      const appid = vdfValues(text, 'appid')[0]
      const name = vdfValues(text, 'name')[0]
      if (!appid || !name || seen.has(appid) || NOT_GAME_IDS.has(appid) || NOT_GAME_NAMES.test(name)) continue
      seen.add(appid)

      const art = await findArt(cacheDir, appid)
      const cover = await importArt(art.cover, `steam-${appid}-cover.jpg`)
      // Only keep hero + logo when there's no portrait cover to show (the spotlight fetches them on demand).
      const hero = cover ? undefined : await importArt(art.hero, `steam-${appid}-hero.jpg`)
      const logo = cover ? undefined : await importArt(art.logo, `steam-${appid}-logo.png`)
      const installdir = vdfValues(text, 'installdir')[0]
      const size = Number(vdfValues(text, 'SizeOnDisk')[0])
      games.push({
        key: `steam:${appid}`,
        name,
        source: 'steam',
        target: `steam://rungameid/${appid}`,
        cover,
        hero,
        logo,
        installDir: installdir ? join(steamapps, 'common', installdir) : undefined,
        sizeBytes: size > 0 ? size : undefined
      })
    }
  }
  return games
}

/**
 * Steam games that aren't ready to play (an update waiting, paused, downloading or installing), read from each
 * library's appmanifest_*.acf (read-only). Steam rewrites these every few seconds while it downloads.
 */
/** 3.1: each manifest's last answer, by path; a file is only read again when its size or modified time changes. */
const manifests = new Map<string, { mtimeMs: number; size: number; key: string | null; state: GameDownloads[string] | null }>()

export async function steamDownloads(): Promise<GameDownloads> {
  const root = await steamRoot()
  const out: GameDownloads = {}
  if (!root) return out
  const seen = new Set<string>()
  let reads = 0
  for (const lib of await libraryFolders(root)) {
    const steamapps = join(lib, 'steamapps')
    const files = (await fs.readdir(steamapps).catch(() => [] as string[])).filter((f) => /^appmanifest_\d+\.acf$/i.test(f))
    for (const file of files) {
      const path = join(steamapps, file)
      seen.add(path)
      const st = await fs.stat(path).catch(() => null)
      if (!st) continue
      let known = manifests.get(path)
      if (!known || known.mtimeMs !== st.mtimeMs || known.size !== st.size) {
        reads++
        const text = await fs.readFile(path, 'utf8').catch(() => '')
        const appid = vdfValues(text, 'appid')[0]
        const n = (k: string): number => Number(vdfValues(text, k)[0]) || 0
        known = {
          mtimeMs: st.mtimeMs,
          size: st.size,
          key: appid && !NOT_GAME_IDS.has(appid) ? `steam:${appid}` : null,
          state: appid
            ? steamDownloadState(n('StateFlags'), n('BytesToDownload'), n('BytesDownloaded'), n('BytesToStage'), n('BytesStaged'))
            : null
        }
        manifests.set(path, known)
      }
      if (known.key && known.state) out[known.key] = known.state
    }
  }
  for (const path of manifests.keys()) if (!seen.has(path)) manifests.delete(path)
  if (reads && !app.isPackaged) log('steam downloads: read', reads, 'manifest(s) of', seen.size)
  return out
}

/** Wide hero art + logo for one Steam game, copied from Steam's cache when the spotlight shows it. */
export async function steamWideArt(appid: string): Promise<{ hero?: string; logo?: string }> {
  if (!/^\d+$/.test(appid)) return {}
  const root = await steamRoot()
  if (!root) return {}
  const art = await findArt(join(root, 'appcache', 'librarycache'), appid)
  return {
    hero: await importArt(art.hero, `steam-${appid}-hero.jpg`),
    logo: await importArt(art.logo, `steam-${appid}-logo.png`)
  }
}

type Vdf = { [key: string]: string | Vdf }

/** Valve KeyValues text → nested objects, keys lowercased. Enough for Steam's config files. */
function parseVdf(text: string): Vdf {
  const root: Vdf = {}
  const stack: Vdf[] = [root]
  let key: string | null = null
  for (const m of text.matchAll(/"((?:[^"\\]|\\.)*)"|([{}])/g)) {
    const top = stack[stack.length - 1]
    if (m[2] === '{') {
      const obj: Vdf = {}
      if (key !== null) top[key] = obj
      stack.push(obj)
      key = null
    } else if (m[2] === '}') {
      if (stack.length > 1) stack.pop()
      key = null
    } else if (key === null) {
      key = m[1].toLowerCase()
    } else {
      top[key] = m[1].replace(/\\\\/g, '\\')
      key = null
    }
  }
  return root
}

const dig = (v: string | Vdf | undefined, path: string[]): Vdf | undefined => {
  for (const p of path) v = v && typeof v === 'object' ? v[p] : undefined
  return v && typeof v === 'object' ? v : undefined
}

let statsCache: { at: number; data: GameStats } | null = null

/**
 * Hours played and last played for every Steam game, from each account's local config
 * (userdata\<id>\config\localconfig.vdf, read-only). Several accounts on one PC: playtime adds up, last played is
 * the newest. Cached for a minute. Steam writes this file as you play, sometimes only when a game closes.
 */
export async function steamPlaytime(): Promise<GameStats> {
  if (DEMO) return demoPlaytime()
  if (statsCache && Date.now() - statsCache.at < 60_000) return statsCache.data
  const data: GameStats = {}
  const root = await steamRoot()
  if (root) {
    const userdata = join(root, 'userdata')
    const users = await fs.readdir(userdata).catch(() => [] as string[])
    for (const user of users) {
      if (!/^\d+$/.test(user)) continue
      const text = await fs.readFile(join(userdata, user, 'config', 'localconfig.vdf'), 'utf8').catch(() => '')
      const apps = text ? dig(parseVdf(text), ['userlocalconfigstore', 'software', 'valve', 'steam', 'apps']) : undefined
      for (const [appid, v] of Object.entries(apps ?? {})) {
        if (typeof v !== 'object' || !/^\d+$/.test(appid)) continue
        const last = (Number(v.lastplayed) || 0) * 1000
        const mins = Number(v.playtime) || 0
        if (!last && !mins) continue
        const prev = data[`steam:${appid}`]
        data[`steam:${appid}`] = {
          playtimeMin: (prev?.playtimeMin ?? 0) + mins,
          lastPlayed: Math.max(prev?.lastPlayed ?? 0, last)
        }
      }
    }
  }
  statsCache = { at: Date.now(), data }
  return data
}
