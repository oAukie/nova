// Settings defaults and validation, shared by the main process (behavior) and the renderer (looks).
import type { Settings } from './types'

export type FullSettings = Required<Settings>

export const DEFAULT_SETTINGS: FullSettings = {
  userName: '',
  accent: 'nova',
  tint: 0.4,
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
  welcomed: false
}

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
    'welcomed'
  ] as const) {
    if (typeof s[key] === 'boolean') out[key] = s[key] as boolean
  }
  if (typeof s.hotkey === 'string' && HOTKEY_CHOICES.some((c) => c.value === s.hotkey)) out.hotkey = s.hotkey
  if (s.intro === 'daily' || s.intro === 'always' || s.intro === 'off') out.intro = s.intro
  return out
}

export function withDefaults(s: Settings | undefined): FullSettings {
  return { ...DEFAULT_SETTINGS, ...cleanSettings(s) }
}
