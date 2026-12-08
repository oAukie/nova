// Combined game library: Steam, Epic, the Xbox app and Riot Client, scanned in parallel. One launcher failing doesn't
// hide the others' games.
//
// The last result is kept on disk (games-cache.json), so after a restart the library is there at once; a fresh scan
// then runs in the background and, when it finds something different, every window hears 'games:changed'.
import { existsSync, promises as fs } from 'fs'
import { join } from 'path'
import type { LibraryGame } from '@shared/types'
import { scanSteam } from './steam'
import { scanEpic } from './epic'
import { scanXbox } from './xbox'
import { scanRiot } from './riot'
import { scanStartApps } from './apps'
import { FAKE_GAME_DIR } from '../dev'
import { DEMO, demoLibrary } from '../demo'
import { paths } from '../store'
import { broadcast } from '../windows'
import { log } from '../log'

let cache: LibraryGame[] | null = null
let inFlight: Promise<LibraryGame[]> | null = null
let refreshed = false

const cacheFile = (): string => join(paths.root, 'games-cache.json')
/** Bumped when entries change shape (2: Xbox entries lost their splash-screen hero). */
const CACHE_VERSION = 2

const SCANNERS: [string, () => Promise<LibraryGame[]>][] = [
  ['steam', scanSteam],
  ['epic', scanEpic],
  ['xbox', scanXbox],
  ['riot', scanRiot]
]

async function scanAll(): Promise<LibraryGame[]> {
  if (DEMO) return demoLibrary() // screenshot mode: made-up games only, no launcher is read
  const started = Date.now()
  const results = await Promise.allSettled(SCANNERS.map(([, scan]) => scan()))
  const games: LibraryGame[] = []
  const counts: string[] = []
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      games.push(...r.value)
      counts.push(`${SCANNERS[i][0]} ${r.value.length}`)
    } else log('game scan failed:', SCANNERS[i][0], String(r.reason))
  })
  await linkStartApps(games)
  // Dev only: a pretend library game "installed" in that folder, so the session / profile switch / game-time
  // tests can run a harmless stand-in process instead of a real game.
  if (FAKE_GAME_DIR)
    games.push({
      key: 'steam:999999990',
      name: 'Stand-in Game',
      source: 'steam',
      target: 'steam://rungameid/999999990',
      installDir: FAKE_GAME_DIR
    })
  games.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  log(`games scanned in ${Date.now() - started} ms: ${counts.join(', ')}`)
  return games
}

/**
 * Start menu entries that open the same game (an Xbox game's own AppID, Riot's "VALORANT" shortcut), so search
 * shows the game once and not again as an app.
 */
async function linkStartApps(games: LibraryGame[]): Promise<void> {
  const apps = await scanStartApps().catch(() => [])
  for (const g of games) {
    if (g.source !== 'riot') continue
    const ids = apps.filter((a) => a.name.toLowerCase() === g.name.toLowerCase()).map((a) => a.appId)
    if (ids.length) g.appIds = [...(g.appIds ?? []), ...ids]
  }
}

const same = (a: LibraryGame[], b: LibraryGame[]): boolean => JSON.stringify(a) === JSON.stringify(b)

async function readCache(): Promise<LibraryGame[] | null> {
  try {
    const data = JSON.parse(await fs.readFile(cacheFile(), 'utf8')) as { version?: number; games?: unknown }
    if (data.version !== CACHE_VERSION || !Array.isArray(data.games)) return null
    const games = data.games.filter(
      (g): g is LibraryGame =>
        !!g && typeof g === 'object' && typeof g.key === 'string' && typeof g.name === 'string' && typeof g.target === 'string'
    )
    // A cached game whose folder is gone (uninstalled while Nova was closed) waits for the fresh scan.
    return games.filter((g) => !g.installDir || existsSync(g.installDir))
  } catch {
    return null
  }
}

function writeCache(games: LibraryGame[]): void {
  const tmp = cacheFile() + '.tmp'
  fs.writeFile(tmp, JSON.stringify({ version: CACHE_VERSION, games }))
    .then(() => fs.rename(tmp, cacheFile()))
    .catch(() => {})
}

/** A fresh scan; tells every window when the library changed. */
function rescan(): Promise<LibraryGame[]> {
  if (inFlight) return inFlight
  inFlight = scanAll()
    .then((games) => {
      const changed = !cache || !same(cache, games)
      cache = games
      refreshed = true
      if (changed) {
        writeCache(games)
        broadcast('games:changed', games)
      }
      return games
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

/**
 * The library. `force` scans again now. Otherwise: the copy in memory, else the one on disk (and a fresh scan starts
 * behind it), else a first scan.
 */
export async function scanGames(force = false): Promise<LibraryGame[]> {
  if (force) return rescan()
  if (cache) return cache
  if (inFlight) return inFlight
  const disk = await readCache()
  if (disk && !cache) {
    cache = disk
    if (!refreshed) setTimeout(() => void rescan(), 4000)
    return disk
  }
  return cache ?? rescan()
}
