// Installed Steam games + cover art from Steam's local library cache (no network).
//
// Steam keeps art in <Steam>/appcache/librarycache/<appid>/ (newer clients put each file in a hashed
// subfolder; older clients used flat "<appid>_library_600x900.jpg" names). We copy what we need into
// Nova's icons folder so tiles keep working even if Steam clears its cache.
import { execFile } from 'child_process'
import { existsSync, promises as fs } from 'fs'
import { join, normalize } from 'path'
import { promisify } from 'util'
import type { LibraryGame } from '@shared/types'
import { paths } from '../store'

const execFileP = promisify(execFile)

const NOT_GAME_IDS = new Set(['228980']) // Steamworks Common Redistributables
const NOT_GAME_NAMES = /^(steamworks common redistributables|steam linux runtime|proton\b|steamvr\b)/i

/** Steam's install folder, read from the registry (read-only) with common fallbacks. */
async function steamRoot(): Promise<string | null> {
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
      // Only keep hero + logo when there's no portrait cover to show.
      const hero = cover ? undefined : await importArt(art.hero, `steam-${appid}-hero.jpg`)
      const logo = cover ? undefined : await importArt(art.logo, `steam-${appid}-logo.png`)
      games.push({ key: `steam:${appid}`, name, source: 'steam', target: `steam://rungameid/${appid}`, cover, hero, logo })
    }
  }
  return games
}
