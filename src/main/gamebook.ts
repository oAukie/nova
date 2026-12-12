// Game notebook + dailies (3.0): <data>\gamebook.json, owned by main so the game page, the in-game panel and any
// other window edit the same thing. Each change is cleaned, kept in memory, sent to every window as
// 'gamebook:changed' (key + new entry) and written 400 ms later (atomic, serialized; flushed on quit).
// Optional reminder (settings.dailiesAlert, off by default): one Windows notification an hour before a daily reset
// while some dailies are left, for all games at once.
import { app, ipcMain, powerMonitor } from 'electron'
import { promises as fs, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Dailies, Gamebook, GamebookEntry } from '@shared/types'
import { cleanBookKey, cleanGamebook, cleanNotes, withEntry } from '@shared/gamebook'
import { cleanDailies, dailiesAlertTitle, dailyStatus } from '@shared/dailies'
import { withDefaults } from '@shared/settings'
import { findItem, getConfig, paths } from './store'
import { broadcast, isNovaSender } from './windows'
import { scanGames } from './scanners/games'
import { showNotification } from './notify'
import { FAST_EVENTS, QUIET } from './dev'
import { log } from './log'

const file = (): string => join(paths.root, 'gamebook.json')
const SAVE_MS = 400
/** The reminder comes this long before the reset (FAST_EVENTS: a minute). */
const LEAD_MS = FAST_EVENTS ? 60_000 : 3_600_000
const MAX_WAIT_MS = 60_000

let book: Gamebook = { version: 1, games: {} }
let loaded: Promise<void> | null = null
let saveTimer: ReturnType<typeof setTimeout> | undefined
let dirty = false
let writeChain: Promise<void> = Promise.resolve()

function load(): Promise<void> {
  loaded ??= (async () => {
    try {
      book = cleanGamebook(JSON.parse((await fs.readFile(file(), 'utf8')).trimStart()))
      log(`gamebook: ${Object.keys(book.games).length} game(s)`)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        log('gamebook: unreadable, starting fresh', String(err))
        await fs.rename(file(), join(paths.root, `gamebook.unreadable-${Date.now()}.json`)).catch(() => {})
      }
    }
  })()
  return loaded
}

function writeNow(): Promise<void> {
  clearTimeout(saveTimer)
  if (!dirty) return writeChain
  dirty = false
  const json = JSON.stringify(book, null, 2)
  writeChain = writeChain
    .then(async () => {
      const tmp = `${file()}.tmp`
      await fs.writeFile(tmp, json, 'utf8')
      await fs.rename(tmp, file())
    })
    .catch((err) => log('gamebook: save failed', String(err)))
  return writeChain
}

function flushSync(): void {
  clearTimeout(saveTimer)
  if (!dirty) return
  dirty = false
  try {
    const tmp = `${file()}.tmp`
    writeFileSync(tmp, JSON.stringify(book, null, 2), 'utf8')
    renameSync(tmp, file())
  } catch (err) {
    log('gamebook: save on quit failed', String(err))
  }
}

function change(key: string, entry: GamebookEntry | null): void {
  const next = withEntry(book, key, entry)
  if (next === book) return
  book = next
  dirty = true
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void writeNow(), SAVE_MS)
  broadcast('gamebook:changed', key, book.games[key] ?? null)
  planAlert()
}

/** Keys with a notebook or dailies right now (the in-game panel's program tiles; empty until loaded). */
export function bookKeysNow(): Set<string> {
  return new Set(Object.keys(book.games))
}

export async function getGamebook(): Promise<Gamebook> {
  await load()
  return book
}

/** Restore (backup.ts): replace the whole book. */
export async function replaceGamebook(raw: unknown): Promise<void> {
  await load()
  const gone = Object.keys(book.games)
  book = cleanGamebook(raw)
  dirty = true
  await writeNow()
  for (const key of gone) if (!(key in book.games)) broadcast('gamebook:changed', key, null)
  for (const key of Object.keys(book.games)) broadcast('gamebook:changed', key, book.games[key])
  planAlert()
}

async function setNotes(key: string, text: string): Promise<void> {
  await load()
  const cur = book.games[key]
  const notes = cleanNotes(text)
  if ((cur?.notes ?? '') === notes) return
  change(key, { ...(cur ?? { notes: '' }), notes, notesAt: Date.now() })
}

async function setDailies(key: string, raw: unknown): Promise<void> {
  await load()
  const cur = book.games[key]
  const dailies = raw === null ? null : cleanDailies(raw)
  const next: GamebookEntry = { notes: cur?.notes ?? '' }
  if (cur?.notesAt) next.notesAt = cur.notesAt
  if (dailies) next.dailies = dailies
  change(key, next)
}

async function tick(key: string, id: string, done: boolean): Promise<void> {
  await load()
  const cur = book.games[key]
  if (!cur?.dailies) return
  const items = cur.dailies.items.map((i) => {
    if (i.id !== id) return i
    const { doneAt: _old, ...rest } = i
    void _old
    return done ? { ...rest, doneAt: Date.now() } : rest
  })
  const dailies: Dailies = { ...cur.dailies, items }
  change(key, { ...cur, dailies })
}

// ---- "Dailies reset in 1 h" ---------------------------------------------------------------------------------

let alertTimer: ReturnType<typeof setTimeout> | undefined
/** Reminders due up to here were handled (starts at launch: nothing from before Nova started). */
let lastCheck = Date.now()

async function nameOf(key: string): Promise<string> {
  if (key.startsWith('tile:')) return findItem(key.slice(5))?.name ?? 'A game'
  const games = await scanGames().catch(() => [])
  return games.find((g) => g.key === key)?.name ?? 'A game'
}

async function checkAlerts(): Promise<void> {
  const now = Date.now()
  const due: { key: string; left: number; at: number }[] = []
  if (withDefaults(getConfig().settings).dailiesAlert) {
    for (const [key, entry] of Object.entries(book.games)) {
      const st = dailyStatus(entry.dailies, now)
      const at = st.nextDaily - LEAD_MS
      // The reminder time fell between the last check and now, and the reset is still ahead.
      if (st.dailyLeft > 0 && at > lastCheck && at <= now) due.push({ key, left: st.dailyLeft, at: st.nextDaily })
    }
  }
  lastCheck = now
  if (due.length) {
    const names = await Promise.all(due.map((d) => nameOf(d.key)))
    const body = due.map((d, i) => `${names[i]}: ${d.left} left`).join(' · ')
    const title = dailiesAlertTitle(Math.min(...due.map((d) => d.at)), now)
    log('dailies alert:', title, `(${due.length} game(s))`)
    if (!QUIET) showNotification(title, body, false)
  }
  planAlert()
}

/** Waits for the next reminder time (or a minute, whichever comes first). */
function planAlert(): void {
  clearTimeout(alertTimer)
  const now = Date.now()
  let next = Infinity
  if (withDefaults(getConfig().settings).dailiesAlert)
    for (const entry of Object.values(book.games)) {
      const st = dailyStatus(entry.dailies, now)
      if (st.dailyLeft > 0 && st.nextDaily - LEAD_MS > now) next = Math.min(next, st.nextDaily - LEAD_MS)
    }
  const wait = Number.isFinite(next) ? Math.min(MAX_WAIT_MS, Math.max(200, next - now + 25)) : MAX_WAIT_MS
  alertTimer = setTimeout(() => void checkAlerts(), wait)
}

/** Settings changed (the reminder switch): look again. */
export function refreshDailiesAlert(): void {
  planAlert()
}

export function initGamebook(): void {
  const guard =
    <A extends unknown[]>(fn: (key: string, ...a: A) => Promise<void>) =>
    (e: Electron.IpcMainInvokeEvent, key: unknown, ...a: A): Promise<void> | void => {
      const k = cleanBookKey(key)
      if (isNovaSender(e.sender) && k) return fn(k, ...a)
    }
  ipcMain.handle('gamebook:get', (e) => (isNovaSender(e.sender) ? getGamebook() : null))
  ipcMain.handle(
    'gamebook:notes',
    guard((key, text: unknown) => (typeof text === 'string' ? setNotes(key, text) : Promise.resolve()))
  )
  ipcMain.handle(
    'gamebook:dailies',
    guard((key, dailies: unknown) => setDailies(key, dailies))
  )
  ipcMain.handle(
    'gamebook:tick',
    guard((key, id: unknown, done: unknown) =>
      typeof id === 'string' && id.length <= 40 ? tick(key, id, done === true) : Promise.resolve()
    )
  )
  void load().then(() => {
    lastCheck = Date.now()
    planAlert()
  })
  powerMonitor.on('resume', () => void checkAlerts())
  powerMonitor.on('unlock-screen', () => void checkAlerts())
  app.on('will-quit', flushSync)
}
