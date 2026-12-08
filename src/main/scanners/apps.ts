// Finds Start menu apps and extracts their icons by running resources/scan-apps.ps1.
import { app } from 'electron'
import { execFile } from 'child_process'
import { promises as fs } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import type { StartApp } from '@shared/types'
import { paths } from '../store'
import { DEMO } from '../demo'
import scanScript from '../../../resources/scan-apps.ps1?asset&asarUnpack'

const execFileP = promisify(execFile)

let cache: StartApp[] | null = null
let inFlight: Promise<StartApp[]> | null = null

async function runScan(args: string[]): Promise<unknown[]> {
  const out = join(app.getPath('temp'), `nova-scan-${process.pid}-${Date.now()}.json`)
  try {
    await execFileP(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scanScript, '-IconDir', paths.icons, '-OutFile', out, ...args],
      { windowsHide: true, timeout: 120_000 }
    )
    const parsed = JSON.parse(await fs.readFile(out, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } finally {
    fs.unlink(out).catch(() => {})
  }
}

function sourceOf(appId: string): StartApp['source'] {
  if (/^steam:/i.test(appId)) return 'steam'
  if (/^com\.epicgames\.launcher:/i.test(appId)) return 'epic'
  return undefined
}

/** Every Start menu app with an icon. Cached; pass force to rescan. */
export function scanStartApps(force = false): Promise<StartApp[]> {
  if (DEMO) return Promise.resolve([]) // screenshot mode: no real Start menu apps in search
  if (cache && !force) return Promise.resolve(cache)
  if (inFlight) return inFlight
  inFlight = runScan(['-Mode', 'apps'])
    .then((list) => {
      cache = (list as { name: string; appId: string; icon?: string | null; exe?: string | null }[]).map((a) => {
        const source = sourceOf(a.appId)
        return {
          name: a.name,
          appId: a.appId,
          icon: a.icon ?? undefined,
          isGame: !!source || /^(uplay|origin|eadm|battlenet|riotclient):/i.test(a.appId),
          source,
          exe: a.exe ?? undefined
        }
      })
      return cache
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

/** Icons for arbitrary files/programs. Returns a map of path -> icon file name. */
export async function iconsForPaths(targets: string[]): Promise<Map<string, string | undefined>> {
  const result = new Map<string, string | undefined>()
  if (targets.length === 0) return result
  const list = join(app.getPath('temp'), `nova-targets-${process.pid}-${Date.now()}.txt`)
  await fs.writeFile(list, targets.join('\r\n'), 'utf8')
  try {
    const rows = (await runScan(['-Mode', 'paths', '-TargetsFile', list])) as { target: string; icon?: string | null }[]
    for (const r of rows) result.set(r.target, r.icon ?? undefined)
  } finally {
    fs.unlink(list).catch(() => {})
  }
  return result
}
