// Long-term play history (2.5): one small summary per finished day in <userData>\activity-history.json, kept 400 days
// (shared/history.ts HISTORY_DAYS), on this PC only. activity.json now keeps just the last 14 days in full, so its
// every-minute save stays small; this file is written about once a day, when a day is finished. It feeds the weekly
// recap card and the Rewind ('history:week' / 'history:period'), which add Steam achievements and captures from
// their own files for the period.
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fs, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { GameSession, LibraryGame, PeriodRecap } from '@shared/types'
import {
  addDays,
  dayStart,
  HISTORY_DAYS,
  localDate,
  monthRange,
  periodTotals,
  previousRange,
  RECENT_DAYS,
  summarizeDay,
  weekRange,
  yearRange,
  type DayInput,
  type DaySummary,
  type PeriodKind
} from '@shared/history'
import { paths } from './store'
import { scanGames } from './scanners/games'
import { achievementsBetween } from './scanners/achievements'
import { steamWideArt } from './scanners/steam'
import { capturesInRange } from './captures'
import { isNovaSender } from './windows'
import { DRY_LAUNCH } from './dev'
import { log } from './log'

type NameInfo = { name: string; icon?: string; cover?: string; isGame?: boolean }

interface HistoryFile {
  version: 1
  days: Record<string, DaySummary>
  /** Names and art of every key the summaries mention (apps and games may leave the PC). */
  names: Record<string, NameInfo>
}

/** What activity.ts has right now. */
export interface LiveActivity {
  days: Record<string, DayInput>
  sessions: GameSession[]
  /** Sessions still running: counted up to when they were last seen. */
  open: Record<string, { name: string; start: number; lastSeen: number }>
  names: Record<string, NameInfo>
}

const empty = (): HistoryFile => ({ version: 1, days: {}, names: {} })
let hist: HistoryFile = empty()
let live: (() => LiveActivity) | null = null
const file = (): string => join(paths.root, 'activity-history.json')

function load(): void {
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<HistoryFile>
    hist = {
      version: 1,
      days: raw.days && typeof raw.days === 'object' ? raw.days : {},
      names: raw.names && typeof raw.names === 'object' ? raw.names : {}
    }
  } catch {
    hist = empty()
  }
}

function saveSync(): void {
  try {
    const tmp = `${file()}.tmp`
    writeFileSync(tmp, JSON.stringify(hist), 'utf8')
    renameSync(tmp, file())
  } catch (err) {
    log('history: save failed', String(err))
  }
}

const isGameKey = (names: Record<string, NameInfo>) => (key: string) =>
  key.startsWith('game:') || !!names[key]?.isGame

/** Sessions plus the ones still running (up to when they were last seen). */
function allSessions(a: LiveActivity): Pick<GameSession, 'key' | 'start' | 'end'>[] {
  return [
    ...a.sessions,
    ...Object.entries(a.open).map(([key, o]) => ({ key, start: o.start, end: o.lastSeen }))
  ]
}

/**
 * Summarizes every finished day activity.json still has into the history (and copies the names they mention).
 * Repeatable: a day is summarized again while it is still in activity.json, so a session that ran past midnight or
 * ended after the first summary is picked up the next time. Called at startup and when the date changes, BEFORE
 * activity.json trims its old days.
 */
export function archiveHistory(now = Date.now()): void {
  const a = live?.()
  if (!a) return
  const today = localDate(now)
  const oldest = addDays(today, -RECENT_DAYS)
  const dates = new Set(Object.keys(a.days))
  for (const s of a.sessions)
    for (const d of [localDate(s.start), localDate(s.end)]) if (d >= oldest) dates.add(d)
  const sessions = allSessions(a)
  const isGame = isGameKey(a.names)
  let changed = 0
  for (const date of dates) {
    if (date >= today) continue
    const sum = summarizeDay(date, a.days[date], sessions, isGame)
    if (!sum || JSON.stringify(hist.days[date]) === JSON.stringify(sum)) continue
    hist.days[date] = sum
    changed++
    for (const key of [...Object.keys(sum.apps ?? {}), ...Object.keys(sum.games ?? {})]) {
      const n = a.names[key]
      if (n) hist.names[key] = n
    }
  }
  const cut = addDays(today, -HISTORY_DAYS)
  for (const d of Object.keys(hist.days))
    if (d < cut) {
      delete hist.days[d]
      changed++
    }
  if (changed) {
    saveSync()
    log('history: archived', changed, 'day(s);', Object.keys(hist.days).length, 'in history')
  }
}

export function clearHistory(): void {
  hist = empty()
  saveSync()
}

/** History plus live summaries for the days activity.json still has in full (today included). */
function allDays(now: number): { days: Record<string, DaySummary>; names: Record<string, NameInfo> } {
  const a = live?.()
  if (!a) return { days: hist.days, names: hist.names }
  const days = { ...hist.days }
  const sessions = allSessions(a)
  const isGame = isGameKey(a.names)
  const oldest = addDays(localDate(now), -RECENT_DAYS)
  const dates = new Set(Object.keys(a.days).filter((d) => d >= oldest))
  for (const s of sessions) if (localDate(s.end) >= oldest) dates.add(localDate(s.start)).add(localDate(s.end))
  for (const date of dates) {
    const sum = summarizeDay(date, a.days[date], sessions, isGame)
    if (sum) days[date] = sum
  }
  return { days, names: { ...hist.names, ...a.names } }
}

/** A period's recap: totals from the summaries, art from the library, achievements and captures from their files. */
async function recap(kind: PeriodKind, from: string, to: string): Promise<PeriodRecap | null> {
  const now = Date.now()
  const { days, names } = allDays(now)
  const t = periodTotals(days, from, to)
  if (!t.activeDays) return null
  const [pf, pt] = previousRange(kind, from)
  const prev = periodTotals(days, pf, pt)
  const library = new Map(
    (await scanGames().catch(() => [] as LibraryGame[])).map((g) => [g.key, g])
  )
  const nameOf = (key: string): string => {
    const lk = key.startsWith('game:') ? key.slice(5) : ''
    return library.get(lk)?.name ?? names[key]?.name ?? key.replace(/^\w+:/, '')
  }
  const fromMs = dayStart(from)
  const toMs = dayStart(addDays(to, 1))
  // The top game's wide art for the cards' backgrounds: Steam's own cached hero (local files only).
  const topKey = t.games[0]?.key.startsWith('game:steam:') ? t.games[0].key.slice(11) : ''
  const [ach, caps, topArt] = await Promise.all([
    achievementsBetween(fromMs, toMs).catch(() => []),
    capturesInRange(fromMs, toMs, 6).catch(() => ({ items: [], count: 0 })),
    topKey ? steamWideArt(topKey).catch(() => null) : null
  ])
  return {
    kind,
    from,
    to,
    days: t.days,
    gameSec: t.gameSec,
    trackedSec: t.trackedSec,
    prevGameSec: prev.activeDays ? prev.gameSec : null,
    games: t.games.slice(0, 10).map((g, i) => {
      const lk = g.key.startsWith('game:') ? g.key.slice(5) : undefined
      const lg = lk ? library.get(lk) : undefined
      const n = names[g.key]
      const cover = lg?.cover ?? n?.cover
      const icon = lg?.icon ?? n?.icon
      return {
        key: g.key,
        ...(lg ? { libraryKey: lk } : {}),
        name: nameOf(g.key),
        sec: g.sec,
        sessions: g.sessions,
        longest: g.longest,
        ...(cover ? { cover } : {}),
        ...(icon ? { icon } : {}),
        ...(lg?.hero ? { hero: lg.hero } : i === 0 && topArt?.hero ? { hero: topArt.hero } : {}),
        ...(t.firstTime.includes(g.key) ? { first: true } : {})
      }
    }),
    apps: t.apps.map((x) => ({
      key: x.key,
      name: nameOf(x.key),
      sec: x.sec,
      ...(names[x.key]?.icon ? { icon: names[x.key].icon } : {})
    })),
    sessions: t.sessions,
    longest: t.longest ? { name: nameOf(t.longest.key), sec: t.longest.sec, date: t.longest.date } : null,
    bestDay: t.bestDay,
    streak: t.streak,
    activeDays: t.activeDays,
    focus: t.focus,
    achievements: {
      count: ach.length,
      items: ach.slice(0, 12).map((x) => ({ ...x, game: library.get(x.key)?.name ?? x.key }))
    },
    captures: caps
  }
}

export function initHistory(source: () => LiveActivity): void {
  live = source
  load()

  ipcMain.handle('history:week', (e, back: unknown) => {
    if (!isNovaSender(e.sender)) return null
    const b = typeof back === 'number' && Number.isInteger(back) && back >= 0 && back <= 60 ? back : 1
    const [from, to] = weekRange(localDate(Date.now()), b)
    return recap('week', from, to)
  })
  ipcMain.handle('history:period', (e, p: unknown) => {
    if (!isNovaSender(e.sender) || !p || typeof p !== 'object') return null
    const { kind, year, month } = p as { kind?: unknown; year?: unknown; month?: unknown }
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2200) return null
    if (kind === 'year') return recap('year', ...yearRange(year))
    if (kind === 'month' && typeof month === 'number' && Number.isInteger(month) && month >= 1 && month <= 12)
      return recap('month', ...monthRange(year, month))
    return null
  })
  // The Rewind's summary card as a picture, where the user picks (DRY_LAUNCH: straight into the data folder).
  ipcMain.handle('history:save-image', async (e, rect: unknown, name: unknown) => {
    const win = isNovaSender(e.sender) ? BrowserWindow.fromWebContents(e.sender) : null
    const r = rect as { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null
    if (!win || !r || ![r.x, r.y, r.width, r.height].every((v) => typeof v === 'number' && Number.isFinite(v)))
      return null
    const area = {
      x: Math.max(0, Math.round(r.x as number)),
      y: Math.max(0, Math.round(r.y as number)),
      width: Math.min(4000, Math.max(1, Math.round(r.width as number))),
      height: Math.min(4000, Math.max(1, Math.round(r.height as number)))
    }
    const png = (await e.sender.capturePage(area)).toPNG()
    const base = `${[...String(typeof name === 'string' ? name : 'Nova Rewind')]
      .filter((ch) => ch.charCodeAt(0) >= 32 && !'<>:"/\\|?*'.includes(ch))
      .join('')
      .trim()
      .slice(0, 80) || 'Nova Rewind'}.png`
    let target: string | undefined
    if (DRY_LAUNCH) target = join(paths.root, base)
    else {
      const res = await dialog.showSaveDialog(win, {
        title: 'Save your Rewind',
        defaultPath: join(app.getPath('pictures'), base),
        filters: [{ name: 'PNG picture', extensions: ['png'] }]
      })
      target = res.canceled ? undefined : res.filePath
    }
    if (!target) return null
    await fs.writeFile(target, png)
    log('history: Rewind picture saved', DRY_LAUNCH ? target : '(where the user picked)')
    return base
  })
}
