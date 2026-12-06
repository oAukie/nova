// Installed Riot games (VALORANT, League of Legends, …), read-only, no network.
//
//   %ProgramData%\Riot Games\RiotClientInstalls.json                  where RiotClientServices.exe is
//   %ProgramData%\Riot Games\Metadata\<product>.<patchline>\
//       <product>.<patchline>.product_settings.yaml                    product_install_full_path, shortcut_name
//       <product>.<patchline>.ico                                     the game's icon
// A game opens the way its own Start menu shortcut does:
//   RiotClientServices.exe --launch-product=<product> --launch-patchline=<patchline>
import { existsSync, promises as fs } from 'fs'
import { join, normalize } from 'path'
import type { LibraryGame } from '@shared/types'
import { novaGameTarget } from '@shared/games'
import { paths } from '../store'

const riotData = join(process.env['ProgramData'] ?? 'C:\\ProgramData', 'Riot Games')

/** Products that aren't games (the client itself, its API). */
const NOT_GAMES = new Set(['riot_client', 'riotgamesapi'])

/** Names for the products Riot ships, when the settings file doesn't say. */
const NAMES: Record<string, string> = {
  valorant: 'VALORANT',
  league_of_legends: 'League of Legends',
  bacon: 'Legends of Runeterra',
  lion: '2XKO'
}

/** One "key: value" line of the settings YAML (top level only; values may be quoted). */
export function yamlValue(text: string, key: string): string | undefined {
  const m = new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(text)
  if (!m) return undefined
  const v = m[1].trim()
  return v.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1').trim() || undefined
}

/** RiotClientServices.exe, from Riot's own install list. */
export async function riotClient(): Promise<string | null> {
  try {
    const text = (await fs.readFile(join(riotData, 'RiotClientInstalls.json'), 'utf8')).replace(/^\uFEFF/, '')
    const j = JSON.parse(text) as { rc_default?: unknown; rc_live?: unknown }
    for (const p of [j.rc_live, j.rc_default]) {
      if (typeof p !== 'string') continue
      const exe = normalize(p)
      if (/riotclientservices\.exe$/i.test(exe) && existsSync(exe)) return exe
    }
  } catch {
    /* Riot Client isn't installed */
  }
  return null
}

export async function scanRiot(): Promise<LibraryGame[]> {
  if (!(await riotClient())) return []
  const meta = join(riotData, 'Metadata')
  const dirs = await fs.readdir(meta, { withFileTypes: true }).catch(() => [])
  const games: LibraryGame[] = []
  for (const d of dirs) {
    const m = /^([a-z0-9_]+)\.([a-z0-9_]+)$/i.exec(d.name)
    if (!d.isDirectory() || !m || NOT_GAMES.has(m[1].toLowerCase())) continue
    const id = d.name.toLowerCase()
    const yaml = await fs.readFile(join(meta, d.name, `${d.name}.product_settings.yaml`), 'utf8').catch(() => '')
    const dirRaw = yamlValue(yaml, 'product_install_full_path')
    const installDir = dirRaw ? normalize(dirRaw) : undefined
    if (!installDir || !existsSync(installDir)) continue // a leftover from an uninstalled game
    const shortcut = yamlValue(yaml, 'shortcut_name')?.replace(/\.lnk$/i, '')
    const name = shortcut || NAMES[m[1].toLowerCase()] || m[1]

    let icon: string | undefined
    const ico = join(meta, d.name, `${d.name}.ico`)
    if (existsSync(ico)) {
      const dest = `riot-${id.replace(/[^\w.-]/g, '_')}.ico`
      try {
        const [s, t] = await Promise.all([fs.stat(ico), fs.stat(join(paths.icons, dest)).catch(() => null)])
        if (!t || t.size !== s.size) await fs.copyFile(ico, join(paths.icons, dest))
        icon = dest
      } catch {
        /* no icon */
      }
    }
    games.push({
      key: `riot:${id}`,
      name,
      source: 'riot',
      target: novaGameTarget('riot', id),
      icon,
      installDir
    })
  }
  return games
}

/** The arguments that open one Riot game (validated: '<product>.<patchline>'). */
export function riotLaunchArgs(id: string): string[] | null {
  const m = /^([a-z0-9_]+)\.([a-z0-9_]+)$/.exec(id)
  return m ? [`--launch-product=${m[1]}`, `--launch-patchline=${m[2]}`] : null
}
