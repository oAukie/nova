// Identifies a game by its launch URI, so tiles added from the Start menu match library entries.

/** 'steam://rungameid/123' -> 'steam:123'; 'com.epicgames.launcher://apps/ns%3Aid%3AFortnite?...' -> 'epic:Fortnite'. */
export function gameKey(target: string): string | null {
  const steam = /^steam:\/\/rungameid\/(\d+)/i.exec(target)
  if (steam) return `steam:${steam[1]}`
  const epic = /^com\.epicgames\.launcher:\/\/apps\/([^?]+)/i.exec(target)
  if (epic) {
    const parts = decodeURIComponent(epic[1]).split(':')
    return `epic:${parts[parts.length - 1]}`
  }
  return null
}
