// Combined game library (Steam + Epic). One launcher failing doesn't hide the other's games.
import type { LibraryGame } from '@shared/types'
import { scanSteam } from './steam'
import { scanEpic } from './epic'
import { FAKE_GAME_DIR } from '../dev'

let cache: LibraryGame[] | null = null
let inFlight: Promise<LibraryGame[]> | null = null

export function scanGames(force = false): Promise<LibraryGame[]> {
  if (cache && !force) return Promise.resolve(cache)
  if (inFlight) return inFlight
  inFlight = Promise.allSettled([scanSteam(), scanEpic()])
    .then((results) => {
      const games: LibraryGame[] = []
      for (const r of results) {
        if (r.status === 'fulfilled') games.push(...r.value)
        else console.error('Game scan failed:', r.reason)
      }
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
      cache = games
      return games
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}
