// Settings defaults and validation, shared by the main process (behavior) and the renderer (looks).
import type { Settings, ShelfId, Theme, WidgetId, WidgetSize } from './types'
import { DEFAULT_SEARCH_SHORTCUTS, cleanSearchShortcuts } from './searchKeys'

export type FullSettings = Required<Settings>

export const DEFAULT_SETTINGS: FullSettings = {
  userName: '',
  accent: 'nova',
  tint: 0.4,
  surface: 'solid',
  tileSize: 'normal',
  showStats: true,
  showNotes: true,
  closeToTray: false,
  // Ctrl+Alt+Space and Ctrl+Shift+O were already taken on the user's PC (other apps' overlays).
  hotkey: 'Control+Alt+O',
  startAtLogin: true,
  intro: 'daily',
  autoUpdate: true,
  showMedia: true,
  mediaStyle: 'expanded',
  mediaSource: 'any',
  mediaHold: '2m',
  mediaGlow: true,
  searchEngine: 'google',
  showRecent: true,
  backgroundImage: '',
  backgroundBlur: 16,
  showRunning: true,
  showTimer: true,
  timerPreset: '25/5',
  timerSound: true,
  showSpotlight: true,
  welcomed: false,
  showScreenTime: true,
  showCaptures: true,
  captureOff: [],
  captureFolders: [],
  showRecap: true,
  showAchievements: true,
  showUpNext: true,
  dockHotkey: '',
  dockWhenMinimized: false,
  dockItems: [],
  gamingProfile: '',
  workDuringFocus: true,
  clockHours: 'auto',
  clockSeconds: false,
  showEvents: true,
  gameLimitMin: 0,
  quickHotkey: 'Control+Alt+K',
  showRecentFiles: true,
  autoBackup: true,
  backupFolder: '',
  closeAsked: false,
  seenVersion: '',
  showWeekly: true,
  showRewind: true,
  weekSeen: '',
  rewindSeen: '',
  shotHotkey: '',
  panelHotkey: 'Control+Alt+G',
  widgetOrder: ['stats', 'timer', 'events', 'screenTime', 'captures', 'notes'],
  widgetSize: {},
  shelfOrder: ['period', 'recap', 'spotlight', 'upNext', 'almost'],
  accentCustom: ['#8b97ff', '#5fe3d6'],
  themes: [],
  accentFollow: false,
  browser: '',
  searchShortcuts: DEFAULT_SEARCH_SHORTCUTS,
  fileSearch: true,
  recentSearches: true,
  dailiesAlert: false,
  showTimeline: false,
  showHabits: false,
  showDailies: false,
  padOpens: true,
  sideScreen: false,
  sideDisplay: '',
  sidePage: ''
}

/** The 2.x widgets: the only ones the old widgetOrder setting (read for the v3 migration) can hold. */
export const LEGACY_WIDGET_IDS: WidgetId[] = ['stats', 'timer', 'events', 'screenTime', 'captures', 'notes']
export const WIDGET_IDS: WidgetId[] = [...LEGACY_WIDGET_IDS, 'timeline', 'habits', 'dailies']
export const SHELF_IDS: ShelfId[] = ['period', 'recap', 'spotlight', 'upNext', 'almost']
const WIDGET_SIZES: WidgetSize[] = ['s', 'm', 'l']

/** A saved order: known ids once each, in the saved order, then any missing ones in their default order. */
export function cleanOrder<T extends string>(raw: unknown, all: readonly T[]): T[] {
  const saved = Array.isArray(raw) ? raw.filter((x): x is T => all.includes(x as T)) : []
  const kept = [...new Set(saved)]
  return [...kept, ...all.filter((id) => !kept.includes(id))]
}

/** Shortcuts offered for the Quick bar (Electron accelerators). '' = off. */
export const QUICK_HOTKEY_CHOICES: { label: string; value: string }[] = [
  { label: 'Off', value: '' },
  { label: 'Ctrl + Alt + K', value: 'Control+Alt+K' },
  { label: 'Ctrl + Alt + Space', value: 'Control+Alt+Space' },
  { label: 'Alt + Shift + Space', value: 'Alt+Shift+Space' },
  { label: 'Ctrl + Shift + Space', value: 'Control+Shift+Space' },
  { label: 'Ctrl + Alt + F', value: 'Control+Alt+F' }
]

const HOTKEY_KEY = /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4]))$/

/**
 * A tile's own shortcut: Ctrl and/or Alt (plus Shift if you like) and a letter, digit or F-key, written as an
 * Electron accelerator ('Control+Alt+1'). Anything else (a bare key, the Windows key, odd spellings) is refused, so a
 * tile can never take over normal typing. Returns the tidy form or undefined.
 */
export function cleanHotkey(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 40) return undefined
  const parts = raw.split('+')
  const key = parts.pop() ?? ''
  const mods = new Set(parts)
  if (mods.size !== parts.length || !HOTKEY_KEY.test(key)) return undefined
  if (![...mods].every((m) => m === 'Control' || m === 'Alt' || m === 'Shift')) return undefined
  if (!mods.has('Control') && !mods.has('Alt')) return undefined
  return [...['Control', 'Alt', 'Shift'].filter((m) => mods.has(m)), key].join('+')
}

/** "Control+Alt+1" → "Ctrl + Alt + 1". */
export function hotkeyLabel(accelerator: string): string {
  return accelerator.replace(/Control/g, 'Ctrl').split('+').join(' + ')
}

/** Shortcuts offered for "copy my last screenshot" (2.5). '' = off. */
export const SHOT_HOTKEY_CHOICES: { label: string; value: string }[] = [
  { label: 'Off', value: '' },
  { label: 'Ctrl + Alt + C', value: 'Control+Alt+C' },
  { label: 'Ctrl + Alt + P', value: 'Control+Alt+P' },
  { label: 'Alt + Shift + C', value: 'Alt+Shift+C' }
]

/** Shortcuts offered for the in-game panel (3.0). '' = off. */
export const PANEL_HOTKEY_CHOICES: { label: string; value: string }[] = [
  { label: 'Off', value: '' },
  { label: 'Ctrl + Alt + G', value: 'Control+Alt+G' },
  { label: 'Ctrl + Alt + J', value: 'Control+Alt+J' },
  { label: 'Alt + Shift + G', value: 'Alt+Shift+G' }
]

/** Game-time reminder choices, in minutes (0 = off). */
export const GAME_LIMITS = [0, 60, 120, 180, 240, 360]

/** Shortcuts offered for the mini dock (Electron accelerators). '' = off. */
export const DOCK_HOTKEY_CHOICES: { label: string; value: string }[] = [
  { label: 'Off', value: '' },
  { label: 'Ctrl + Alt + D', value: 'Control+Alt+D' },
  { label: 'Ctrl + Alt + N', value: 'Control+Alt+N' },
  { label: 'Alt + Shift + D', value: 'Alt+Shift+D' }
]

/** Launch groups: allowed per-step delays (ms) and the most steps a group can have. */
export const GROUP_DELAYS = [0, 1000, 3000, 5000, 10000]
export const GROUP_MAX_STEPS = 12

const ID = /^[\w:.-]{1,80}$/
const ABS_PATH = /^([a-z]:\\|\\\\)[^<>"|?*\0]{1,400}$/i

/** Focus/break/long-break minutes for each timer preset. */
export const TIMER_PRESETS: Record<
  FullSettings['timerPreset'],
  { focus: number; short: number; long: number }
> = {
  '25/5': { focus: 25, short: 5, long: 15 },
  '50/10': { focus: 50, short: 10, long: 20 },
  '90/15': { focus: 90, short: 15, long: 30 }
}

/** A profile schedule's time of day: 'H:MM' or 'HH:MM', 00:00-23:59. */
export const SCHEDULE_TIME = /^([01]?\d|2[0-3]):[0-5]\d$/

/** Background pictures are copied into the icons folder under this pattern. */
export const BACKGROUND_FILE = /^bg-[a-f0-9]{8,40}\.(png|jpe?g|webp|gif|bmp)$/i

/** Hotkeys offered in Settings (Electron accelerator strings). '' = off. */
export const HOTKEY_CHOICES: { label: string; value: string }[] = [
  { label: 'Off', value: '' },
  { label: 'Ctrl + Alt + O', value: 'Control+Alt+O' },
  { label: 'Ctrl + Shift + Space', value: 'Control+Shift+Space' },
  { label: 'Alt + Shift + Space', value: 'Alt+Shift+Space' },
  { label: 'Ctrl + Alt + Space', value: 'Control+Alt+Space' },
  { label: 'Ctrl + Shift + O', value: 'Control+Shift+O' }
]

export const TINT_RANGE = { min: 0.15, max: 0.75 }

/**
 * Window color behind the page for the Solid background. It's the exact color Windows shows behind Nova's glass
 * while Nova isn't the active window (measured: #3f3f3f in dark mode), so Solid looks like an inactive Nova
 * always did, and no longer changes when you click into the window.
 */
export const SOLID_BG = '#3f3f3f'

/** Accent presets (their colors are in shared/theme.ts ACCENTS); 'custom' uses Settings.accentCustom. */
export const ACCENT_KEYS = ['nova', 'ocean', 'mint', 'sunset', 'rose', 'violet', 'mono']
/** Ids of the built-in themes (shared/theme.ts BUILT_IN_THEMES); a saved theme can't take one. */
export const BUILT_IN_THEME_IDS = ['nova', 'midnight', 'aurora', 'ember', 'neon', 'dusk', 'mono']
export const THEMES_MAX = 12
export const THEME_NAME_MAX = 40
const HEX = /^#[0-9a-f]{6}$/i

/** Two '#rrggbb' colors (lower case), else undefined. */
export function cleanColors(v: unknown): [string, string] | undefined {
  return Array.isArray(v) &&
    v.length === 2 &&
    v.every((c) => typeof c === 'string' && HEX.test(c))
    ? [String(v[0]).toLowerCase(), String(v[1]).toLowerCase()]
    : undefined
}

/** A valid theme or null. Unknown accents fall back to Nova's; a picture is only kept for the Picture background. */
export function cleanTheme(raw: unknown): Theme | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const t = raw as Record<string, unknown>
  if (typeof t.id !== 'string' || !ID.test(t.id)) return null
  const name = typeof t.name === 'string' ? t.name.replace(/\s+/g, ' ').trim().slice(0, THEME_NAME_MAX) : ''
  if (!name) return null
  const custom = cleanColors(t.accentCustom)
  const accent =
    t.accent === 'custom'
      ? custom
        ? 'custom'
        : 'nova'
      : typeof t.accent === 'string' && ACCENT_KEYS.includes(t.accent)
        ? t.accent
        : 'nova'
  const surface = t.surface === 'glass' || t.surface === 'image' ? t.surface : 'solid'
  const tint =
    typeof t.tint === 'number' && Number.isFinite(t.tint)
      ? Math.min(TINT_RANGE.max, Math.max(TINT_RANGE.min, Math.round(t.tint * 100) / 100))
      : DEFAULT_SETTINGS.tint
  const out: Theme = { id: t.id, name, accent, surface, tint }
  if (accent === 'custom' && custom) out.accentCustom = custom
  if (surface === 'image') {
    if (typeof t.backgroundImage === 'string' && BACKGROUND_FILE.test(t.backgroundImage))
      out.backgroundImage = t.backgroundImage
    out.backgroundBlur =
      typeof t.backgroundBlur === 'number' && Number.isFinite(t.backgroundBlur)
        ? Math.min(40, Math.max(0, Math.round(t.backgroundBlur)))
        : DEFAULT_SETTINGS.backgroundBlur
  }
  return out
}

/** Keeps only valid values; anything missing or invalid is left out (callers fill defaults). */
export function cleanSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: Settings = {}
  if (typeof s.userName === 'string') out.userName = s.userName.slice(0, 40)
  if (typeof s.accent === 'string' && (ACCENT_KEYS.includes(s.accent) || s.accent === 'custom'))
    out.accent = s.accent
  const accentCustom = cleanColors(s.accentCustom)
  if (accentCustom) out.accentCustom = accentCustom
  if (Array.isArray(s.themes)) {
    const seen = new Set<string>(BUILT_IN_THEME_IDS)
    const themes: Theme[] = []
    for (const raw of s.themes) {
      const t = cleanTheme(raw)
      if (!t || seen.has(t.id)) continue
      seen.add(t.id)
      themes.push(t)
    }
    out.themes = themes.slice(0, THEMES_MAX)
  }
  if (typeof s.tint === 'number' && Number.isFinite(s.tint))
    out.tint = Math.min(TINT_RANGE.max, Math.max(TINT_RANGE.min, s.tint))
  if (s.tileSize === 'compact' || s.tileSize === 'normal' || s.tileSize === 'large')
    out.tileSize = s.tileSize
  for (const key of [
    'showStats',
    'showNotes',
    'closeToTray',
    'startAtLogin',
    'autoUpdate',
    'showMedia',
    'mediaGlow',
    'showRecent',
    'showRunning',
    'showTimer',
    'timerSound',
    'showSpotlight',
    'welcomed',
    'showScreenTime',
    'showCaptures',
    'showRecap',
    'showAchievements',
    'showUpNext',
    'dockWhenMinimized',
    'workDuringFocus',
    'clockSeconds',
    'showEvents',
    'showRecentFiles',
    'autoBackup',
    'closeAsked',
    'showWeekly',
    'showRewind',
    'accentFollow',
    'fileSearch',
    'recentSearches',
    'dailiesAlert',
    'showTimeline',
    'showHabits',
    'showDailies',
    'padOpens',
    'sideScreen'
  ] as const) {
    if (typeof s[key] === 'boolean') out[key] = s[key] as boolean
  }
  if (typeof s.hotkey === 'string' && HOTKEY_CHOICES.some((c) => c.value === s.hotkey))
    out.hotkey = s.hotkey
  if (s.intro === 'daily' || s.intro === 'always' || s.intro === 'off') out.intro = s.intro
  if (s.clockHours === 'auto' || s.clockHours === '12' || s.clockHours === '24')
    out.clockHours = s.clockHours
  if (typeof s.gameLimitMin === 'number' && GAME_LIMITS.includes(s.gameLimitMin))
    out.gameLimitMin = s.gameLimitMin
  if (s.surface === 'solid' || s.surface === 'glass' || s.surface === 'image')
    out.surface = s.surface
  if (
    typeof s.backgroundImage === 'string' &&
    (s.backgroundImage === '' || BACKGROUND_FILE.test(s.backgroundImage))
  )
    out.backgroundImage = s.backgroundImage
  if (typeof s.backgroundBlur === 'number' && Number.isFinite(s.backgroundBlur))
    out.backgroundBlur = Math.min(40, Math.max(0, Math.round(s.backgroundBlur)))
  if (s.timerPreset === '25/5' || s.timerPreset === '50/10' || s.timerPreset === '90/15')
    out.timerPreset = s.timerPreset
  if (s.mediaStyle === 'expanded' || s.mediaStyle === 'compact') out.mediaStyle = s.mediaStyle
  if (s.mediaSource === 'any' || s.mediaSource === 'spotify') out.mediaSource = s.mediaSource
  if (s.mediaHold === 'soon' || s.mediaHold === '2m' || s.mediaHold === 'always')
    out.mediaHold = s.mediaHold
  if (s.searchEngine === 'google' || s.searchEngine === 'bing' || s.searchEngine === 'duckduckgo')
    out.searchEngine = s.searchEngine
  if (typeof s.dockHotkey === 'string' && DOCK_HOTKEY_CHOICES.some((c) => c.value === s.dockHotkey))
    out.dockHotkey = s.dockHotkey
  if (typeof s.quickHotkey === 'string' && QUICK_HOTKEY_CHOICES.some((c) => c.value === s.quickHotkey))
    out.quickHotkey = s.quickHotkey
  if (typeof s.seenVersion === 'string' && /^(\d{1,4}\.\d{1,4}\.\d{1,4})?$/.test(s.seenVersion))
    out.seenVersion = s.seenVersion
  if (typeof s.weekSeen === 'string' && /^(\d{4}-\d{2}-\d{2})?$/.test(s.weekSeen)) out.weekSeen = s.weekSeen
  if (typeof s.rewindSeen === 'string' && /^(\d{4}-\d{2})?$/.test(s.rewindSeen)) out.rewindSeen = s.rewindSeen
  if (typeof s.shotHotkey === 'string' && SHOT_HOTKEY_CHOICES.some((c) => c.value === s.shotHotkey))
    out.shotHotkey = s.shotHotkey
  if (typeof s.panelHotkey === 'string' && PANEL_HOTKEY_CHOICES.some((c) => c.value === s.panelHotkey))
    out.panelHotkey = s.panelHotkey
  if (typeof s.sideDisplay === 'string' && /^\d{0,20}$/.test(s.sideDisplay)) out.sideDisplay = s.sideDisplay
  if (typeof s.sidePage === 'string' && /^[\w-]{0,64}$/.test(s.sidePage)) out.sidePage = s.sidePage
  if (typeof s.backupFolder === 'string' && (s.backupFolder === '' || ABS_PATH.test(s.backupFolder)))
    out.backupFolder = s.backupFolder
  if (typeof s.browser === 'string' && (s.browser === '' || /^[a-z0-9-]{1,40}$/.test(s.browser)))
    out.browser = s.browser
  if (typeof s.gamingProfile === 'string' && (s.gamingProfile === '' || ID.test(s.gamingProfile)))
    out.gamingProfile = s.gamingProfile
  const ids = (v: unknown, max: number): string[] | undefined =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(
          0,
          max
        )
      : undefined
  const searchShortcuts = cleanSearchShortcuts(s.searchShortcuts)
  if (searchShortcuts) out.searchShortcuts = searchShortcuts
  const dockItems = ids(s.dockItems, 16)
  if (dockItems) out.dockItems = dockItems
  const captureOff = ids(s.captureOff, 32)
  if (captureOff) out.captureOff = captureOff
  if (s.widgetOrder !== undefined) out.widgetOrder = cleanOrder(s.widgetOrder, LEGACY_WIDGET_IDS)
  if (s.shelfOrder !== undefined) out.shelfOrder = cleanOrder(s.shelfOrder, SHELF_IDS)
  if (s.widgetSize && typeof s.widgetSize === 'object') {
    const sizes: Partial<Record<WidgetId, WidgetSize>> = {}
    for (const id of WIDGET_IDS) {
      const v = (s.widgetSize as Record<string, unknown>)[id]
      if (WIDGET_SIZES.includes(v as WidgetSize) && v !== 'm') sizes[id] = v as WidgetSize
    }
    out.widgetSize = sizes
  }
  if (Array.isArray(s.captureFolders))
    out.captureFolders = [
      ...new Set(
        s.captureFolders.filter((p): p is string => typeof p === 'string' && ABS_PATH.test(p))
      )
    ].slice(0, 8)
  return out
}

export function withDefaults(s: Settings | undefined): FullSettings {
  return { ...DEFAULT_SETTINGS, ...cleanSettings(s) }
}
