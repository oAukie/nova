// Combined game library (Steam + Epic). One launcher failing doesn't hide the other's games.
import type { LibraryGame } from '@shared/types'
import { scanSteam } from './steam'
import { scanEpic } from './epic'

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
      games.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      cache = games
      return games
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}
