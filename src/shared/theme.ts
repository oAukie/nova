// Looks (2.6): accent presets, built-in themes, the look in use (the active profile's theme, else Settings → Look)
// and the .novatheme file format. Pure; shared by main (window material), the hub, the dock and the Quick bar.
import type { NovaConfig, Settings, Theme } from './types'
import { activeProfileOf } from './profiles'
import { cleanTheme, withDefaults, type FullSettings } from './settings'

export const ACCENTS: Record<string, { name: string; colors: [string, string] }> = {
  nova: { name: 'Nova', colors: ['#8b97ff', '#5fe3d6'] },
  ocean: { name: 'Ocean', colors: ['#4aa8ff', '#47e0ff'] },
  mint: { name: 'Mint', colors: ['#3fd3a6', '#b4f07a'] },
  sunset: { name: 'Sunset', colors: ['#ff8a5c', '#ffcf5c'] },
  rose: { name: 'Rose', colors: ['#ff6fa8', '#c18bff'] },
  violet: { name: 'Violet', colors: ['#a88bff', '#ff8bd8'] },
  mono: { name: 'Mono', colors: ['#c9cfdd', '#ffffff'] }
}

/** Ready-made looks. Ids match settings.ts BUILT_IN_THEME_IDS. None has a picture. */
export const BUILT_IN_THEMES: Theme[] = [
  { id: 'nova', name: 'Nova', accent: 'nova', surface: 'solid', tint: 0.4 },
  { id: 'midnight', name: 'Midnight', accent: 'ocean', surface: 'solid', tint: 0.7 },
  { id: 'aurora', name: 'Aurora', accent: 'mint', surface: 'glass', tint: 0.35 },
  { id: 'ember', name: 'Ember', accent: 'sunset', surface: 'solid', tint: 0.55 },
  { id: 'neon', name: 'Neon', accent: 'rose', surface: 'glass', tint: 0.45 },
  { id: 'dusk', name: 'Dusk', accent: 'violet', surface: 'solid', tint: 0.5 },
  { id: 'mono', name: 'Mono', accent: 'mono', surface: 'solid', tint: 0.25 }
]

/** What the windows actually draw. */
export interface Look {
  accent: [string, string]
  surface: 'solid' | 'glass' | 'image'
  tint: number
  /** Used when surface is 'image' ('' = none yet: looks like Solid). */
  backgroundImage: string
  backgroundBlur: number
  /** Set when the active profile uses a theme. */
  themeId?: string
}

export function accentColors(key: string, custom?: [string, string]): [string, string] {
  if (key === 'custom' && custom) return custom
  return (ACCENTS[key] ?? ACCENTS.nova).colors
}

/** A built-in or saved theme by id. */
export function themeById(settings: FullSettings, id: string | undefined): Theme | undefined {
  if (!id) return undefined
  return BUILT_IN_THEMES.find((t) => t.id === id) ?? settings.themes.find((t) => t.id === id)
}

export function themeLook(t: Theme): Look {
  return {
    accent: accentColors(t.accent, t.accentCustom),
    surface: t.surface,
    tint: t.tint,
    backgroundImage: t.surface === 'image' ? (t.backgroundImage ?? '') : '',
    backgroundBlur: t.backgroundBlur ?? 16,
    themeId: t.id
  }
}

/** Settings → Look as a look (accentKey: a pre-2.6 profile accent on top). */
export function settingsLook(s: FullSettings, accentKey: string = s.accent): Look {
  return {
    accent: accentColors(accentKey, s.accentCustom),
    surface: s.surface,
    tint: s.tint,
    backgroundImage: s.backgroundImage,
    backgroundBlur: s.backgroundBlur
  }
}

/** The look in use: the active profile's theme, else Settings → Look (with a pre-2.6 profile accent on top). */
export function lookOf(config: NovaConfig | null | undefined): Look {
  const settings = withDefaults(config?.settings)
  const profile = config ? activeProfileOf(config) : undefined
  const theme = themeById(settings, profile?.look)
  if (theme) return themeLook(theme)
  const legacy = profile?.accent && ACCENTS[profile.accent] ? profile.accent : undefined
  return settingsLook(settings, legacy)
}

/** Same colors, background and darkness (the picture and blur only count for the Picture background). */
export function sameLook(a: Look, b: Look): boolean {
  return (
    a.accent[0].toLowerCase() === b.accent[0].toLowerCase() &&
    a.accent[1].toLowerCase() === b.accent[1].toLowerCase() &&
    a.surface === b.surface &&
    Math.abs(a.tint - b.tint) < 0.005 &&
    (a.surface !== 'image' ||
      (a.backgroundImage === b.backgroundImage && a.backgroundBlur === b.backgroundBlur))
  )
}

/** Settings → Look saved as a theme. */
export function themeFromSettings(s: FullSettings, id: string, name: string): Theme | null {
  return cleanTheme({
    id,
    name,
    accent: s.accent,
    accentCustom: s.accentCustom,
    surface: s.surface,
    tint: s.tint,
    backgroundImage: s.backgroundImage || undefined,
    backgroundBlur: s.backgroundBlur
  })
}

/** The settings a theme sets. A theme without a picture keeps yours (it's still there for the Picture background). */
export function settingsOfTheme(t: Theme): Partial<Settings> {
  return {
    accent: t.accent,
    ...(t.accent === 'custom' && t.accentCustom ? { accentCustom: t.accentCustom } : {}),
    surface: t.surface,
    tint: t.tint,
    ...(t.backgroundImage ? { backgroundImage: t.backgroundImage } : {}),
    ...(t.backgroundBlur !== undefined ? { backgroundBlur: t.backgroundBlur } : {})
  }
}

/** Every picture a theme still needs: Settings → Look and the saved themes (profiles point at themes). */
export function picturesInUse(settings: Settings | undefined): string[] {
  const s = withDefaults(settings)
  return [
    ...new Set(
      [s.backgroundImage, ...s.themes.map((t) => t.backgroundImage ?? '')].filter(Boolean)
    )
  ].sort()
}

// ---- .novatheme files: {"nova":"theme","version":1,"theme":{…},"picture":{"data":"<base64>"}} ----

export const THEME_FILE_VERSION = 1
/** Base64 of a 40 MB picture is ~53.4 MB; anything bigger can't be a valid file. */
export const THEME_FILE_MAX = 56 * 1024 * 1024

export interface ThemeFile {
  nova: 'theme'
  version: number
  theme: Omit<Theme, 'id' | 'backgroundImage'>
  picture?: { data: string }
}

/** The file for a theme; `picture` is the base64 of its background picture when the user chose to include it. */
export function themeFileOf(t: Theme, picture?: string): ThemeFile {
  const theme: ThemeFile['theme'] = { name: t.name, accent: t.accent, surface: t.surface, tint: t.tint }
  if (t.accentCustom) theme.accentCustom = t.accentCustom
  if (t.backgroundBlur !== undefined) theme.backgroundBlur = t.backgroundBlur
  return { nova: 'theme', version: THEME_FILE_VERSION, theme, ...(picture ? { picture: { data: picture } } : {}) }
}

/**
 * Reads a parsed .novatheme. The theme gets the id `id`; the picture (base64) still has to pass main's checks
 * (size + magic bytes) before it becomes a bg-<hash> file. Null when it isn't a Nova theme.
 */
export function readThemeFile(raw: unknown, id: string): { theme: Theme; picture: string | null } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const f = raw as Record<string, unknown>
  if (f.nova !== 'theme' || f.version !== THEME_FILE_VERSION) return null
  if (!f.theme || typeof f.theme !== 'object' || Array.isArray(f.theme)) return null
  const theme = cleanTheme({ ...(f.theme as object), id, backgroundImage: undefined })
  if (!theme) return null
  const pic = f.picture as { data?: unknown } | undefined
  const picture =
    pic && typeof pic === 'object' && typeof pic.data === 'string' && /^[A-Za-z0-9+/]+=*$/.test(pic.data)
      ? pic.data
      : null
  return { theme, picture }
}
