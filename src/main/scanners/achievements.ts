// Steam achievement progress from Steam's own local files (read-only, no network):
//   appcache/stats/UserGameStatsSchema_<appid>.bin        which achievements a game has (stats/<id>/bits/<n>)
//   appcache/stats/UserGameStats_<account>_<appid>.bin     which of those bits are set, and when (AchievementTimes)
// A PC can have several Steam accounts; Nova uses the one with the most unlocks for each game.
import { promises as fs } from 'fs'
import { join } from 'path'
import type { AchievementDetail, AchievementInfo, AchievementList, Achievements } from '@shared/types'
import { child, isKV, num, parseBinaryKV, type KV, type KVValue } from './binkv'
import { steamRoot } from './steam'
import { FAKE_GAME_KEY, FAKE_UNLOCKS } from '../dev'
import { DEMO, demoAchievementDetail, demoAchievements } from '../demo'

interface Bit {
  stat: string
  bit: number
  name: string
  desc?: string
  hidden?: boolean
}

interface GameResult extends AchievementInfo {
  recent: { name: string; at: number }[]
  /** Every achievement in the schema's order; at = 0 while locked. */
  list: AchievementList['list']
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
      const d = isKV(def) ? def : undefined
      const display = child(d, 'display')
      const hidden = isKV(display) ? child(display, 'hidden') : undefined
      out.push({
        stat: statId,
        bit,
        name: displayName(d),
        desc: localized(isKV(display) ? child(display, 'desc') : undefined),
        hidden: hidden === 1 || hidden === '1'
      })
    }
  }
  return out
}

/** A schema string: plain, or per language (English first). */
function localized(v: KVValue | undefined): string | undefined {
  if (typeof v === 'string') return v.trim() || undefined
  if (isKV(v)) {
    const en = child(v, 'english') ?? Object.values(v).find((x) => typeof x === 'string')
    if (typeof en === 'string') return en.trim() || undefined
  }
  return undefined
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

function unlocked(stats: KV, bits: Bit[]): { name: string; at: number; bit: Bit }[] {
  const cacheRoot = child(stats, 'cache')
  const root = isKV(cacheRoot) ? cacheRoot : stats
  const out: { name: string; at: number; bit: Bit }[] = []
  for (const b of bits) {
    const entry = child(root, b.stat)
    if (!isKV(entry)) continue
    const data = num(child(entry, 'data'))
    if (data === undefined || ((data >>> 0) & (2 ** b.bit)) === 0) continue
    const times = child(entry, 'AchievementTimes')
    const at = isKV(times) ? (num(child(times, String(b.bit))) ?? 0) : 0
    out.push({ name: b.name, at: at * 1000, bit: b })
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
      let best: { name: string; at: number; bit: Bit }[] = []
      for (const f of statFiles) {
        try {
          const got = unlocked(parseBinaryKV(await fs.readFile(join(dir, f))), bits)
          if (got.length > best.length) best = got
        } catch {
          /* a file Steam is writing right now: skip it this time */
        }
      }
      best.sort((a, b) => b.at - a.at)
      const when = new Map(best.map((x) => [x.bit, x.at]))
      result = {
        done: best.length,
        total: bits.length,
        lastAt: best[0]?.at ?? 0,
        recent: best
          .filter((x) => x.at > 0)
          .slice(0, 5)
          .map(({ name, at }) => ({ name, at })),
        list: bits.map((b) => {
          const at = when.get(b) ?? 0
          const got = when.has(b)
          // A hidden achievement keeps its secret until it's unlocked.
          return b.hidden && !got
            ? { name: 'Hidden achievement', at: 0, hidden: true }
            : { name: b.name, desc: b.desc, at: got ? Math.max(at, 1) : 0 }
        })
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

/** NOVA_FAKE_UNLOCKS (dev): the stand-in game's pretend achievements, one more unlocked every 30 s since start. */
const fakeStart = Date.now()
function fakeGame(): GameResult {
  const now = Date.now()
  const list = Array.from({ length: 10 }, (_, i) => {
    const at = fakeStart + (i + 1) * 30_000
    return {
      name: `Stand-in Achievement ${i + 1}`,
      desc: `Pretend achievement number ${i + 1}`,
      at: at <= now ? at : 0
    }
  })
  const done = list.filter((a) => a.at > 0)
  const lastAt = Math.max(0, ...done.map((a) => a.at))
  return {
    done: done.length,
    total: list.length,
    lastAt,
    recent: [...done].sort((a, b) => b.at - a.at).slice(0, 5),
    list
  }
}

/** Achievement counts for every Steam game that has any, keyed by gameKey ('steam:<appid>'). */
export async function scanAchievements(): Promise<Achievements> {
  if (DEMO) return demoAchievements()
  if (FAKE_UNLOCKS) {
    const f = fakeGame()
    const real = await scanReal()
    return { ...real, [FAKE_GAME_KEY]: { done: f.done, total: f.total, lastAt: f.lastAt } }
  }
  return scanReal()
}

async function scanReal(): Promise<Achievements> {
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

/** Forgets the every-game counts (kept a minute) after an unlock, so the next read has the new number. */
export function forgetAchievementCounts(): void {
  all = null
}

/** Every achievement of one game, locked ones too (the game page). */
export async function achievementList(key: string): Promise<AchievementList | null> {
  const r = await achievementDetail(key)
  return r ? { done: r.done, total: r.total, lastAt: r.lastAt, list: (r as GameResult).list } : null
}

/**
 * Steam's stats files grouped by appid, listed at most every 10 s (a year's Rewind asks about dozens of games in a
 * row; listing the whole folder for each one took about 3 s).
 */
let listing: { dir: string; at: number; byApp: Promise<Map<string, string[]>> } | null = null
function statFilesByApp(dir: string): Promise<Map<string, string[]>> {
  if (listing && listing.dir === dir && Date.now() - listing.at < 10_000) return listing.byApp
  const byApp = fs
    .readdir(dir)
    .catch(() => [] as string[])
    .then((names) => {
      const map = new Map<string, string[]>()
      for (const n of names) {
        const m = /^UserGameStats_\d+_(\d+)\.bin$/i.exec(n)
        if (m) map.set(m[1], [...(map.get(m[1]) ?? []), n])
      }
      return map
    })
  listing = { dir, at: Date.now(), byApp }
  return byApp
}

/** One game's counts plus its newest unlocks (the Edit dialog). */
export async function achievementDetail(key: string): Promise<AchievementDetail | null> {
  if (DEMO) return demoAchievementDetail(key)
  if (FAKE_UNLOCKS && key === FAKE_GAME_KEY) return fakeGame()
  const m = /^steam:(\d+)$/.exec(key)
  const dir = m ? await statsDir() : null
  if (!m || !dir) return null
  const r = await readGame(dir, m[1], (await statFilesByApp(dir)).get(m[1]) ?? [])
  return r && r.total ? r : null
}

/**
 * Achievements of one game unlocked between two times (2.5: the session recap and the "Unlocked …" toast), oldest
 * first, with the game's progress. Achievements Steam unlocked without a time (at = 1) never count.
 */
export async function unlocksBetween(
  key: string,
  from: number,
  to: number
): Promise<{ unlocked: { name: string; desc?: string; at: number }[]; done: number; total: number } | null> {
  const r = await achievementList(key)
  if (!r) return null
  const unlocked = r.list
    .filter((a) => a.at > 1 && a.at > from && a.at <= to)
    .sort((a, b) => a.at - b.at)
    .map((a) => ({ name: a.name, ...(a.desc ? { desc: a.desc } : {}), at: a.at }))
  return { unlocked, done: r.done, total: r.total }
}

/** Every Steam achievement unlocked between two times, across all games (the weekly recap and Rewind), newest first. */
export async function achievementsBetween(
  from: number,
  to: number
): Promise<{ key: string; name: string; at: number }[]> {
  const all = await scanAchievements()
  const out: { key: string; name: string; at: number }[] = []
  for (const [key, info] of Object.entries(all)) {
    if (info.lastAt <= from) continue // nothing new in this game since before the period
    const r = await unlocksBetween(key, from, to)
    for (const u of r?.unlocked ?? []) out.push({ key, name: u.name, at: u.at })
  }
  return out.sort((a, b) => b.at - a.at)
}
