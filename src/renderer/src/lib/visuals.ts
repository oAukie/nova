// Glyphs, color gradients, and icon URLs shared by tiles and dialogs.
import type { LucideIcon } from 'lucide-react'
import {
  BookOpen,
  Box,
  Briefcase,
  Camera,
  Cloud,
  Code2,
  Download,
  FileText,
  Film,
  Folder,
  FolderGit2,
  Gamepad2,
  Globe,
  Heart,
  House,
  Image,
  Mail,
  MessageCircle,
  Monitor,
  Music2,
  Palette,
  Rocket,
  ShoppingBag,
  Sparkles,
  SquareTerminal,
  Star,
  Wrench,
  Zap
} from 'lucide-react'
import type { LaunchItem } from '@shared/types'

/** Built-in glyphs a tile can use instead of a real icon. Keys are stored in config. */
export const GLYPHS: Record<string, LucideIcon> = {
  folder: Folder,
  'folder-git': FolderGit2,
  download: Download,
  'file-text': FileText,
  monitor: Monitor,
  image: Image,
  music: Music2,
  film: Film,
  gamepad: Gamepad2,
  globe: Globe,
  mail: Mail,
  chat: MessageCircle,
  code: Code2,
  terminal: SquareTerminal,
  palette: Palette,
  box: Box,
  book: BookOpen,
  briefcase: Briefcase,
  camera: Camera,
  cloud: Cloud,
  home: House,
  shopping: ShoppingBag,
  wrench: Wrench,
  sparkles: Sparkles,
  star: Star,
  heart: Heart,
  rocket: Rocket,
  zap: Zap
}

/**
 * The Nova mark in a 24x24 box: a four-point star with concave sides, plus a small companion
 * sparkle top-right. scripts/make-icons.ps1 draws the same shapes for the app icon.
 */
export const STAR_PATH =
  'M12 1.5C12.9 7.6 16.4 11.1 22.5 12C16.4 12.9 12.9 16.4 12 22.5C11.1 16.4 7.6 12.9 1.5 12C7.6 11.1 11.1 7.6 12 1.5Z'
export const SPARK_PATH =
  'M19.5 1.6C19.8 3.6 20.5 4.3 22.5 4.6C20.5 4.9 19.8 5.6 19.5 7.6C19.2 5.6 18.5 4.9 16.5 4.6C18.5 4.3 19.2 3.6 19.5 1.6Z'

/** App accent presets (Settings → Look). Keys must match ACCENT_KEYS in shared/settings.ts. */
export const ACCENTS: Record<string, { name: string; colors: [string, string] }> = {
  nova: { name: 'Nova', colors: ['#8b97ff', '#5fe3d6'] },
  ocean: { name: 'Ocean', colors: ['#4aa8ff', '#47e0ff'] },
  mint: { name: 'Mint', colors: ['#3fd3a6', '#b4f07a'] },
  sunset: { name: 'Sunset', colors: ['#ff8a5c', '#ffcf5c'] },
  rose: { name: 'Rose', colors: ['#ff6fa8', '#c18bff'] },
  violet: { name: 'Violet', colors: ['#a88bff', '#ff8bd8'] },
  mono: { name: 'Mono', colors: ['#c9cfdd', '#ffffff'] }
}

/** Icon size (px) inside square tiles for each tile size setting. */
export const TILE_ICON_SIZE = { compact: 46, normal: 54, large: 66 } as const

/** Gradient presets (dark stop, light stop). */
export const COLOR_PRESETS: [string, string][] = [
  ['#4b55d6', '#8b97ff'],
  ['#1f6f8b', '#47b4d8'],
  ['#0f8a6a', '#3fd3a6'],
  ['#139f4a', '#2fdc76'],
  ['#b7791f', '#f2c14e'],
  ['#d65f00', '#ff9a3d'],
  ['#c5221f', '#f0635a'],
  ['#b0306b', '#f06aa8'],
  ['#6b3fd6', '#a88bff'],
  ['#34495e', '#6c8197']
]

export const FOLDER_COLORS: [string, string] = ['#b7791f', '#f2c14e']

/** Popular sites offered in the Add dialog and the welcome setup. */
export const WEB_SUGGESTIONS = [
  ['YouTube', 'https://www.youtube.com'],
  ['Gmail', 'https://mail.google.com'],
  ['Claude', 'https://claude.ai'],
  ['GitHub', 'https://github.com'],
  ['Reddit', 'https://www.reddit.com'],
  ['Twitch', 'https://www.twitch.tv'],
  ['Netflix', 'https://www.netflix.com'],
  ['ChatGPT', 'https://chatgpt.com']
] as const

/** Stable gradient for an item that has no colors set. */
export function colorsFor(item: Pick<LaunchItem, 'colors' | 'name'>): [string, string] {
  if (item.colors) return item.colors
  let h = 0
  for (const ch of item.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return COLOR_PRESETS[h % COLOR_PRESETS.length]
}

export const iconUrl = (file: string): string => `nova-icon://i/${encodeURIComponent(file)}`

/** Proper names for sites whose domain doesn't capitalize nicely. */
const SITE_NAMES: Record<string, string> = {
  youtube: 'YouTube',
  github: 'GitHub',
  gitlab: 'GitLab',
  chatgpt: 'ChatGPT',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  paypal: 'PayPal',
  deviantart: 'DeviantArt',
  artstation: 'ArtStation',
  soundcloud: 'SoundCloud',
  devforum: 'DevForum',
  roblox: 'Roblox',
  x: 'X',
  mail: 'Mail'
}

/** "https://www.youtube.com/feed" -> "YouTube"; unknown sites get their first label capitalized. */
export function nameFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    if (host === 'mail.google.com') return 'Gmail'
    const first = host.split('.')[0] ?? host
    return SITE_NAMES[first.toLowerCase()] ?? first.charAt(0).toUpperCase() + first.slice(1)
  } catch {
    return url
  }
}

/** Adds https:// when the user typed a bare domain. Returns null if it still isn't a web URL. */
export function normalizeUrl(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`
  try {
    const u = new URL(withScheme)
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null
    return u.toString()
  } catch {
    return null
  }
}
