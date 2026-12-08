// Habit tracker (3.0): <data>\checkins.json, owned by main (like gamebook.ts). Every change is cleaned, sent to
// every window as 'checkins:changed' and written 400 ms later (atomic, serialized; flushed on quit).
// Optional reminder per habit (remindAt, none by default): one Windows notification at that time if the habit is
// meant for today and isn't done yet. Like game events, Nova never fires reminders whose time passed while it
// wasn't running (or asleep), so starting Nova in the evening doesn't bring a pile of them.
import { app, ipcMain, powerMonitor } from 'electron'
import { promises as fs, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Checkins } from '@shared/types'
import { addDays, cleanCheckins, dateOf, dueReminders, withCheck } from '@shared/checkins'
import { paths } from './store'
import { broadcast, isNovaSender } from './windows'
import { showNotification } from './notify'
import { QUIET } from './dev'
import { log } from './log'

const file = (): string => join(paths.root, 'checkins.json')
const SAVE_MS = 400
const CHECK_MS = 30_000
/** Ticks can fix the past (the L widget's dots), but only this far back. */
const BACK_DAYS = 60

let data: Checkins = { version: 1, habits: [], done: {} }
let loaded: Promise<void> | null = null
let saveTimer: ReturnType<typeof setTimeout> | undefined
let dirty = false
let writeChain: Promise<void> = Promise.resolve()

function load(): Promise<void> {
  loaded ??= (async () => {
    try {
      data = cleanCheckins(JSON.parse((await fs.readFile(file(), 'utf8')).trimStart()))
      log(`checkins: ${data.habits.length} habit(s)`)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        log('checkins: unreadable, starting fresh', String(err))
        await fs.rename(file(), join(paths.root, `checkins.unreadable-${Date.now()}.json`)).catch(() => {})
      }
    }
  })()
  return loaded
}

function writeNow(): Promise<void> {
  clearTimeout(saveTimer)
  if (!dirty) return writeChain
  dirty = false
  const json = JSON.stringify(data, null, 2)
  writeChain = writeChain
    .then(async () => {
      const tmp = `${file()}.tmp`
      await fs.writeFile(tmp, json, 'utf8')
      await fs.rename(tmp, file())
    })
    .catch((err) => log('checkins: save failed', String(err)))
  return writeChain
}

function flushSync(): void {
  clearTimeout(saveTimer)
  if (!dirty) return
  dirty = false
  try {
    const tmp = `${file()}.tmp`
    writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
    renameSync(tmp, file())
  } catch (err) {
    log('checkins: save on quit failed', String(err))
  }
}

function change(next: Checkins, tell = true): void {
  if (next === data) return
  data = next
  dirty = true
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void writeNow(), SAVE_MS)
  if (tell) broadcast('checkins:changed', data)
}

export async function getCheckins(): Promise<Checkins> {
  await load()
  return data
}

/** Restore (backup.ts): replace everything. */
export async function replaceCheckins(raw: unknown): Promise<void> {
  await load()
  data = cleanCheckins(raw)
  dirty = true
  await writeNow()
  broadcast('checkins:changed', data)
}

/** Add / edit / remove / reorder habits: the page sends the whole list; dates of removed habits go with them. */
async function setHabits(raw: unknown): Promise<void> {
  await load()
  if (!Array.isArray(raw)) return
  change(cleanCheckins({ ...data, habits: raw }))
}

/** Done / not done on a date (today, or up to BACK_DAYS back; never the future). */
export async function checkHabit(id: string, date: string, done: boolean): Promise<boolean> {
  await load()
  const today = dateOf(Date.now())
  if (date > today || date < addDays(today, -BACK_DAYS)) return false
  if (!data.habits.some((h) => h.id === id)) return false
  change(withCheck(data, id, date, done))
  return true
}

// ---- reminders ------------------------------------------------------------------------------------------------

/** Reminders due up to here were handled (starts at launch: nothing from before Nova started). */
let lastCheck = Date.now()
const hhmm = (ms: number): string => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function checkReminders(): Promise<void> {
  await load()
  const now = Date.now()
  const today = dateOf(now)
  // Only reminder times that fell since the last look (today): asleep or closed at that time = skipped.
  const from = dateOf(lastCheck) === today ? hhmm(lastCheck) : '00:00'
  lastCheck = now
  const due = dueReminders(data, today, hhmm(now)).filter((h) => (h.remindAt ?? '') > from || from === '00:00')
  if (!due.length) return
  const reminded = { ...(data.reminded ?? {}) }
  for (const h of due) reminded[h.id] = today
  change({ ...data, reminded }, false)
  const body = due.length === 1 ? `Time for ${due[0].name}.` : `Still to do today: ${due.map((h) => h.name).join(', ')}.`
  log('habit reminder:', `${due.length} habit(s)`)
  if (!QUIET) showNotification('Habits', body, false)
}

export function initCheckins(): void {
  ipcMain.handle('checkins:get', (e) => (isNovaSender(e.sender) ? getCheckins() : null))
  ipcMain.handle('checkins:habits', (e, habits: unknown) =>
    isNovaSender(e.sender) ? setHabits(habits) : undefined
  )
  ipcMain.handle('checkins:check', (e, id: unknown, date: unknown, done: unknown) => {
    if (!isNovaSender(e.sender) || typeof id !== 'string' || typeof date !== 'string') return false
    return checkHabit(id, date, done === true)
  })
  void load().then(() => {
    lastCheck = Date.now()
  })
  setInterval(() => void checkReminders(), CHECK_MS)
  // After sleep: whatever came due while asleep is skipped (lastCheck jumps to now).
  powerMonitor.on('resume', () => {
    lastCheck = Date.now()
  })
  app.on('will-quit', flushSync)
}
