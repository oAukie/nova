// Installed browsers (2.6), for "Open in" on website tiles and Settings → Behavior. Windows keeps the list of
// registered browsers under …\Clients\StartMenuInternet (HKCU, HKLM and the 32-bit view): read with `reg query`
// (read-only), parsed in shared/launch.ts, cached for 5 minutes. Icons come from the exes, like any program.
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import type { BrowserInfo } from '@shared/types'
import { parseBrowserReg, type RegBrowser } from '@shared/launch'
import { iconsForPaths } from './scanners/apps'
import { log } from './log'

const ROOTS = [
  'HKCU\\SOFTWARE\\Clients\\StartMenuInternet',
  'HKLM\\SOFTWARE\\Clients\\StartMenuInternet',
  'HKLM\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet'
]
const TTL = 5 * 60_000

function regQuery(key: string): Promise<string> {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/s'], { windowsHide: true, timeout: 5000 }, (err, out) =>
      resolve(err ? '' : String(out))
    )
  })
}

let cache: { at: number; list: Promise<RegBrowser[]> } | null = null
let icons: { exes: string; map: Promise<Map<string, string | undefined>> } | null = null

/** The browsers with their exes (main only: the exe paths never go to a page). */
export function installedBrowsers(): Promise<RegBrowser[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.list
  const list = Promise.all(ROOTS.map(regQuery))
    .then((texts) => parseBrowserReg(texts.join('\n'), existsSync))
    .catch(() => [])
  cache = { at: Date.now(), list }
  void list.then((l) => log('browsers:', l.map((b) => `${b.name} (${b.id})`).join(', ') || 'none'))
  return list
}

/** For the pages: id, name, app-window support and an icon. */
export async function listBrowsers(): Promise<BrowserInfo[]> {
  const list = await installedBrowsers()
  const exes = list.map((b) => b.exe).join('|')
  if (icons?.exes !== exes)
    icons = { exes, map: iconsForPaths(list.map((b) => b.exe)).catch(() => new Map()) }
  const map = await icons.map
  return list.map((b) => ({
    id: b.id,
    name: b.name,
    app: b.app,
    ...(map.get(b.exe) ? { icon: map.get(b.exe) } : {})
  }))
}
