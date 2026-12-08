// Demo mode (dev only, NOVA_DEMO=1 with NOVA_DATA_DIR): screenshots for the download page without anything real.
// The game library, Steam playtime and achievements come from demo.json in the data folder (made-up games whose art
// is drawn in code) instead of the launchers, and the running-programs helper never starts, so screen time and the
// day timeline show only the made-up week in activity.json. Never active in the installed app.
//
// demo.json: {
//   library: LibraryGame[],
//   playtime?: { [key]: { min: number, agoMin: number } },              (agoMin: last played that long ago)
//   achievements?: { [key]: { done, total, agoMin, recent?: string[] } }  (recent: newest first, an hour apart)
//   playing?: { key, sinceMin, todayMin }   (the in-game panel's game: started sinceMin ago, todayMin played today)
// }
import { readFileSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import type { AchievementDetail, AchievementList, Achievements, GameStats, LibraryGame, PanelGame } from '@shared/types'
import { log } from './log'

export const DEMO = !app.isPackaged && process.env.NOVA_DEMO === '1' && !!process.env.NOVA_DATA_DIR

interface DemoFile {
  library?: LibraryGame[]
  playtime?: Record<string, { min: number; agoMin: number }>
  achievements?: Record<string, { done: number; total: number; agoMin: number; recent?: string[] }>
  playing?: { key: string; sinceMin: number; todayMin: number }
}

let file: DemoFile | null = null
function demo(): DemoFile {
  if (file) return file
  try {
    file = JSON.parse(readFileSync(join(app.getPath('userData'), 'demo.json'), 'utf8')) as DemoFile
    log(`demo: ${file.library?.length ?? 0} made-up games`)
  } catch (err) {
    log('demo: no demo.json', String(err))
    file = {}
  }
  return file
}

export function demoLibrary(): LibraryGame[] {
  return [...(demo().library ?? [])].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  )
}

export function demoPlaytime(): GameStats {
  const now = Date.now()
  const out: GameStats = {}
  for (const [key, p] of Object.entries(demo().playtime ?? {}))
    out[key] = { playtimeMin: p.min, lastPlayed: now - p.agoMin * 60_000 }
  return out
}

export function demoAchievements(): Achievements {
  const now = Date.now()
  const out: Achievements = {}
  for (const [key, a] of Object.entries(demo().achievements ?? {}))
    out[key] = { done: a.done, total: a.total, lastAt: a.done ? now - a.agoMin * 60_000 : 0 }
  return out
}

export function demoAchievementDetail(key: string): AchievementDetail | null {
  const a = demo().achievements?.[key]
  if (!a) return null
  const now = Date.now()
  const lastAt = a.done ? now - a.agoMin * 60_000 : 0
  const recent = (a.recent ?? []).map((name, i) => ({ name, at: lastAt - i * 3_600_000 }))
  // The full list like the real scanner's (the game page and the in-game panel read it): the named recent unlocks,
  // older unlocks a day apart, then the locked ones as hidden.
  const list: AchievementList['list'] = [
    ...recent,
    ...Array.from({ length: Math.max(0, a.done - recent.length) }, (_, i) => ({
      name: `Milestone ${a.done - recent.length - i}`,
      at: lastAt - (recent.length + i) * 86_400_000
    })),
    ...Array.from({ length: Math.max(0, a.total - a.done) }, () => ({ name: 'Hidden achievement', at: 0, hidden: true }))
  ]
  return { done: a.done, total: a.total, lastAt, recent, list } as AchievementDetail
}

/** The game the in-game panel shows as running (the helper never runs in demo mode). */
export function demoPlaying(): PanelGame | null {
  const p = demo().playing
  const g = p && demo().library?.find((x) => x.key === p.key)
  if (!p || !g) return null
  return {
    bookKey: g.key,
    libraryKey: g.key,
    name: g.name,
    cover: g.cover,
    icon: g.icon,
    since: Date.now() - p.sinceMin * 60_000,
    todaySec: p.todayMin * 60
  }
}
