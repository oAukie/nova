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
  welcomed: false
}

/** Focus/break/long-break minutes for each timer preset. */
export const TIMER_PRESETS: Record<FullSettings['timerPreset'], { focus: number; short: number; long: number }> = {
  '25/5': { focus: 25, short: 5, long: 15 },
  '50/10': { focus: 50, short: 10, long: 20 },
  '90/15': { focus: 90, short: 15, long: 30 }
}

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
  if (s.tileSize === 'compact' || s.tileSize === 'normal' || s.tileSize === 'large') out.tileSize = s.tileSize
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
    'welcomed'
  ] as const) {
    if (typeof s[key] === 'boolean') out[key] = s[key] as boolean
  }
  if (typeof s.hotkey === 'string' && HOTKEY_CHOICES.some((c) => c.value === s.hotkey)) out.hotkey = s.hotkey
  if (s.intro === 'daily' || s.intro === 'always' || s.intro === 'off') out.intro = s.intro
  if (s.surface === 'solid' || s.surface === 'glass' || s.surface === 'image') out.surface = s.surface
  if (typeof s.backgroundImage === 'string' && (s.backgroundImage === '' || BACKGROUND_FILE.test(s.backgroundImage)))
    out.backgroundImage = s.backgroundImage
  if (typeof s.backgroundBlur === 'number' && Number.isFinite(s.backgroundBlur))
    out.backgroundBlur = Math.min(40, Math.max(0, Math.round(s.backgroundBlur)))
  if (s.timerPreset === '25/5' || s.timerPreset === '50/10' || s.timerPreset === '90/15') out.timerPreset = s.timerPreset
  if (s.mediaStyle === 'expanded' || s.mediaStyle === 'compact') out.mediaStyle = s.mediaStyle
  if (s.mediaSource === 'any' || s.mediaSource === 'spotify') out.mediaSource = s.mediaSource
  if (s.mediaHold === 'soon' || s.mediaHold === '2m' || s.mediaHold === 'always') out.mediaHold = s.mediaHold
  if (s.searchEngine === 'google' || s.searchEngine === 'bing' || s.searchEngine === 'duckduckgo')
    out.searchEngine = s.searchEngine
  return out
}

export function withDefaults(s: Settings | undefined): FullSettings {
  return { ...DEFAULT_SETTINGS, ...cleanSettings(s) }
}
