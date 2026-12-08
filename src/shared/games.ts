// Identifies a game by its launch URI, so tiles added from the Start menu match library entries.

export type GameSource = 'steam' | 'epic' | 'xbox' | 'riot'

/** Launchers named on badges and in the library filter. */
export const SOURCE_NAMES: Record<GameSource, string> = {
  steam: 'Steam',
  epic: 'Epic',
  xbox: 'Xbox',
  riot: 'Riot'
}

/**
 * Nova's own launch URI for library games whose launcher has no URI of its own (Xbox app, Riot Client):
 *   nova-game://xbox/<PackageFamilyName>!<AppId>      e.g. nova-game://xbox/Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game
 *   nova-game://riot/<product>.<patchline>            e.g. nova-game://riot/valorant.live
 * Main resolves it against its own scan before opening anything (src/main/launcher.ts).
 */
const NOVA_GAME = /^nova-game:\/\/(xbox|riot)\/([A-Za-z0-9._!-]{1,200})$/

export function novaGameTarget(source: 'xbox' | 'riot', id: string): string {
  return `nova-game://${source}/${id}`
}

export function parseNovaGame(target: string): { source: 'xbox' | 'riot'; id: string } | null {
  const m = NOVA_GAME.exec(target.trim())
  return m ? { source: m[1] as 'xbox' | 'riot', id: m[2] } : null
}

/**
 * 'steam://rungameid/123' -> 'steam:123'; 'com.epicgames.launcher://apps/ns%3Aid%3AFortnite?...' -> 'epic:Fortnite';
 * 'nova-game://xbox/<PFN>!<App>' -> 'xbox:<PFN>'; 'nova-game://riot/valorant.live' -> 'riot:valorant.live'.
 */
export function gameKey(target: string): string | null {
  const steam = /^steam:\/\/rungameid\/(\d+)/i.exec(target)
  if (steam) return `steam:${steam[1]}`
  const epic = /^com\.epicgames\.launcher:\/\/apps\/([^?]+)/i.exec(target)
  if (epic) {
    const parts = decodeURIComponent(epic[1]).split(':')
    return `epic:${parts[parts.length - 1]}`
  }
  const nova = parseNovaGame(target)
  if (nova) return `${nova.source}:${nova.source === 'xbox' ? nova.id.split('!')[0] : nova.id}`
  return null
}

/**
 * The library game a tile opens: from its launch URI, or, for Xbox / Riot games pinned from the Start menu, from the
 * Start menu AppID the scanner linked to the game (LibraryGame.appIds).
 */
export function libraryKeyOf(target: string, library: readonly { key: string; appIds?: string[] }[]): string | null {
  const k = gameKey(target)
  if (k) return k
  const t = target.toLowerCase()
  for (const g of library) if (g.appIds?.some((id) => id.toLowerCase() === t)) return g.key
  return null
}

/** The launcher a game key belongs to. */
export function sourceOfKey(key: string): GameSource | null {
  const s = key.split(':')[0]
  return s in SOURCE_NAMES ? (s as GameSource) : null
}

// Steam's appmanifest StateFlags (bits).
const S_UPDATE_REQUIRED = 2
const S_FULLY_INSTALLED = 4
const S_UPDATE_RUNNING = 256
const S_UPDATE_PAUSED = 512
const S_UPDATE_STARTED = 1024
const S_INSTALLING = 131072 | 262144 | 524288 | 2097152 | 4194304 // validating, adding files, preallocating, staging, committing
const S_DOWNLOADING = 1048576

/**
 * Is a Steam game ready to play? null = yes; otherwise what's going on, from its appmanifest:
 * StateFlags + BytesToDownload / BytesDownloaded / BytesToStage / BytesStaged. 6 = an update is waiting,
 * 518 = it's paused, 1026 / 1048582 … = downloading.
 */
export function steamDownloadState(
  flags: number,
  toDownload: number,
  downloaded: number,
  toStage: number,
  staged: number
): { state: 'queued' | 'paused' | 'downloading' | 'installing'; progress?: number; bytesLeft?: number } | null {
  const pending = S_UPDATE_REQUIRED | S_UPDATE_RUNNING | S_UPDATE_PAUSED | S_UPDATE_STARTED | S_DOWNLOADING | S_INSTALLING
  if (!flags || ((flags & S_FULLY_INSTALLED) && !(flags & pending))) return null
  const frac = (a: number, b: number): number | undefined => (b > 0 ? Math.min(1, Math.max(0, a / b)) : undefined)
  const dlLeft = toDownload > downloaded ? toDownload - downloaded : 0
  if (flags & S_UPDATE_PAUSED)
    return { state: 'paused', progress: downloaded > 0 ? frac(downloaded, toDownload) : undefined, bytesLeft: dlLeft || undefined }
  if (flags & (S_DOWNLOADING | S_UPDATE_RUNNING | S_UPDATE_STARTED)) {
    if (dlLeft > 0) return { state: 'downloading', progress: frac(downloaded, toDownload), bytesLeft: dlLeft }
    return { state: 'installing', progress: frac(staged, toStage), bytesLeft: toStage > staged ? toStage - staged : undefined }
  }
  if (flags & S_INSTALLING) return { state: 'installing', progress: frac(staged, toStage) }
  return { state: 'queued', bytesLeft: dlLeft || undefined }
}

/** "Update waiting", "Update paused · 42%", "Updating 42%", "Installing 80%". */
export function downloadLabel(d: { state: string; progress?: number }): string {
  const pct = d.progress !== undefined ? `${Math.floor(d.progress * 100)}%` : ''
  switch (d.state) {
    case 'paused':
      return pct ? `Update paused · ${pct}` : 'Update paused'
    case 'downloading':
      return pct ? `Updating ${pct}` : 'Updating'
    case 'installing':
      return pct ? `Installing ${pct}` : 'Installing'
    default:
      return 'Update waiting'
  }
}

/** "13.4 GB", "820 MB". */
export function formatBytes(n: number): string {
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} TB`
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)} GB`
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`
  return `${Math.max(1, Math.round(n / 1e3))} KB`
}

/**
 * Library entries that aren't really games (tools, runtimes, soundtracks). The spotlight and Surprise me skip them,
 * and since 3.0 the activity tracker doesn't count them as games either: a wallpaper tool that's always running
 * isn't a play session, and mustn't hold the gaming profile or fill the in-game panel.
 */
export const NOT_A_GAME =
  /redistributable|steamworks|steamvr|wallpaper engine|soundtrack|dedicated server|\bsdk\b|benchmark|\b3dmark\b|proton|runtime/i
