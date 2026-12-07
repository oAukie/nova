// Settings defaults and validation, shared by the main process (behavior) and the renderer (looks).
import type { Settings } from './types'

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
  shotHotkey: ''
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

const ACCENT_KEYS = ['nova', 'ocean', 'mint', 'sunset', 'rose', 'violet', 'mono']

/** Keeps only valid values; anything missing or invalid is left out (callers fill defaults). */
export function cleanSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: Settings = {}
  if (typeof s.userName === 'string') out.userName = s.userName.slice(0, 40)
  if (typeof s.accent === 'string' && ACCENT_KEYS.includes(s.accent)) out.accent = s.accent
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
    'showRewind'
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
  if (typeof s.backupFolder === 'string' && (s.backupFolder === '' || ABS_PATH.test(s.backupFolder)))
    out.backupFolder = s.backupFolder
  if (typeof s.gamingProfile === 'string' && (s.gamingProfile === '' || ID.test(s.gamingProfile)))
    out.gamingProfile = s.gamingProfile
  const ids = (v: unknown, max: number): string[] | undefined =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(
          0,
          max
        )
      : undefined
  const dockItems = ids(s.dockItems, 16)
  if (dockItems) out.dockItems = dockItems
  const captureOff = ids(s.captureOff, 32)
  if (captureOff) out.captureOff = captureOff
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
