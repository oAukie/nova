// Loads and saves the user's layout: %APPDATA%\Nova\config.json (+ icons\ folder).
import { app } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import type {
  EventWhen,
  GameEvent,
  GameMeta,
  GroupStep,
  LaunchItem,
  NovaConfig,
  ProfileMeta,
  ProfileSchedule,
  Section
} from '@shared/types'
import {
  cleanHotkey,
  cleanSettings,
  GROUP_DELAYS,
  GROUP_MAX_STEPS,
  SCHEDULE_TIME
} from '@shared/settings'
import { LEFT_OFF_MAX } from '@shared/types'
import { EVENT_HEADS_UP, EVENTS_MAX, onceAt } from '@shared/events'
import { allItems, MAIN_PROFILE, tidyProfiles } from '@shared/profiles'
import { STACK_MAX } from '@shared/stacks'
import { cleanLaunchOptions, withLaunchOptions } from '@shared/launch'
import { cleanPages } from '@shared/layout'
import { configBackupName } from '@shared/configFile'
import { log } from './log'

export const paths = {
  get root(): string {
    return app.getPath('userData')
  },
  get config(): string {
    return join(this.root, 'config.json')
  },
  get icons(): string {
    return join(this.root, 'icons')
  }
}

let current: NovaConfig | null = null
let writeChain: Promise<void> = Promise.resolve()

function defaultConfig(): NovaConfig {
  const folder = (
    name: string,
    path: string,
    glyph: string,
    colors: [string, string]
  ): LaunchItem => ({
    id: randomUUID(),
    kind: 'path',
    name,
    target: path,
    glyph,
    colors
  })
  return {
    version: 3,
    settings: {},
    profiles: [{ id: MAIN_PROFILE, name: 'Main' }],
    activeProfile: MAIN_PROFILE,
    sections: [
      { id: randomUUID(), title: 'Daily', layout: 'tiles', items: [] },
      { id: randomUUID(), title: 'Games', layout: 'covers', items: [] },
      { id: randomUUID(), title: 'Web', layout: 'tiles', items: [] },
      {
        id: randomUUID(),
        title: 'Folders',
        layout: 'tiles',
        items: [
          folder('Desktop', app.getPath('desktop'), 'monitor', ['#34495e', '#6c8197']),
          folder('Documents', app.getPath('documents'), 'file-text', ['#3d5a80', '#6f93c4']),
          folder('Downloads', app.getPath('downloads'), 'download', ['#1f6f8b', '#47b4d8'])
        ]
      }
    ]
  }
}

const STEP_KINDS: GroupStep['kind'][] = ['app', 'game', 'web', 'path']

/** Launch group steps: well-formed, at most GROUP_MAX_STEPS, delays from the allowed list. */
function normalizeSteps(raw: unknown): GroupStep[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (s): s is GroupStep =>
        !!s &&
        typeof s.id === 'string' &&
        typeof s.name === 'string' &&
        typeof s.target === 'string' &&
        STEP_KINDS.includes(s.kind)
    )
    .slice(0, GROUP_MAX_STEPS)
    .map((s) => ({
      id: s.id,
      name: s.name.slice(0, 80),
      kind: s.kind,
      target: s.target,
      ...(typeof s.icon === 'string' ? { icon: s.icon } : {}),
      ...(typeof s.glyph === 'string' ? { glyph: s.glyph } : {}),
      ...(Array.isArray(s.colors) && s.colors.length === 2 ? { colors: s.colors } : {}),
      ...(typeof s.cover === 'string' ? { cover: s.cover } : {}),
      ...(typeof s.startMenuName === 'string' ? { startMenuName: s.startMenuName } : {}),
      delayMs: GROUP_DELAYS.includes(s.delayMs ?? 0) ? (s.delayMs ?? 0) : 0,
      ...cleanLaunchOptions(s.target, s)
    }))
}

function normalizeItem(raw: LaunchItem): LaunchItem {
  let i = raw
  if ('workMode' in i && i.workMode !== 'show' && i.workMode !== 'hide') {
    i = { ...i }
    delete i.workMode
  }
  if ('hotkey' in i) {
    const hotkey = cleanHotkey(i.hotkey)
    if (hotkey !== i.hotkey) {
      i = { ...i }
      if (hotkey) i.hotkey = hotkey
      else delete i.hotkey
    }
  }
  if (i.kind === 'group') i = { ...i, steps: normalizeSteps(i.steps) }
  else if ('steps' in i) {
    i = { ...i }
    delete i.steps
  }
  if (i.kind === 'stack') {
    // 2.6: its tiles are checked like any tile; a stack inside a stack gives up its tiles; no shortcut (it opens in
    // the hub). An empty stack is dropped by normalizeTiles.
    const kids = normalizeTiles(i.items).flatMap((k) =>
      k.kind === 'stack' ? (k.items ?? []) : [k]
    )
    const copy: LaunchItem = { ...i, target: '', items: kids.slice(0, STACK_MAX) }
    delete copy.hotkey
    return copy
  }
  // 2.6: arguments / start folder only for .exe targets, a browser only for websites (cleaned).
  if ('args' in i || 'cwd' in i || 'browser' in i || 'appWindow' in i) i = withLaunchOptions(i, i)
  if (!('items' in i)) return i
  const copy = { ...i }
  delete copy.items
  return copy
}

/** Well-formed tiles (id, name and target strings), normalized; stacks with no tiles left are dropped. */
function normalizeTiles(raw: unknown): LaunchItem[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (i): i is LaunchItem =>
        !!i &&
        typeof i.id === 'string' &&
        typeof i.name === 'string' &&
        typeof i.target === 'string'
    )
    .map(normalizeItem)
    .filter((i) => i.kind !== 'stack' || (i.items?.length ?? 0) > 0)
}

function normalizeSchedule(raw: unknown): ProfileSchedule | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const s = raw as Partial<ProfileSchedule>
  if (typeof s.start !== 'string' || typeof s.end !== 'string') return undefined
  if (!SCHEDULE_TIME.test(s.start) || !SCHEDULE_TIME.test(s.end)) return undefined
  const days = Array.isArray(s.days)
    ? [
        ...new Set(s.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))
      ].sort()
    : []
  return { on: s.on === true, days, start: s.start, end: s.end }
}

/** Game events: well-formed, a real date or at least one weekday, an allowed heads-up, at most EVENTS_MAX. */
function normalizeEvents(raw: unknown): GameEvent[] {
  if (!Array.isArray(raw)) return []
  const out: GameEvent[] = []
  for (const e of raw as Partial<GameEvent>[]) {
    if (!e || typeof e.id !== 'string' || !/^[\w-]{1,40}$/.test(e.id)) continue
    if (typeof e.name !== 'string' || !e.name.trim()) continue
    const w = e.when as Partial<EventWhen> | undefined
    let when: EventWhen | null = null
    if (w?.kind === 'once' && typeof w.at === 'string' && Number.isFinite(onceAt(w.at))) {
      when = { kind: 'once', at: w.at }
    } else if (w?.kind === 'weekly' && typeof w.time === 'string' && SCHEDULE_TIME.test(w.time)) {
      const days = Array.isArray(w.days)
        ? [
            ...new Set(w.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))
          ].sort()
        : []
      if (days.length) when = { kind: 'weekly', days, time: w.time }
    }
    if (!when) continue
    out.push({
      id: e.id,
      name: e.name.trim().slice(0, 60),
      when,
      headsUp: EVENT_HEADS_UP.includes(e.headsUp ?? 0) ? (e.headsUp ?? 0) : 0,
      ...(typeof e.itemId === 'string' && /^[\w:.-]{1,80}$/.test(e.itemId)
        ? { itemId: e.itemId }
        : {}),
      ...(e.reminder === 'note' || e.reminder === 'timer' ? { reminder: e.reminder } : {})
    })
  }
  return out.slice(0, EVENTS_MAX)
}

function normalizeSections(raw: unknown): Section[] {
  return Array.isArray(raw)
    ? raw
        .filter((s): s is Section => !!s && typeof s.id === 'string' && typeof s.title === 'string')
        .map((s) => ({
          id: s.id,
          title: s.title,
          layout: s.layout === 'covers' ? 'covers' : 'tiles',
          items: normalizeTiles(s.items)
        }))
    : []
}

function normalizeProfiles(raw: unknown): ProfileMeta[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: ProfileMeta[] = []
  for (const p of raw as Partial<ProfileMeta>[]) {
    if (!p || typeof p.id !== 'string' || !/^[\w-]{1,40}$/.test(p.id) || seen.has(p.id)) continue
    seen.add(p.id)
    const schedule = normalizeSchedule(p.schedule)
    out.push({
      id: p.id,
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 40) : 'Profile',
      ...(typeof p.glyph === 'string' ? { glyph: p.glyph } : {}),
      ...(typeof p.accent === 'string' ? { accent: p.accent } : {}),
      ...(typeof p.look === 'string' && /^[\w:.-]{1,80}$/.test(p.look) ? { look: p.look } : {}),
      ...(p.workMode === true ? { workMode: true } : {}),
      ...(schedule ? { schedule } : {}),
      sections: normalizeSections(p.sections),
      // Cleaned in normalizeConfig, once the active profile's sections are known (shared/layout.ts cleanPages).
      ...(p.pages !== undefined ? { pages: p.pages } : {})
    })
  }
  return out.slice(0, 12)
}

const BACKLOG = new Set(['playing', 'next', 'finished', 'dropped'])
const GAMES_MAX = 2000

/** Per-game backlog status (2.4): known statuses and plausible keys only. */
function normalizeGames(raw: unknown): Record<string, GameMeta> {
  const out: Record<string, GameMeta> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [key, v] of Object.entries(raw as Record<string, Partial<GameMeta>>).slice(
    0,
    GAMES_MAX
  )) {
    if (!/^(steam|epic|xbox|riot):[\w.!-]{1,200}$/.test(key) || !v || typeof v !== 'object')
      continue
    const status = typeof v.status === 'string' && BACKLOG.has(v.status) ? v.status : undefined
    const left = v.leftOff
    const text =
      left && typeof left === 'object' && typeof left.text === 'string'
        ? left.text.replace(/\s+/g, ' ').trim().slice(0, LEFT_OFF_MAX)
        : ''
    const leftOff =
      text && typeof left?.at === 'number' && Number.isFinite(left.at)
        ? { text, at: left.at }
        : undefined
    if (!status && !leftOff) continue
    out[key] = {
      ...(status ? { status } : {}),
      ...(status && typeof v.statusAt === 'number' && Number.isFinite(v.statusAt)
        ? { statusAt: v.statusAt }
        : {}),
      ...(leftOff ? { leftOff } : {})
    }
  }
  return out
}

/** Accepts anything shaped roughly right (including the version 1 format); drops broken entries instead of failing. */
export function normalizeConfig(raw: unknown): NovaConfig {
  const obj = (raw ?? {}) as Partial<NovaConfig>
  let profiles = normalizeProfiles(obj.profiles)
  if (!profiles.length) profiles = [{ id: MAIN_PROFILE, name: 'Main' }]
  const active =
    typeof obj.activeProfile === 'string' && profiles.some((p) => p.id === obj.activeProfile)
      ? obj.activeProfile
      : profiles[0].id
  const events = normalizeEvents(obj.events)
  const games = normalizeGames(obj.games)
  const sections = normalizeSections(obj.sections)
  const settings = cleanSettings(obj.settings)
  // 3.0: every profile's pages, made valid against its own sections (a 2.x file gets its old layout as page 1).
  const withPages = tidyProfiles(profiles, active).map((p) => ({
    ...p,
    pages: cleanPages(p.pages, p.id === active ? sections : (p.sections ?? []), settings)
  }))
  return {
    version: 3,
    sections,
    settings,
    profiles: withPages,
    activeProfile: active,
    ...(events.length ? { events } : {}),
    ...(Object.keys(games).length ? { games } : {})
  }
}

export async function loadConfig(): Promise<NovaConfig> {
  await fs.mkdir(paths.icons, { recursive: true })
  try {
    const text = await fs.readFile(paths.config, 'utf8')
    const raw = JSON.parse(text) as { version?: number }
    // First start of a new major version: keep the old file once (flag wx), in case anyone goes back. 3.1: a file
    // from a NEWER Nova is kept as config.v<N>-backup.json (not mistaken for a version 1 file).
    const keep = configBackupName(raw?.version)
    if (keep) {
      const backup = join(paths.root, keep.name)
      await fs.writeFile(backup, text, { encoding: 'utf8', flag: 'wx' }).catch(() => {})
      if (keep.newer)
        log(`config: written by a newer Nova (version ${raw?.version}); kept a copy as ${keep.name}`)
      else log('config: upgrading from version', raw?.version, `(kept a copy as ${keep.name})`)
    }
    current = normalizeConfig(raw)
    // Write the upgraded file at once, so the next start doesn't upgrade (and log) it again.
    if (keep) await saveConfig(current)
    log(
      'config loaded',
      paths.config,
      current.sections.map((s) => `${s.title}:${s.items.length}`).join(' '),
      `profiles: ${current.profiles.map((p) => p.name).join(', ')} (active ${current.activeProfile})`
    )
  } catch (err) {
    log('config load failed', paths.config, (err as NodeJS.ErrnoException).code ?? '', err)
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      // Keep the unreadable file for recovery rather than silently overwriting it.
      await fs
        .rename(paths.config, join(paths.root, `config.unreadable-${Date.now()}.json`))
        .catch(() => {})
    }
    current = defaultConfig()
    await saveConfig(current)
  }
  return current
}

export function getConfig(): NovaConfig {
  if (!current) throw new Error('Config not loaded yet')
  return current
}

/** A tile by id, in any profile (the active one first), so the dock and launch references work everywhere. */
export function findItem(id: string): LaunchItem | undefined {
  return allItems(getConfig()).find((i) => i.id === id)
}

type SaveHook = (prev: NovaConfig | null, next: NovaConfig) => void
const saveHooks: SaveHook[] = []

/** Runs after every config change, whoever made it (the UI, a profile switch, a restore). */
export function onConfigSaved(hook: SaveHook): void {
  saveHooks.push(hook)
}

/** Resolves once every config write so far is on disk (before quitting). */
export function configWritten(): Promise<void> {
  return writeChain.catch(() => {})
}

/** Updates the in-memory copy immediately, then writes to disk atomically (writes are serialized). */
export function saveConfig(next: unknown): Promise<void> {
  const prev = current
  current = normalizeConfig(next)
  for (const hook of saveHooks) {
    try {
      hook(prev, current)
    } catch (err) {
      log('config save hook failed', String(err))
    }
  }
  const json = JSON.stringify(current, null, 2)
  writeChain = writeChain.then(async () => {
    const tmp = `${paths.config}.tmp`
    await fs.writeFile(tmp, json, 'utf8')
    await fs.rename(tmp, paths.config)
  })
  return writeChain
}
