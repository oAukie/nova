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
  InstallSize?: number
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

/** CatalogItemId -> tall cover URL and wide banner URL, from the launcher's catalog cache. */
async function catalogImages(): Promise<Map<string, { tall?: string; wide?: string }>> {
  const map = new Map<string, { tall?: string; wide?: string }>()
  try {
    const raw = await fs.readFile(join(epicData, 'Catalog', 'catcache.bin'), 'utf8')
    const items = JSON.parse(Buffer.from(raw.trim(), 'base64').toString('utf8')) as CatalogItem[]
    for (const item of items) {
      const find = (...types: string[]): string | undefined =>
        types.map((t) => item.keyImages?.find((k) => k.type === t)?.url).find(Boolean)
      if (item.id)
        map.set(item.id, {
          tall: find('DieselGameBoxTall', 'OfferImageTall'),
          wide: find('DieselGameBox', 'OfferImageWide')
        })
    }
  } catch {
    /* no catalog cache: tiles fall back to the game's icon */
  }
  return map
}

// AppName -> wide banner URL, filled by scanEpic; downloaded only when the game spotlight shows that game.
const wideUrls = new Map<string, string>()

/** The wide banner for one Epic game, downloaded once from Epic's CDN (like covers). */
export async function epicWideArt(appName: string): Promise<{ hero?: string }> {
  const url = wideUrls.get(appName)
  if (!url) return {}
  return { hero: await downloadCover(url, `epic-${safe(appName)}-hero.jpg`, 1280, 720) }
}

async function downloadCover(url: string, name: string, w = 600, h = 900): Promise<string | undefined> {
  if (existsSync(join(paths.icons, name))) return name
  if (!/^https:\/\//i.test(url)) return undefined
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10_000)
  try {
    // Epic's image CDN resizes on request; 600x900 is plenty for a tile.
    const res = await net.fetch(`${url}${url.includes('?') ? '&' : '?'}h=${h}&w=${w}&resize=1`, { signal: ctrl.signal })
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

  const [images, icons] = await Promise.all([
    catalogImages(),
    iconsForPaths(manifests.map((m) => join(m.InstallLocation, m.LaunchExecutable))).catch(() => new Map<string, string | undefined>())
  ])

  return Promise.all(
    manifests.map(async (m) => {
      const img = images.get(m.CatalogItemId)
      if (img?.wide) wideUrls.set(m.AppName, img.wide)
      const cover = img?.tall ? await downloadCover(img.tall, `epic-${safe(m.AppName)}-cover.jpg`) : undefined
      const id = encodeURIComponent(`${m.CatalogNamespace}:${m.CatalogItemId}:${m.AppName}`)
      return {
        key: `epic:${m.AppName}`,
        name: m.DisplayName,
        source: 'epic' as const,
        target: `com.epicgames.launcher://apps/${id}?action=launch&silent=true`,
        cover,
        icon: icons.get(join(m.InstallLocation, m.LaunchExecutable)),
        installDir: m.InstallLocation,
        sizeBytes: typeof m.InstallSize === 'number' && m.InstallSize > 0 ? m.InstallSize : undefined
      }
    })
  )
}
