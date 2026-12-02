// Opens whatever a tile points at.
import { shell } from 'electron'
import { spawn } from 'child_process'
import { existsSync } from 'fs'
import { isAbsolute } from 'path'
import type { LaunchItem, LaunchResult } from '@shared/types'
import { scanStartApps } from './scanners/apps'

const isUri = (t: string): boolean => /^[a-z][a-z0-9+.-]*:\/\//i.test(t)
const isPath = (t: string): boolean => isAbsolute(t) && /^([a-z]:\\|\\\\)/i.test(t)
const BLOCKED_SCHEMES = /^(javascript|data|vbscript|file):/i

/** Start menu apps (Win32, Store/UWP, anything with an AppID) open through the shell's Apps folder. */
function openAppsFolderItem(appId: string): void {
  spawn('explorer.exe', [`shell:AppsFolder\\${appId}`], { detached: true, stdio: 'ignore' }).unref()
}

/** If a Start menu app's exe path changed (e.g. after an update), find it again by name. */
async function relink(item: LaunchItem): Promise<string | undefined> {
  if (!item.startMenuName) return undefined
  const apps = await scanStartApps(true)
  return apps.find((a) => a.name === item.startMenuName)?.appId
}

async function openTarget(target: string, kind: LaunchItem['kind']): Promise<LaunchResult> {
  if (kind === 'web' || isUri(target)) {
    if (BLOCKED_SCHEMES.test(target)) return { ok: false, error: 'That link type isn’t allowed.' }
    await shell.openExternal(target)
    return { ok: true }
  }
  if (isPath(target)) {
    if (!existsSync(target)) return { ok: false, error: `Couldn’t find ${target}` }
    const error = await shell.openPath(target)
    return error ? { ok: false, error } : { ok: true }
  }
  openAppsFolderItem(target)
  return { ok: true }
}

export async function launchItem(item: LaunchItem): Promise<LaunchResult> {
  const target = item.target.trim()
  if (!target) return { ok: false, error: 'This tile doesn’t point at anything yet.' }

  const result = await openTarget(target, item.kind)
  if (result.ok || !isPath(target)) return result

  const newTarget = await relink(item)
  if (!newTarget || newTarget === target) return result
  const retry = await openTarget(newTarget, item.kind)
  return retry.ok ? { ok: true, newTarget } : retry
}

export function revealItem(item: LaunchItem): void {
  if (isPath(item.target)) shell.showItemInFolder(item.target)
}
