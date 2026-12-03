// Steam achievement progress from Steam's own local files (read-only, no network):
//   appcache/stats/UserGameStatsSchema_<appid>.bin        which achievements a game has (stats/<id>/bits/<n>)
//   appcache/stats/UserGameStats_<account>_<appid>.bin     which of those bits are set, and when (AchievementTimes)
// A PC can have several Steam accounts; Nova uses the one with the most unlocks for each game.
import { promises as fs } from 'fs'
import { join } from 'path'
import type { AchievementDetail, AchievementInfo, Achievements } from '@shared/types'
import { child, isKV, num, parseBinaryKV, type KV } from './binkv'
import { steamRoot } from './steam'

interface Bit {
  stat: string
  bit: number
  name: string
}

interface GameResult extends AchievementInfo {
  recent: { name: string; at: number }[]
}

/** Parsed results per appid, reused while the files' modified times stay the same. */
const cache = new Map<string, { stamp: string; result: GameResult | null }>()
let all: { at: number; value: Achievements } | null = null
const ALL_TTL_MS = 60_000

function schemaBits(schema: KV, appid: string): Bit[] {
  const root = child(schema, appid) ?? Object.values(schema)[0]
  const stats = isKV(root) ? child(root, 'stats') : undefined
  if (!isKV(stats)) return []
  const out: Bit[] = []
  for (const [statId, stat] of Object.entries(stats)) {
    if (!isKV(stat)) continue
    const bits = child(stat, 'bits')
    const type = child(stat, 'type')
    if (!isKV(bits) || !(type === 'ACHIEVEMENTS' || type === 4 || type === '4')) continue
    for (const [bitKey, def] of Object.entries(bits)) {
      const bit = num(isKV(def) ? (child(def, 'bit') ?? bitKey) : bitKey) ?? Number(bitKey)
      if (!Number.isInteger(bit) || bit < 0 || bit > 31) continue
      out.push({ stat: statId, bit, name: displayName(isKV(def) ? def : undefined) })
    }
  }
  return out
}

function displayName(def: KV | undefined): string {
  const display = child(def, 'display')
  const name = isKV(display) ? child(display, 'name') : undefined
  if (typeof name === 'string') return name
  if (isKV(name)) {
    const en = child(name, 'english') ?? Object.values(name).find((v) => typeof v === 'string')
    if (typeof en === 'string') return en
  }
  const id = child(def, 'name')
  return typeof id === 'string' ? id : 'Achievement'
}

function unlocked(stats: KV, bits: Bit[]): { name: string; at: number }[] {
  const cacheRoot = child(stats, 'cache')
  const root = isKV(cacheRoot) ? cacheRoot : stats
  const out: { name: string; at: number }[] = []
  for (const b of bits) {
    const entry = child(root, b.stat)
    if (!isKV(entry)) continue
    const data = num(child(entry, 'data'))
    if (data === undefined || ((data >>> 0) & (2 ** b.bit)) === 0) continue
    const times = child(entry, 'AchievementTimes')
    const at = isKV(times) ? (num(child(times, String(b.bit))) ?? 0) : 0
    out.push({ name: b.name, at: at * 1000 })
  }
  return out
}

async function readGame(dir: string, appid: string, statFiles: string[]): Promise<GameResult | null> {
  const schemaFile = join(dir, `UserGameStatsSchema_${appid}.bin`)
  const stamps = await Promise.all(
    [schemaFile, ...statFiles.map((f) => join(dir, f))].map((p) =>
      fs.stat(p).then((s) => `${p}:${s.mtimeMs}`, () => `${p}:-`)
    )
  )
  const stamp = stamps.join('|')
  const hit = cache.get(appid)
  if (hit?.stamp === stamp) return hit.result

  let result: GameResult | null = null
  try {
    const bits = schemaBits(parseBinaryKV(await fs.readFile(schemaFile)), appid)
    if (bits.length) {
      let best: { name: string; at: number }[] = []
      for (const f of statFiles) {
        try {
          const got = unlocked(parseBinaryKV(await fs.readFile(join(dir, f))), bits)
          if (got.length > best.length) best = got
        } catch {
          /* a file Steam is writing right now: skip it this time */
        }
      }
      best.sort((a, b) => b.at - a.at)
      result = {
        done: best.length,
        total: bits.length,
        lastAt: best[0]?.at ?? 0,
        recent: best.filter((x) => x.at > 0).slice(0, 5)
      }
    }
  } catch {
    result = null
  }
  cache.set(appid, { stamp, result })
  return result
}

async function statsDir(): Promise<string | null> {
  const root = await steamRoot()
  return root ? join(root, 'appcache', 'stats') : null
}

/** Achievement counts for every Steam game that has any, keyed by gameKey ('steam:<appid>'). */
export async function scanAchievements(): Promise<Achievements> {
  if (all && Date.now() - all.at < ALL_TTL_MS) return all.value
  const dir = await statsDir()
  const value: Achievements = {}
  if (dir) {
    const names = await fs.readdir(dir).catch(() => [] as string[])
    const statsBy = new Map<string, string[]>()
    for (const n of names) {
      const m = /^UserGameStats_\d+_(\d+)\.bin$/i.exec(n)
      if (m) statsBy.set(m[1], [...(statsBy.get(m[1]) ?? []), n])
    }
    for (const n of names) {
      const m = /^UserGameStatsSchema_(\d+)\.bin$/i.exec(n)
      if (!m) continue
      const r = await readGame(dir, m[1], statsBy.get(m[1]) ?? [])
      if (r && r.total > 0) value[`steam:${m[1]}`] = { done: r.done, total: r.total, lastAt: r.lastAt }
    }
  }
  all = { at: Date.now(), value }
  return value
}

/** One game's counts plus its newest unlocks (the Edit dialog). */
export async function achievementDetail(key: string): Promise<AchievementDetail | null> {
  const m = /^steam:(\d+)$/.exec(key)
  const dir = m ? await statsDir() : null
  if (!m || !dir) return null
  const names = await fs.readdir(dir).catch(() => [] as string[])
  const files = names.filter((n) => new RegExp(`^UserGameStats_\\d+_${m[1]}\\.bin$`, 'i').test(n))
  const r = await readGame(dir, m[1], files)
  return r && r.total ? r : null
}
