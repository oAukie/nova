// Live facts about tiles, shared through context so deep tiles don't need extra props:
// which tiles are running, and Steam hours played / last played / achievements.
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type {
  AchievementInfo,
  Achievements,
  GameDownload,
  GameDownloads,
  GameMeta,
  GameStats,
  LaunchItem,
  LibraryGame
} from '@shared/types'
import { gameKey } from '@shared/games'

const NONE = new Set<string>()

/**
 * The installed-games library (2.4): which library game a tile opens, Steam's update state, and backlog tags.
 * Provided in App; Xbox / Riot games pinned from the Start menu resolve through their linked AppIDs.
 */
export interface LibraryInfo {
  library: LibraryGame[]
  keyOf: (target: string) => string | null
  downloads: GameDownloads
  meta: Record<string, GameMeta>
}

const NO_DOWNLOADS: GameDownloads = {}
export const LibraryContext = createContext<LibraryInfo>({
  library: [],
  keyOf: gameKey,
  downloads: NO_DOWNLOADS,
  meta: {}
})

export function useLibraryInfo(
  library: LibraryGame[],
  downloads: GameDownloads,
  meta: Record<string, GameMeta> | undefined
): LibraryInfo {
  return useMemo(() => {
    // Only Xbox / Riot entries carry Start menu AppIDs; look those up once per library change.
    const byApp = new Map<string, string>()
    for (const g of library) for (const id of g.appIds ?? []) byApp.set(id.toLowerCase(), g.key)
    const keyOf = (target: string): string | null =>
      gameKey(target) ?? byApp.get(target.toLowerCase()) ?? null
    return { library, keyOf, downloads, meta: meta ?? {} }
  }, [library, downloads, meta])
}

/** Steam's update / download state for the library, while a library game is on the board (main polls every 5 s). */
export function useDownloads(enabled: boolean): GameDownloads {
  const [value, setValue] = useState<GameDownloads>(NO_DOWNLOADS)
  useEffect(() => {
    if (!enabled) return
    return window.api.onDownloads((d) => setValue(Object.keys(d).length ? d : NO_DOWNLOADS))
  }, [enabled])
  return enabled ? value : NO_DOWNLOADS
}

/** A tile's game: its library key, update state, backlog status and "where I left off" line. */
export function useTileGame(item: Pick<LaunchItem, 'target'>): {
  key: string | null
  download?: GameDownload
  status?: GameMeta['status']
  leftOff?: string
} {
  const { keyOf, downloads, meta } = useContext(LibraryContext)
  const key = keyOf(item.target)
  return {
    key,
    download: key ? downloads[key] : undefined,
    status: key ? meta[key]?.status : undefined,
    leftOff: key ? meta[key]?.leftOff?.text : undefined
  }
}

/** The "where I left off" line of a library game. */
export function useLeftOff(key: string | null | undefined): GameMeta['leftOff'] {
  const { meta } = useContext(LibraryContext)
  return key ? meta[key]?.leftOff : undefined
}

/** Ids of tiles whose app or game is running. */
export const RunningIds = createContext<Set<string>>(NONE)

/** While searching (2.6): tile id → the stack it's in, shown as "in <stack>" under the tile. */
export const StackNames = createContext<ReadonlyMap<string, string>>(new Map())

export interface GameStatsValue {
  stats: GameStats
  /** Steam achievements per gameKey (empty when Settings → Achievements is off). */
  achievements: Achievements
  /** When the stats were read (epoch ms), so "3 days ago" stays a pure calculation. */
  at: number
}

export const GameStatsContext = createContext<GameStatsValue>({
  stats: {},
  achievements: {},
  at: 0
})

/** The tile's Steam achievements, if it's a game that has any. */
export function useAchievements(item: Pick<LaunchItem, 'target'>): AchievementInfo | undefined {
  const { achievements } = useContext(GameStatsContext)
  const key = gameKey(item.target)
  return key ? achievements[key] : undefined
}

export function useRunning(enabled: boolean): Set<string> {
  const [ids, setIds] = useState<string[]>([])
  useEffect(() => {
    if (!enabled) return
    const off = window.api.onRunning(setIds)
    // Pause the watcher while the window is minimized or fully covered (reported right away, see NowPlaying).
    const onVisibility = (): void => window.api.setRunningActive(!document.hidden)
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled])
  return useMemo(() => (enabled && ids.length ? new Set(ids) : NONE), [enabled, ids])
}

/** Steam playtime and achievements, re-read when Nova comes back into view (at most once a minute). */
export function useGameStats(enabled: boolean, achievements: boolean): GameStatsValue {
  const [value, setValue] = useState<GameStatsValue>({ stats: {}, achievements: {}, at: 0 })
  useEffect(() => {
    if (!enabled) return
    let last = 0
    const load = (): void => {
      if (Date.now() - last < 60_000) return
      last = Date.now()
      Promise.all([
        window.api.gameStats().catch(() => ({})),
        achievements ? window.api.achievements().catch(() => ({})) : Promise.resolve({})
      ])
        .then(([stats, ach]) => setValue({ stats, achievements: ach, at: Date.now() }))
        .catch(() => {})
    }
    load()
    const onVisibility = (): void => {
      if (!document.hidden) load()
    }
    document.addEventListener('visibilitychange', onVisibility)
    // An unlock while Nova is on screen (2.5): its toast has the new count, so the cover shows it too.
    const offUnlocked = achievements
      ? window.api.onUnlocked((n) =>
          setValue((v) => ({
            ...v,
            achievements: {
              ...v.achievements,
              [n.key]: {
                done: n.done,
                total: n.total,
                lastAt: Math.max(v.achievements[n.key]?.lastAt ?? 0, n.lastAt)
              }
            }
          }))
        )
      : undefined
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      offUnlocked?.()
    }
  }, [enabled, achievements])
  return useMemo(
    () => (achievements ? value : { ...value, achievements: {} }),
    [value, achievements]
  )
}

const DAY = 86_400_000

export function formatPlaytime(min: number): string {
  if (min < 60) return `${min} min`
  const h = min / 60
  return `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)} h`
}

export function formatAgo(ms: number, now: number): string {
  const days = Math.floor((now - ms) / DAY)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  if (days < 365) return `${Math.round(days / 30)} mo ago`
  return `${Math.round(days / 365)} yr ago`
}

/**
 * "42 h · 3 days ago" for a Steam/Epic game tile, or '' when there's nothing to say. Hours come from Steam; "last
 * played" is the newer of Steam's and Nova's own last launch (so Epic games launched from Nova get one too).
 */
export function statsLine(
  item: Pick<LaunchItem, 'target' | 'lastLaunchedAt'>,
  value: GameStatsValue
): string {
  const key = gameKey(item.target)
  if (!key) return ''
  const s = value.stats[key]
  const last = Math.max(s?.lastPlayed ?? 0, item.lastLaunchedAt ?? 0)
  const parts: string[] = []
  if (s && s.playtimeMin > 0) parts.push(formatPlaytime(s.playtimeMin))
  if (last > 0 && value.at) parts.push(formatAgo(last, value.at))
  return parts.join(' · ')
}

export const useStatsLine = (item: LaunchItem): string =>
  statsLine(item, useContext(GameStatsContext))
