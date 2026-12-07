// Work Mode: a profile setting (and the focus timer's focus rounds) that hides what pulls you away from work or school.
// Pure, shared by the main window, the dock, and the search. Nothing is blocked or closed: Nova only hides tiles.
//   1. a tile's own choice wins (right-click → Hide / Show in Work Mode: LaunchItem.workMode)
//   2. games (library games, steam:// / epic URIs, manual games)
//   3. game launchers and chat apps (Steam, Epic, Discord, Battle.net, …)
//   4. entertainment sites (YouTube, Netflix, Twitch, Reddit, TikTok, …). Music stays (Spotify, YouTube Music).
//   5. a launch group only when every step is one of the above
//   6. a stack (2.6) hides its tiles one by one, and hides itself once none are left
import type { GroupStep, LaunchItem, NovaConfig, Section, TimerState } from './types'
import { gameKey } from './games'
import { withDefaults } from './settings'

type Tile = Pick<LaunchItem, 'kind' | 'name' | 'target'> &
  Partial<Pick<LaunchItem, 'startMenuName' | 'workMode'>> & {
    steps?: GroupStep[]
    items?: Tile[]
  }

/** Launchers, stores and chat apps, matched against the AppID / path, the name and the Start menu name. */
const DISTRACTING_APPS: RegExp[] = [
  /(^|[\\/.\s{}])steam(\.exe)?($|[\\/.\s])/,
  /^steam:\/\//,
  /epic ?games|epicgameslauncher|^com\.epicgames\./,
  /discord/,
  /battle\.net|blizzard/,
  /\bea app\b|\bea desktop\b|eadesktop|electronic arts|(^|[\\/])origin\.exe/,
  /ubisoft|uplay/,
  /gog galaxy|goggalaxy/,
  /riot client|riotclient|riot games|league of legends|valorant/,
  /\bxbox\b|microsoft\.gamingapp|microsoft\.xboxapp/,
  /roblox/,
  /minecraft/,
  /overwolf/, // game overlays and trackers (their AppIDs start with "overwolf.")
  /\bmedal(\.tv)?\b/,
  /netflix/,
  /tiktok/,
  /prime video|amazon\.primevideo|disney\+|disneyplus|crunchyroll/
]

/** Entertainment sites (the host or any subdomain), unless the subdomain is listed in KEEP_HOSTS. */
const DISTRACTING_HOSTS = [
  'youtube.com',
  'youtu.be',
  'netflix.com',
  'twitch.tv',
  'kick.com',
  'reddit.com',
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'disneyplus.com',
  'primevideo.com',
  'hulu.com',
  'max.com',
  'crunchyroll.com',
  'roblox.com',
  'discord.com',
  'steampowered.com',
  'steamcommunity.com',
  'epicgames.com',
  '9gag.com'
]
/** Music is fine for working: these stay even though their parent site is on the list. */
const KEEP_HOSTS = ['music.youtube.com']

function hostOf(target: string): string | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(target) ? target : `https://${target}`)
    return u.protocol === 'http:' || u.protocol === 'https:'
      ? u.hostname.toLowerCase().replace(/^www\./, '')
      : null
  } catch {
    return null
  }
}

const onList = (host: string, list: string[]): boolean =>
  list.some((d) => host === d || host.endsWith(`.${d}`))

/** What Nova does with this tile in Work Mode when the tile has no choice of its own. */
export function distractingByDefault(item: Tile): boolean {
  if (item.kind === 'stack') {
    const kids = item.items ?? []
    return kids.length > 0 && kids.every((k) => isDistraction(k))
  }
  if (item.kind === 'group') {
    const steps = item.steps ?? []
    return steps.length > 0 && steps.every((s) => distractingByDefault(s))
  }
  if (item.kind === 'game' || gameKey(item.target)) return true
  if (item.kind === 'web') {
    const host = hostOf(item.target)
    return !!host && !onList(host, KEEP_HOSTS) && onList(host, DISTRACTING_HOSTS)
  }
  if (item.kind === 'app') {
    const hay = [item.target, item.name, item.startMenuName ?? ''].join('\n').toLowerCase()
    return DISTRACTING_APPS.some((re) => hay.split('\n').some((part) => re.test(part)))
  }
  return false
}

/** Hidden in Work Mode? The tile's own choice first, then the defaults above. */
export function isDistraction(item: Tile): boolean {
  if (item.workMode === 'hide') return true
  if (item.workMode === 'show') return false
  return distractingByDefault(item)
}

/** The board in Work Mode: distracting tiles hidden; sections they emptied (and empty cover sections) left out. */
export function workSections(sections: Section[]): Section[] {
  return sections.flatMap((s) => {
    let changed = false
    const items = s.items.flatMap((i): LaunchItem[] => {
      if (i.kind !== 'stack') {
        if (!isDistraction(i)) return [i]
        changed = true
        return []
      }
      const kids = (i.items ?? []).filter((k) => !isDistraction(k))
      if (kids.length === (i.items ?? []).length) return [i]
      changed = true
      return kids.length ? [{ ...i, items: kids }] : []
    })
    if (!items.length && (s.items.length > 0 || s.layout === 'covers')) return []
    return [changed ? { ...s, items } : s]
  })
}

/** Why Work Mode is on right now, or null when it's off. */
export function workModeReason(
  config: NovaConfig | null,
  timer: TimerState | null
): 'profile' | 'focus' | null {
  if (!config) return null
  if (config.profiles.find((p) => p.id === config.activeProfile)?.workMode) return 'profile'
  if (timer?.phase === 'focus' && withDefaults(config.settings).workDuringFocus) return 'focus'
  return null
}
