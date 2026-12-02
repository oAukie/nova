// Installed Epic Games Launcher games.
//
// Games: %ProgramData%\Epic\EpicGamesLauncher\Data\Manifests\*.item (JSON, one per install).
// Covers: the launcher doesn't cache images on disk, but its catalog cache (Catalog\catcache.bin,
// base64-encoded JSON) lists each game's official tall cover URL. We download that image once from
// Epic's CDN into Nova's icons folder; after that it's never fetched again.
import { net } from 'electron'
import { existsSync, promises as fs } from 'fs'
import { join } from 'path'
import type { LibraryGame } from '@shared/types'
import { paths } from '../store'
import { iconsForPaths } from './apps'

const epicData = join(process.env['ProgramData'] ?? 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data')

interface EpicManifest {
  DisplayName?: string
  AppName?: string
  CatalogNamespace?: string
  CatalogItemId?: string
  LaunchExecutable?: string
  InstallLocation?: string
  bIsApplication?: boolean
  bIsIncompleteInstall?: boolean
}

interface CatalogItem {
  id?: string
  keyImages?: { type?: string; url?: string }[]
}

const safe = (s: string): string => s.replace(/[^\w.-]/g, '_')

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '')) as T
  } catch {
    return null
  }
}

/** CatalogItemId -> tall cover URL, from the launcher's catalog cache. */
async function coverUrls(): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  try {
    const raw = await fs.readFile(join(epicData, 'Catalog', 'catcache.bin'), 'utf8')
    const items = JSON.parse(Buffer.from(raw.trim(), 'base64').toString('utf8')) as CatalogItem[]
    for (const item of items) {
      const img =
        item.keyImages?.find((k) => k.type === 'DieselGameBoxTall') ?? item.keyImages?.find((k) => k.type === 'OfferImageTall')
      if (item.id && img?.url) map.set(item.id, img.url)
    }
  } catch {
    /* no catalog cache: tiles fall back to the game's icon */
  }
  return map
}

async function downloadCover(url: string, name: string): Promise<string | undefined> {
  if (existsSync(join(paths.icons, name))) return name
  if (!/^https:\/\//i.test(url)) return undefined
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10_000)
  try {
    // Epic's image CDN resizes on request; 600x900 is plenty for a tile.
    const res = await net.fetch(`${url}${url.includes('?') ? '&' : '?'}h=900&w=600&resize=1`, { signal: ctrl.signal })
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) return undefined
    const data = Buffer.from(await res.arrayBuffer())
    if (data.length < 1000 || data.length > 5_000_000) return undefined
    await fs.writeFile(join(paths.icons, name), data)
    return name
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

export async function scanEpic(): Promise<LibraryGame[]> {
  let files: string[]
  try {
    files = (await fs.readdir(join(epicData, 'Manifests'))).filter((f) => f.toLowerCase().endsWith('.item'))
  } catch {
    return [] // Epic launcher not installed
  }

  const manifests = (await Promise.all(files.map((f) => readJson<EpicManifest>(join(epicData, 'Manifests', f))))).filter(
    (m): m is Required<Pick<EpicManifest, 'DisplayName' | 'AppName' | 'CatalogNamespace' | 'CatalogItemId' | 'LaunchExecutable' | 'InstallLocation'>> & EpicManifest =>
      !!m &&
      !!m.bIsApplication &&
      !m.bIsIncompleteInstall &&
      m.CatalogNamespace !== 'ue' && // Unreal Engine and its plugins
      !!m.DisplayName &&
      !!m.AppName &&
      !!m.CatalogNamespace &&
      !!m.CatalogItemId &&
      !!m.LaunchExecutable &&
      !!m.InstallLocation
  )
  if (manifests.length === 0) return []

  const [urls, icons] = await Promise.all([
    coverUrls(),
    iconsForPaths(manifests.map((m) => join(m.InstallLocation, m.LaunchExecutable))).catch(() => new Map<string, string | undefined>())
  ])

  return Promise.all(
    manifests.map(async (m) => {
      const url = urls.get(m.CatalogItemId)
      const cover = url ? await downloadCover(url, `epic-${safe(m.AppName)}-cover.jpg`) : undefined
      const id = encodeURIComponent(`${m.CatalogNamespace}:${m.CatalogItemId}:${m.AppName}`)
      return {
        key: `epic:${m.AppName}`,
        name: m.DisplayName,
        source: 'epic' as const,
        target: `com.epicgames.launcher://apps/${id}?action=launch&silent=true`,
        cover,
        icon: icons.get(join(m.InstallLocation, m.LaunchExecutable))
      }
    })
  )
}
