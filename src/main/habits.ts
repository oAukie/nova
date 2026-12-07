// Launch habits (2.5): <userData>\habits.json {version, items: {tileId: {c: 42 slot counts, last: ms}}}, on this PC
// only. Every successful launch of a tile (hub, dock, Quick bar, tile shortcut, jump list: they all go through
// launcher.launchItem) adds one to its current slot; a game session started outside Nova (from Steam, say) counts for
// the tiles of that game, unless Nova itself opened one of them just before. Tiles that were removed are dropped.
// 'activity:habits' gives the renderer the tiles that are usual right now (shared/habits.ts habitFor).
import { ipcMain } from 'electron'
import { promises as fs, readFileSync } from 'fs'
import { join } from 'path'
import { addLaunch, habitsFor, slotOf, SLOTS, type Habit } from '@shared/habits'
import { allItems } from '@shared/profiles'
import { gameKey, libraryKeyOf } from '@shared/games'
import { getConfig, paths } from './store'
import { scanGames } from './scanners/games'
import { isNovaSender } from './windows'
import { log } from './log'

interface HabitFile {
  version: 1
  items: Record<string, { c: number[]; last: number }>
}

/** A session that starts this soon after Nova opened the tile is that launch, not a second one. */
const SAME_LAUNCH_MS = 15 * 60_000

let data: HabitFile = { version: 1, items: {} }
let loaded = false
let writing: Promise<void> = Promise.resolve()
const file = (): string => join(paths.root, 'habits.json')

function load(): void {
  if (loaded) return
  loaded = true
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<HabitFile>
    const items: HabitFile['items'] = {}
    for (const [id, v] of Object.entries(raw.items ?? {}))
      if (v && Array.isArray(v.c) && v.c.length === SLOTS && v.c.every((n) => typeof n === 'number' && n >= 0))
        items[id] = { c: v.c, last: typeof v.last === 'number' ? v.last : 0 }
    data = { version: 1, items }
  } catch {
    data = { version: 1, items: {} }
  }
}

function save(): void {
  const json = JSON.stringify(data)
  writing = writing
    .then(async () => {
      const tmp = `${file()}.tmp`
      await fs.writeFile(tmp, json, 'utf8')
      await fs.rename(tmp, file())
    })
    .catch((err) => log('habits: save failed', String(err)))
}

function record(id: string, at: number): void {
  load()
  const cur = data.items[id]
  data.items[id] = { c: addLaunch(cur?.c, slotOf(at)), last: at }
}

/** A tile was opened (launcher.launchItem succeeded). */
export function noteLaunch(id: string, at = Date.now()): void {
  record(id, at)
  save()
}

/** A game session (≥ 2 min) began at `start`: counts for the game's tiles that Nova didn't just open. */
export async function noteGameSession(libraryKey: string, start: number): Promise<void> {
  load()
  const library = await scanGames().catch(() => [])
  const tiles = allItems(getConfig()).filter(
    (i) => i.kind !== 'group' && (gameKey(i.target) ?? libraryKeyOf(i.target, library)) === libraryKey
  )
  let changed = false
  for (const t of tiles) {
    const last = data.items[t.id]?.last ?? 0
    if (start - last < SAME_LAUNCH_MS && start - last > -SAME_LAUNCH_MS) continue
    record(t.id, start)
    changed = true
  }
  if (changed) save()
}

/** Forget every tile's habits (Settings → Clear history). */
export function clearHabits(): void {
  data = { version: 1, items: {} }
  loaded = true
  save()
}

/** The tiles usual right now; habits of removed tiles are dropped on the way. */
export function habitsNow(now = Date.now()): { slot: number; items: Record<string, Habit> } {
  load()
  const ids = new Set(allItems(getConfig()).map((i) => i.id))
  let pruned = 0
  for (const id of Object.keys(data.items))
    if (!ids.has(id)) {
      delete data.items[id]
      pruned++
    }
  if (pruned) save()
  const slot = slotOf(now)
  return { slot, items: habitsFor(Object.fromEntries(Object.entries(data.items).map(([id, v]) => [id, v.c])), slot) }
}

export function initHabits(): void {
  ipcMain.handle('activity:habits', (e) => (isNovaSender(e.sender) ? habitsNow() : { slot: 0, items: {} }))
}
