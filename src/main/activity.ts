// Which apps and games are running, and what Nova does with that:
//   - the dots on tiles (looked at every 3 s, only while Nova or the dock is on screen)
//   - screen time: how long each app was open per day (every 15 s in the background, while it's switched on)
//   - game sessions for the session recap, and the profile auto-switch while a game runs (background too)
//   - whether something full-screen is in front (the dock hides itself)
//
// resources/running-helper.ps1 lists running program paths (a read-only process snapshot). Matching:
//   - app with a known program (Start menu shortcut or a pinned .exe): same file name in that program's folder or below
//   - Store app (AppID "Name_publisher!App"): a process inside its WindowsApps package folder
//   - game: any process inside the game's install folder (Steam / Epic library)
// Websites and folders never get a dot. Everything is stored in <userData>\activity.json, on this PC only.
import { app, ipcMain, powerMonitor } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { promises as fs, readFileSync, renameSync, writeFileSync } from 'fs'
import { join, win32 as path } from 'path'
import { randomUUID } from 'crypto'
import type {
  ActivitySummary,
  ActivityTimeline,
  GameSession,
  LaunchItem,
  LibraryGame,
  PanelGame,
  ScreenTimeApp,
  SessionRecap,
  StartApp,
  UnlockNotice
} from '@shared/types'
import { gameKey, libraryKeyOf, NOT_A_GAME } from '@shared/games'
import { withDefaults } from '@shared/settings'
import { allItems } from '@shared/profiles'
import { pagesOf, placedKeys } from '@shared/layout'
import { addTimelineSpan, timelineHours } from '@shared/timeline'
import { getConfig, paths } from './store'
import { scanStartApps } from './scanners/apps'
import { scanGames } from './scanners/games'
import { switchProfile } from './profiles'
import { anyViewing, broadcast, isNovaSender, liveFeed, onViewersChange } from './windows'
import { log } from './log'
import { capturesBetween } from './captures'
import { forgetAchievementCounts, unlocksBetween } from './scanners/achievements'
import { archiveHistory, clearHistory, initHistory } from './history'
import { clearHabits, noteGameSession } from './habits'
import { RECENT_DAYS } from '@shared/history'
import { showNotification } from './notify'
import { FAST_EVENTS, NEVER_AWAY, QUIET } from './dev'
import { DEMO, demoPlaying } from './demo'
import { bookKeysNow } from './gamebook'
import helperScript from '../../resources/running-helper.ps1?asset&asarUnpack'

const FAST_MS = 3000
const SLOW_MS = 15000
/** Longer than this between two looks (sleep, a stall, Nova closed): not counted. */
const MAX_GAP_MS = 90_000
/** A game not seen for this long has closed. */
const SESSION_END_MS = 30_000
/** Shorter runs aren't sessions (a launcher blip, a crash on start). */
const SESSION_MIN_MS = 120_000
/** Open sessions older than this when Nova starts are closed (Nova wasn't running to see the end). */
const STALE_OPEN_MS = 5 * 60_000
/** Days kept in full here; older ones live on as small summaries in activity-history.json (history.ts, 2.5). */
const KEEP_DAYS = RECENT_DAYS
const KEEP_SESSIONS = 200
/** Recap cards are offered for sessions that ended this recently. */
const RECAP_DAYS = 3
const SAVE_EVERY_MS = 60_000
/** Day timeline (3.0): no input for this long and no game or full-screen window in front = away, not counted. */
const IDLE_S = 300
const PUSH_EVERY_MS = 60_000
/** While Nova is on screen and a Steam game runs: look for new achievements this often (2.5). */
const UNLOCK_CHECK_MS = 30_000

type Matcher = (paths: string[]) => boolean

const lower = (s: string): string => s.toLowerCase()

function exeMatcher(exe: string): Matcher | null {
  const full = lower(path.normalize(exe))
  if (!/^[a-z]:\\.+\.exe$/.test(full)) return null
  const dir = path.dirname(full) + '\\'
  const name = path.basename(full)
  return (paths) =>
    paths.some((p) => p === full || (p.startsWith(dir) && path.basename(p) === name))
}

function folderMatcher(folder: string): Matcher | null {
  const dir = lower(path.normalize(folder)).replace(/\\?$/, '\\')
  if (!/^[a-z]:\\.+\\$/.test(dir)) return null
  return (paths) => paths.some((p) => p.startsWith(dir))
}

/** Store apps: "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App" runs from WindowsApps\Microsoft.WindowsCalculator_<ver>_..._8wekyb3d8bbwe\. */
function packageMatcher(appId: string): Matcher | null {
  const m = /^(.+)_([a-z0-9]{13})!/i.exec(appId)
  if (!m) return null
  const pkg = `\\windowsapps\\${lower(m[1])}_`
  const pub = `_${lower(m[2])}\\`
  return (paths) => paths.some((p) => p.includes(pkg) && p.includes(pub))
}

/** The dot on one tile. */
function matcherFor(
  item: LaunchItem,
  apps: Map<string, StartApp>,
  games: Map<string, LibraryGame>
): Matcher | null {
  if (item.kind === 'web' || item.kind === 'group') return null
  const key = gameKey(item.target)
  if (key) {
    const dir = games.get(key)?.installDir
    return dir ? folderMatcher(dir) : null
  }
  // A plain "C:\...\x.exe" target matches directly. Start menu IDs like "{7C5A40EF-…}\Steam\Steam.exe" also end in
  // .exe but start with a known-folder GUID, so they fall through to the Start app's resolved program below.
  const direct = /\.exe$/i.test(item.target) ? exeMatcher(item.target) : null
  if (direct) return direct
  if (item.kind === 'path') return null // folders and documents
  // An Xbox / Riot game pinned from the Start menu: any process in its install folder.
  const linked = libraryKeyOf(item.target, [...games.values()])
  const linkedDir = linked ? games.get(linked)?.installDir : undefined
  if (linkedDir) return folderMatcher(linkedDir)
  const a = apps.get(lower(item.target))
  if (a?.exe) return exeMatcher(a.exe)
  return packageMatcher(item.target)
}

/** Something screen time can count: a Start menu app, a library game, or a pinned program. */
interface Trackable {
  key: string
  name: string
  icon?: string
  cover?: string
  isGame: boolean
  gameKey?: string
  match: Matcher
}

/** Web apps of a browser share its exe; the browser's own shortcut is the better name for it. */
const webAppScore = (a: StartApp): number => (/_crx_|\.webapp|!pwa/i.test(a.appId) ? 1 : 0)

function buildTrackables(apps: StartApp[], games: LibraryGame[], items: LaunchItem[]): Trackable[] {
  const out: Trackable[] = []
  const self = lower(process.execPath)
  const winDir = lower(process.env['SystemRoot'] ?? 'C:\\Windows').replace(/\\?$/, '\\')
  const skip = (exe: string): boolean => exe === self || exe.startsWith(winDir) // Nova itself, Windows' own tools

  for (const g of games) {
    const m = g.installDir ? folderMatcher(g.installDir) : null
    // A tool from a game library (a wallpaper app, a runtime) counts like any other program, not as a game.
    const isGame = !NOT_A_GAME.test(g.name)
    if (m)
      out.push({
        key: `game:${g.key}`,
        name: g.name,
        cover: g.cover,
        icon: g.icon,
        isGame,
        ...(isGame ? { gameKey: g.key } : {}),
        match: m
      })
  }
  const byExe = new Map<string, StartApp>()
  for (const a of apps) {
    if (a.isGame || !a.exe) continue
    const exe = lower(path.normalize(a.exe))
    if (skip(exe)) continue
    const prev = byExe.get(exe)
    if (
      !prev ||
      webAppScore(a) < webAppScore(prev) ||
      (webAppScore(a) === webAppScore(prev) && a.appId.length < prev.appId.length)
    )
      byExe.set(exe, a)
  }
  for (const [exe, a] of byExe) {
    const m = exeMatcher(exe)
    if (m)
      out.push({
        key: `app:${lower(a.appId)}`,
        name: a.name,
        icon: a.icon,
        isGame: false,
        match: m
      })
  }
  const packages = new Set<string>()
  for (const a of apps) {
    if (a.exe || a.isGame) continue
    const pkg = /^(.+)_[a-z0-9]{13}!/i.exec(a.appId)?.[1]
    const m = pkg ? packageMatcher(a.appId) : null
    if (!pkg || !m || packages.has(lower(pkg))) continue
    packages.add(lower(pkg))
    out.push({ key: `app:${lower(a.appId)}`, name: a.name, icon: a.icon, isGame: false, match: m })
  }
  for (const i of items) {
    if (!/\.exe$/i.test(i.target)) continue
    const exe = lower(path.normalize(i.target))
    if (byExe.has(exe) || skip(exe)) continue
    const m = exeMatcher(exe)
    if (!m) continue
    byExe.set(exe, { name: i.name, appId: exe, isGame: false })
    out.push({ key: `exe:${exe}`, name: i.name, icon: i.icon, isGame: i.kind === 'game', match: m })
  }
  return out
}

interface DayData {
  /** Seconds with at least one tracked app open. */
  tracked: number
  apps: Record<string, number>
  /** Finished focus rounds and their minutes (2.5, for the weekly recap / Rewind). */
  focus?: { n: number; m: number }
  /**
   * Day timeline (3.0): for each hour 0–23, seconds per program in front (a tile/app key, 'nova', or 'other').
   * Only the 14 recent days keep it; the long-term history never does.
   */
  hours?: Record<string, number>[]
}

interface ActivityFile {
  version: 1
  days: Record<string, DayData>
  names: Record<string, { name: string; icon?: string; cover?: string; isGame?: boolean }>
  sessions: GameSession[]
  /** Game sessions in progress, by gameKey. */
  open: Record<string, { name: string; start: number; lastSeen: number }>
  /** The day (YYYY-MM-DD) the game-time reminder last went off: it fires once a day. */
  limitNotified?: string
}

const pad = (n: number): string => String(n).padStart(2, '0')
const localDate = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const daysBack = (now: number, n: number): string => {
  const d = new Date(now)
  d.setDate(d.getDate() - n)
  return localDate(d.getTime())
}

const empty = (): ActivityFile => ({ version: 1, days: {}, names: {}, sessions: [], open: {} })

let data: ActivityFile = empty()
let dirty = false
let refresh: (() => void) | null = null
let dockWatching = false
/** Monitors with a full-screen window on top (a game, a video), as each monitor's centre in real pixels. */
export interface Fullscreen {
  on: boolean
  monitors: { x: number; y: number }[]
}
let fullscreen: Fullscreen = { on: false, monitors: [] }
const sameFullscreen = (a: Fullscreen, b: Fullscreen): boolean =>
  a.monitors.length === b.monitors.length &&
  a.monitors.every((m, i) => m.x === b.monitors[i].x && m.y === b.monitors[i].y)
const fullscreenHooks = new Set<(fs: Fullscreen) => void>()

/** After a config save: re-match tiles and maybe change how often the helper looks. */
/** One game's play sessions, newest first (the game page's chart). */
export function sessionsOf(key: string): { start: number; end: number }[] {
  return data.sessions.filter((s) => s.key === key).map((s) => ({ start: s.start, end: s.end }))
}

export function refreshActivity(): void {
  refresh?.()
}

/** The dock is open: look every 3 s so it can hide quickly when a game goes full screen. */
export function setDockWatching(on: boolean): void {
  if (dockWatching === on) return
  dockWatching = on
  refresh?.()
}

/** The in-game panel (3.0) is open: look every 3 s, and say when the game being played changes. */
let panelWatching = false
let pickGame: () => PanelGame | null = () => null
const gameHooks = new Set<() => void>()

export function setPanelWatching(on: boolean): void {
  if (panelWatching === on) return
  panelWatching = on
  refresh?.()
}

/** What's being played right now (the panel's header): null when nothing Nova knows is running. */
export const currentGame = (): PanelGame | null => (DEMO ? demoPlaying() : pickGame())

export function onCurrentGameChange(cb: () => void): () => void {
  gameHooks.add(cb)
  return () => gameHooks.delete(cb)
}

/** The profile that was in use before a game switched to the gaming profile (null when no game switch is active). */
let switchedFrom: string | null = null
/** A game has switched profiles and will switch back when it closes (the profile schedule waits for that). */
export const gameSwitchActive = (): boolean => switchedFrom !== null

export const getFullscreen = (): Fullscreen => fullscreen
export function onFullscreenChange(cb: (fs: Fullscreen) => void): () => void {
  fullscreenHooks.add(cb)
  return () => fullscreenHooks.delete(cb)
}

const file = (): string => join(paths.root, 'activity.json')

function load(): void {
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<ActivityFile>
    data = {
      version: 1,
      days: raw.days && typeof raw.days === 'object' ? raw.days : {},
      names: raw.names && typeof raw.names === 'object' ? raw.names : {},
      sessions: Array.isArray(raw.sessions)
        ? raw.sessions.filter((s) => s && typeof s.key === 'string')
        : [],
      open: raw.open && typeof raw.open === 'object' ? raw.open : {},
      ...(typeof raw.limitNotified === 'string' ? { limitNotified: raw.limitNotified } : {})
    }
  } catch {
    data = empty()
  }
  const now = Date.now()
  // Sessions Nova didn't see end (it was closed, or the PC slept): close them where they were last seen.
  for (const [key, o] of Object.entries(data.open))
    if (now - o.lastSeen > STALE_OPEN_MS) closeSession(key, o)
  // Finished days go into the long-term history first (2.5); then only the last KEEP_DAYS stay here.
  archiveHistory(now)
  trimDays(now)
}

/** Days older than KEEP_DAYS leave activity.json (they were summarized into the history first). */
function trimDays(now: number): void {
  const oldest = daysBack(now, KEEP_DAYS)
  for (const d of Object.keys(data.days))
    if (d < oldest) {
      delete data.days[d]
      dirty = true
    }
}

/** A focus round ran its full length (timer.ts): counted for today (2.5). */
export function recordFocus(minutes: number): void {
  const day = (data.days[localDate(Date.now())] ??= { tracked: 0, apps: {} })
  day.focus = { n: (day.focus?.n ?? 0) + 1, m: (day.focus?.m ?? 0) + Math.max(0, Math.round(minutes)) }
  dirty = true
}

function closeSession(key: string, o: ActivityFile['open'][string]): boolean {
  delete data.open[key]
  dirty = true
  if (o.lastSeen - o.start < SESSION_MIN_MS) return false
  data.sessions.unshift({ id: randomUUID(), key, name: o.name, start: o.start, end: o.lastSeen })
  data.sessions = data.sessions.slice(0, KEEP_SESSIONS)
  log('activity: session', o.name, Math.round((o.lastSeen - o.start) / 60_000), 'min')
  void noteGameSession(key, o.start).catch(() => {})
  return true
}

async function save(): Promise<void> {
  if (!dirty) return
  dirty = false
  const tmp = `${file()}.tmp`
  await fs.writeFile(tmp, JSON.stringify(data), 'utf8')
  await fs.rename(tmp, file())
}

function saveSync(): void {
  if (!dirty) return
  try {
    const tmp = `${file()}.tmp`
    writeFileSync(tmp, JSON.stringify(data), 'utf8')
    renameSync(tmp, file())
    dirty = false
  } catch {
    /* best effort on quit */
  }
}

function toApps(apps: Record<string, number>): ScreenTimeApp[] {
  return Object.entries(apps)
    .filter(([, s]) => s >= 60)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([key, seconds]) => {
      const n = data.names[key]
      return {
        key,
        seconds: Math.round(seconds),
        name: n?.name ?? key,
        icon: n?.icon,
        cover: n?.cover,
        isGame: n?.isGame
      }
    })
}

function summary(): ActivitySummary {
  const now = Date.now()
  const today = data.days[localDate(now)]
  const days: { date: string; tracked: number }[] = []
  const weekApps: Record<string, number> = {}
  for (let i = 6; i >= 0; i--) {
    const date = daysBack(now, i)
    const d = data.days[date]
    days.push({ date, tracked: Math.round(d?.tracked ?? 0) })
    if (d) for (const [k, s] of Object.entries(d.apps)) weekApps[k] = (weekApps[k] ?? 0) + s
  }
  return {
    tracking: trackingOn(),
    today: {
      tracked: Math.round(today?.tracked ?? 0),
      apps: toApps(today?.apps ?? {}),
      focus: { rounds: today?.focus?.n ?? 0, minutes: today?.focus?.m ?? 0 }
    },
    week: { days, apps: toApps(weekApps) },
    sessions: data.sessions.slice(0, 20),
    playing: Object.entries(data.open).map(([key, o]) => ({ key, name: o.name, start: o.start })),
    ...(timelineOn() ? { timeline: timeline(now) } : {})
  }
}

/** Today's and yesterday's hours for the Day timeline widget, with the names of what's in them. */
function timeline(now: number): ActivityTimeline {
  const today = timelineHours(data.days[localDate(now)]?.hours)
  const yesterday = timelineHours(data.days[daysBack(now, 1)]?.hours)
  const names: ActivityTimeline['names'] = {}
  for (const h of [...today, ...yesterday])
    for (const key of Object.keys(h)) {
      const n = data.names[key]
      if (n && !names[key]) names[key] = n
    }
  return { hour: new Date(now).getHours(), today, yesterday, names }
}

/** The Day timeline widget is switched on and placed on one of the profiles' pages (cached per config). */
let timelineCache: { config: object; on: boolean } | null = null
function timelineOn(): boolean {
  const c = getConfig()
  if (timelineCache?.config === c) return timelineCache.on
  const on =
    !!withDefaults(c.settings).showTimeline &&
    c.profiles.some((p) => placedKeys(pagesOf(c, p.id)).has('w:timeline'))
  timelineCache = { config: c, on }
  return on
}

function trackingOn(): boolean {
  const s = withDefaults(getConfig().settings)
  return s.showScreenTime || s.showRecap || s.gameLimitMin > 0 || autoSwitchOn() || timelineOn()
}

/** Seconds of games on `date` (from the screen time counts). */
function gameSeconds(date: string): number {
  let total = 0
  for (const [key, sec] of Object.entries(data.days[date]?.apps ?? {}))
    if (data.names[key]?.isGame) total += sec
  return total
}

/** Settings → Widgets → Game-time reminder: one Windows notification a day once today's games pass the limit. */
function checkGameLimit(now: number, limitMin: number): void {
  const date = localDate(now)
  if (data.limitNotified === date) return
  // NOVA_FAST_EVENTS (dev): the limit counts in seconds of play instead of minutes.
  if (gameSeconds(date) < limitMin * (FAST_EVENTS ? 1 : 60)) return
  data.limitNotified = date
  dirty = true
  const body = `You’ve played ${limitMin / 60} h of games today.`
  log('activity: game-time reminder,', body)
  if (!QUIET) showNotification('Game time', body, false)
}

function autoSwitchOn(): boolean {
  const c = getConfig()
  const target = withDefaults(c.settings).gamingProfile
  return !!target && c.profiles.some((p) => p.id === target)
}

export function initActivity(): void {
  initHistory(() => data)
  load()
  let proc: ChildProcessWithoutNullStreams | null = null
  let interval = 0
  let paths: string[] = []
  /** Programs with a real window (W lines): screen time counts these, not tray-only background apps. */
  let windowed: string[] = []
  let apps = new Map<string, StartApp>()
  let games = new Map<string, LibraryGame>()
  let trackables: Trackable[] = []
  let running: Trackable[] = []
  let sentIds = ''
  let lastTick = 0
  let listsLoaded = false
  /** The app lists are read and a process list has been matched against them: only then can a game "close". */
  let matched = false
  /** Day timeline: the program in front (F lines) and what it counts as. '' = nothing (the desktop, unknown). */
  let foreground = ''
  let front: { key: string; track: Trackable | null } = { key: '', track: null }
  let locked = false
  const novaExe = process.execPath.toLowerCase()
  /** When each running program showed up (0 = it was already running when Nova started looking). */
  const firstSeen = new Map<string, number>()
  let firstLook = true
  let gameSignature = ''
  const noteRunning = (): void => {
    if (!trackables.length) return // the lists aren't read yet: nothing can be matched
    const now = Date.now()
    const keys = new Set(running.map((t) => t.key))
    for (const k of [...firstSeen.keys()]) if (!keys.has(k)) firstSeen.delete(k)
    for (const t of running) if (!firstSeen.has(t.key)) firstSeen.set(t.key, firstLook ? 0 : now)
    firstLook = false
  }
  /** Tell the panel when what's being played changes (only while it's open: picking reads every tile). */
  const noteGame = (): void => {
    if (!panelWatching || !gameHooks.size) return
    const g = pickGame()
    const sig = g ? `${g.bookKey}|${g.since ?? ''}` : ''
    if (sig === gameSignature) return
    gameSignature = sig
    for (const h of gameHooks) h()
  }
  pickGame = () => {
    const now = Date.now()
    const today = data.days[localDate(now)]?.apps ?? {}
    const items = allItems(getConfig())
    const fromTrack = (t: Trackable | undefined): Pick<PanelGame, 'since' | 'todaySec'> => {
      if (!t) return {}
      const open = t.gameKey ? data.open[t.gameKey] : undefined
      const since = open?.start ?? firstSeen.get(t.key)
      const sec = today[t.key] ?? 0
      return { ...(since ? { since } : {}), ...(sec >= 60 ? { todaySec: Math.round(sec) } : {}) }
    }
    const found: { game: PanelGame; front: boolean }[] = []
    for (const t of running) {
      if (!t.isGame) continue
      let bookKey = t.gameKey
      if (!bookKey) {
        // A pinned game that's just an exe (exe:<path>): its notebook is the tile's.
        const exe = t.key.slice(4)
        const tile = items.find((i) => i.kind === 'game' && lower(path.normalize(i.target)) === exe)
        if (!tile) continue
        bookKey = `tile:${tile.id}`
      }
      found.push({
        game: {
          bookKey,
          ...(t.gameKey ? { libraryKey: t.gameKey } : {}),
          name: t.name,
          ...(t.icon ? { icon: t.icon } : {}),
          ...(t.cover ? { cover: t.cover } : {}),
          ...fromTrack(t)
        },
        front: front.track?.key === t.key
      })
    }
    if (!found.length) {
      // No game: a pinned program you keep a notebook or dailies for (a game Nova doesn't know as one).
      const keys = bookKeysNow()
      for (const i of items) {
        if (!keys.has(`tile:${i.id}`)) continue
        const m = matcherFor(i, apps, games)
        const hits = m ? paths.filter((p) => m([p])) : []
        if (!hits.length) continue
        const t = running.find((x) => x.match(hits))
        found.push({
          game: {
            bookKey: `tile:${i.id}`,
            name: i.name,
            ...(i.icon ? { icon: i.icon } : {}),
            ...(i.cover ? { cover: i.cover } : {}),
            ...fromTrack(t)
          },
          front: !!foreground && hits.includes(foreground)
        })
      }
    }
    // The one in front, else the newest.
    found.sort((a, b) => Number(b.front) - Number(a.front) || (b.game.since ?? 0) - (a.game.since ?? 0))
    return found[0]?.game ?? null
  }
  const pickFront = (): void => {
    if (!foreground) front = { key: '', track: null }
    else if (foreground === novaExe) front = { key: 'nova', track: null }
    else {
      const one = [foreground]
      // A game's own exe can also be a Start menu app: the game wins.
      const t = trackables.find((x) => x.isGame && x.match(one)) ?? trackables.find((x) => x.match(one))
      front = { key: t?.key ?? 'other', track: t ?? null }
    }
  }

  const rebuild = (): void => {
    trackables = buildTrackables([...apps.values()], [...games.values()], allItems(getConfig()))
    running = paths.length ? trackables.filter((t) => t.match(paths)) : []
    pickFront()
    noteRunning()
    noteGame()
  }

  const sendDots = (): void => {
    const config = getConfig()
    const ids: string[] = []
    if (paths.length)
      for (const item of allItems(config))
        if (matcherFor(item, apps, games)?.(paths)) ids.push(item.id)
    const key = ids.join(',')
    if (key === sentIds) return
    sentIds = key
    broadcast('running:update', ids)
  }

  const loadLists = (): void => {
    if (listsLoaded) return
    listsLoaded = true
    // Both are cached after startup; this never forces a rescan.
    Promise.allSettled([scanStartApps(), scanGames()]).then(([a, g]) => {
      if (a.status === 'fulfilled') apps = new Map(a.value.map((x) => [lower(x.appId), x]))
      if (g.status === 'fulfilled') games = new Map(g.value.map((x) => [x.key, x]))
      rebuild()
      matched = paths.length > 0
      sendDots()
    })
  }

  /** The profile auto-switch: to the gaming profile when a game starts, back when the last one closes. */
  const autoProfile = (): void => {
    const c = getConfig()
    const target = withDefaults(c.settings).gamingProfile
    const playing = Object.keys(data.open).length > 0
    if (playing && autoSwitchOn() && !switchedFrom && c.activeProfile !== target) {
      switchedFrom = c.activeProfile
      switchProfile(target, 'a game started')
    } else if (!playing && switchedFrom) {
      if (c.activeProfile === target) switchProfile(switchedFrom, 'the game closed')
      switchedFrom = null
    }
  }

  const onTick = (fs: Fullscreen): void => {
    const now = Date.now()
    if (!sameFullscreen(fs, fullscreen)) {
      fullscreen = fs
      for (const h of fullscreenHooks) h(fs)
    }
    const elapsed = lastTick ? now - lastTick : 0
    lastTick = now
    const s = withDefaults(getConfig().settings)
    // The game-time reminder needs the counts too, even with the screen time widget off.
    if ((s.showScreenTime || s.gameLimitMin > 0) && elapsed > 0 && elapsed <= MAX_GAP_MS) {
      const date = localDate(now)
      const day = (data.days[date] ??= { tracked: 0, apps: {} })
      const sec = elapsed / 1000
      // "Open" = it has a window (minimized counts); games count while they run.
      const open = running.filter((t) => t.isGame || t.match(windowed))
      if (open.length) day.tracked += sec
      for (const t of open) {
        day.apps[t.key] = (day.apps[t.key] ?? 0) + sec
        data.names[t.key] = {
          name: t.name,
          icon: t.icon,
          cover: t.cover,
          ...(t.isGame ? { isGame: true } : {})
        }
      }
      dirty = true
      if (s.gameLimitMin > 0) checkGameLimit(now, s.gameLimitMin)
    }
    // Day timeline (3.0): the program in front, by hour. Away time (idle 5 min with no game or full-screen window
    // in front, or the screen locked) isn't counted.
    if (front.key && !locked && elapsed > 0 && elapsed <= MAX_GAP_MS && timelineOn()) {
      const away =
        !NEVER_AWAY && powerMonitor.getSystemIdleTime() >= IDLE_S && !front.track?.isGame && !fs.on
      if (!away) {
        addTimelineSpan(now - elapsed, now, front.key, (date) => (data.days[date] ??= { tracked: 0, apps: {} }), localDate)
        const t = front.track
        if (t)
          data.names[t.key] = { name: t.name, icon: t.icon, cover: t.cover, ...(t.isGame ? { isGame: true } : {}) }
        dirty = true
      }
    }
    if (s.showRecap || autoSwitchOn()) {
      let ended = false
      for (const g of running) {
        if (!g.isGame || !g.gameKey) continue
        const o = data.open[g.gameKey]
        if (o) o.lastSeen = now
        else data.open[g.gameKey] = { name: g.name, start: now, lastSeen: now }
        dirty = true
      }
      // Right after Nova starts, nothing has been matched yet: don't end a session that may still be going.
      if (matched)
        for (const [key, o] of Object.entries(data.open))
          if (now - o.lastSeen > SESSION_END_MS && closeSession(key, o)) ended = true
      autoProfile()
      if (ended) broadcast('activity:update', summary())
    }
  }

  const onLine = (line: string): void => {
    if (line.startsWith('P ')) {
      paths = line.slice(2).split('|').filter(Boolean)
      running = trackables.filter((t) => t.match(paths))
      if (trackables.length) matched = true
      noteRunning()
      sendDots()
      noteGame()
    } else if (line.startsWith('W ')) {
      windowed = line.slice(2).split('|').filter(Boolean)
    } else if (line.startsWith('F ')) {
      foreground = line.slice(2).trim()
      pickFront()
      noteGame()
    } else if (line.startsWith('T ')) {
      // "T 0", or "T 1 x,y|x,y" (the centres of monitors with a full-screen window on top)
      const monitors = [...line.slice(4).matchAll(/(-?\d+),(-?\d+)/g)].map((m) => ({
        x: Number(m[1]),
        y: Number(m[2])
      }))
      onTick({ on: line.startsWith('T 1') && monitors.length > 0, monitors })
    }
  }

  const dotsWanted = liveFeed(
    'running',
    () => update(),
    (sender) => sender.send('running:update', sentIds ? sentIds.split(',') : [])
  )
  const summaryWanted = liveFeed(
    'activity',
    () => update(),
    (sender) => sender.send('activity:update', summary())
  )

  const desired = (): number => {
    if (DEMO) return 0 // screenshot mode: only the made-up week in activity.json, nothing real is tracked
    if (dotsWanted() || dockWatching || panelWatching) return FAST_MS
    if (trackingOn()) return SLOW_MS
    return 0
  }

  const start = (ms: number): void => {
    loadLists()
    const p = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        helperScript,
        '-NovaPid',
        String(process.pid),
        '-IntervalMs',
        String(ms)
      ],
      { windowsHide: true }
    )
    proc = p
    interval = ms
    lastTick = 0
    firstLook = true
    let buf = ''
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (chunk: string) => {
      buf += chunk
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (line) onLine(line)
      }
    })
    p.stderr.on('data', (d) => log('running helper stderr:', String(d).trim().slice(0, 300)))
    p.on('error', (err) => log('running helper failed to start:', err.message))
    p.on('exit', () => {
      if (proc === p) proc = null
    })
  }

  const stop = (): void => {
    const p = proc
    if (!p) return
    proc = null
    interval = 0
    p.stdin.end() // the helper exits when its input closes
    setTimeout(() => {
      if (p.exitCode === null) p.kill()
    }, 2000)
  }

  function update(): void {
    const ms = desired()
    if (!ms) return stop()
    if (!proc) return start(ms)
    if (ms !== interval) {
      interval = ms
      if (proc.stdin.writable) proc.stdin.write(`interval ${ms}\n`)
    }
  }

  refresh = () => {
    if (!panelWatching) gameSignature = ''
    rebuild()
    sendDots()
    autoProfile()
    update()
  }

  ipcMain.handle('activity:get', (e) => (isNovaSender(e.sender) ? summary() : null))
  ipcMain.handle('activity:clear', (e) => {
    if (!isNovaSender(e.sender)) return
    // Games still running keep going, but count from now: nothing from before the clear comes back.
    const now = Date.now()
    const open = Object.fromEntries(
      Object.entries(data.open).map(([k, s]) => [k, { ...s, start: now, lastSeen: now }])
    )
    data = { ...empty(), open }
    clearHabits()
    dirty = true
    clearHistory()
    log('activity: history cleared')
    broadcast('activity:update', summary())
    return save()
  })
  ipcMain.handle('activity:recap', async (e): Promise<SessionRecap | null> => {
    if (!isNovaSender(e.sender) || !withDefaults(getConfig().settings).showRecap) return null
    const s = data.sessions.find((x) => !x.seen && Date.now() - x.end < RECAP_DAYS * 86_400_000)
    if (!s) return null
    // Shots from the game, or from no known game, taken while it ran (and a few minutes after).
    const caps = (await capturesBetween(s.start - 60_000, s.end + 5 * 60_000)).filter(
      (c) =>
        !c.gameKey ||
        c.gameKey === s.key ||
        (c.game && c.game.toLowerCase() === s.name.toLowerCase())
    )
    // Right after startup the library may not be read yet.
    const game =
      games.get(s.key) ??
      (await scanGames().catch(() => [] as LibraryGame[])).find((g) => g.key === s.key)
    // Achievements unlocked while it ran (Steam writes the stats file a moment after the game closes).
    const ach = await unlocksBetween(s.key, s.start - 60_000, s.end + 2 * 60_000).catch(() => null)
    return {
      session: s,
      captures: caps.slice(0, 4),
      captureCount: caps.length,
      ...(game?.cover ? { cover: game.cover } : {}),
      ...(game?.hero ? { hero: game.hero } : {}),
      ...(ach?.unlocked.length
        ? { unlocked: ach.unlocked, progress: { done: ach.done, total: ach.total } }
        : {})
    }
  })

  // "Unlocked …" toasts (2.5): only while Nova is on screen, never as a notification over the game. Each running
  // Steam game remembers the newest unlock already announced (starting at its session start).
  const announced = new Map<string, number>()
  let checking = false
  const checkUnlocks = async (): Promise<void> => {
    for (const k of [...announced.keys()]) if (!data.open[k]) announced.delete(k)
    if (checking || !anyViewing()) return
    checking = true
    try {
      for (const [key, o] of Object.entries(data.open)) {
        if (!key.startsWith('steam:')) continue
        const since = announced.get(key) ?? o.start
        const r = await unlocksBetween(key, since, Date.now())
        if (!r) continue
        announced.set(key, Math.max(since, ...r.unlocked.map((u) => u.at)))
        if (!r.unlocked.length) continue
        log('achievements: unlocked', o.name, r.unlocked.map((u) => u.name).join(', '))
        forgetAchievementCounts()
        const notice: UnlockNotice = {
          key,
          game: o.name,
          names: r.unlocked.map((u) => u.name),
          done: r.done,
          total: r.total,
          lastAt: Math.max(...r.unlocked.map((u) => u.at))
        }
        broadcast('achievements:unlocked', notice)
      }
    } catch (err) {
      log('achievements: check failed', String(err))
    } finally {
      checking = false
    }
  }
  setInterval(() => void checkUnlocks(), UNLOCK_CHECK_MS)
  onViewersChange(() => void checkUnlocks())
  ipcMain.on('activity:seen', (e, ids: unknown) => {
    if (!isNovaSender(e.sender) || !Array.isArray(ids)) return
    // Dismissing a recap also puts away older ones (so an older session doesn't pop up next).
    const upTo = Math.max(0, ...data.sessions.filter((s) => ids.includes(s.id)).map((s) => s.end))
    for (const s of data.sessions) if (ids.includes(s.id) || s.end <= upTo) s.seen = true
    dirty = true
    broadcast('activity:update', summary())
  })

  powerMonitor.on('suspend', () => {
    lastTick = 0 // the time asleep is never counted
  })
  powerMonitor.on('lock-screen', () => {
    locked = true
  })
  powerMonitor.on('unlock-screen', () => {
    locked = false
  })
  // A new day: yesterday goes into the long-term history, and days past KEEP_DAYS leave this file.
  let lastDate = localDate(Date.now())
  setInterval(() => {
    const now = Date.now()
    if (localDate(now) !== lastDate) {
      lastDate = localDate(now)
      archiveHistory(now)
      trimDays(now)
    }
    save().catch((err) => log('activity save failed', String(err)))
  }, SAVE_EVERY_MS)
  setInterval(() => {
    if (summaryWanted()) broadcast('activity:update', summary())
  }, PUSH_EVERY_MS)
  app.on('will-quit', () => {
    stop()
    saveSync()
  })
  update()
}
