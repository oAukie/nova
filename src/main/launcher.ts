// Opens whatever a tile points at.
import { shell } from 'electron'
import { spawn } from 'child_process'
import { existsSync } from 'fs'
import { dirname, isAbsolute } from 'path'
import type { GroupProgress, GroupStep, LaunchItem, LaunchResult } from '@shared/types'
import { GROUP_MAX_STEPS, withDefaults } from '@shared/settings'
import { isExeTarget, webUrl } from '@shared/launch'
import { installedBrowsers } from './browsers'
import { getConfig } from './store'
import { scanStartApps } from './scanners/apps'
import { scanGames } from './scanners/games'
import { riotClient, riotLaunchArgs } from './scanners/riot'
import { gameKey, parseNovaGame } from '@shared/games'
import { DRY_LAUNCH } from './dev'
import { broadcast } from './windows'
import { noteLaunch } from './habits'
import { log } from './log'

const isUri = (t: string): boolean => /^[a-z][a-z0-9+.-]*:\/\//i.test(t)
const isPath = (t: string): boolean => isAbsolute(t) && /^([a-z]:\\|\\\\)/i.test(t)
// 3.1: also Windows link types known from attacks (a tile could come from someone else's backup).
const BLOCKED_SCHEMES = /^(javascript|data|vbscript|file|ms-msdt|search-ms|search|ms-officecmd|ms-appinstaller):/i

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

/**
 * Nova's own game targets (Xbox app, Riot Client games; see shared/games.ts). Only games main itself found in its
 * library scan are opened, the way their own shortcuts open them.
 */
async function openNovaGame(target: string): Promise<LaunchResult> {
  const parsed = parseNovaGame(target)
  const key = gameKey(target)
  const game = parsed && key ? (await scanGames()).find((g) => g.key === key) : undefined
  if (!parsed || !game) return { ok: false, error: 'That game isn’t installed anymore.' }
  if (DRY_LAUNCH) {
    log('launch (dry): game', target)
    return { ok: true }
  }
  if (parsed.source === 'xbox') {
    // The scan's own AppID (PFN!AppId), never the text from the tile.
    const appId = game.appIds?.find((a) => a.startsWith(`${game.key.slice(5)}!`))
    if (!appId) return { ok: false, error: 'That game isn’t installed anymore.' }
    openAppsFolderItem(appId)
    return { ok: true }
  }
  const exe = await riotClient()
  const args = riotLaunchArgs(parsed.id)
  if (!exe || !args) return { ok: false, error: 'Riot Client isn’t installed.' }
  spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref()
  return { ok: true }
}

/** Starts a process and resolves once Windows has started it (or failed to). */
function start(
  exe: string,
  args: string[],
  options: Parameters<typeof spawn>[2] = {}
): Promise<LaunchResult> {
  return new Promise((resolve) => {
    try {
      const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false, ...options })
      child.once('error', (err) => resolve({ ok: false, error: err.message }))
      child.once('spawn', () => {
        child.unref()
        resolve({ ok: true })
      })
    } catch (err) {
      resolve({ ok: false, error: String(err) })
    }
  })
}

/**
 * A program with its own arguments (2.6): the command line is the exe (quoted by Nova) followed by the arguments
 * exactly as typed, like a Windows shortcut's Target box, started in its start folder. No shell is involved.
 */
function startProgram(exe: string, args: string | undefined, cwd: string): Promise<LaunchResult> {
  return start(exe, args ? [args] : [], { cwd, windowsVerbatimArguments: true, argv0: `"${exe}"` })
}

async function openTarget(target: string, item: LaunchItem): Promise<LaunchResult> {
  const kind = item.kind
  if (kind === 'group') return { ok: false, error: 'A group can’t be opened as one target.' }
  if (BLOCKED_SCHEMES.test(target)) return { ok: false, error: 'That link type isn’t allowed.' }
  if (/^nova-game:/i.test(target)) return openNovaGame(target)

  // 2.6: a website in the browser picked for it (else Settings → Behavior's), or as an app window. Only an
  // http(s) address ever reaches a browser's command line, as one argument.
  let note: string | undefined
  const url = kind === 'web' || isUri(target) ? webUrl(target) : null
  if (url) {
    const want = item.browser || withDefaults(getConfig().settings).browser
    if (want) {
      const browser = (await installedBrowsers()).find((b) => b.id === want)
      if (browser) {
        const app = !!item.appWindow && browser.app
        if (DRY_LAUNCH) {
          log('launch (dry): web', url, 'in', browser.name, app ? '(app window)' : '')
          return { ok: true }
        }
        return start(browser.exe, [app ? `--app=${url}` : url])
      }
      note = 'The browser picked for it isn’t installed anymore, so it opened in your default browser.'
    }
  }

  // 2.6: a program with arguments or its own start folder.
  const program = isPath(target) && isExeTarget(target) && !!(item.args || item.cwd)
  const cwd = program ? item.cwd || dirname(target) : ''
  if (DRY_LAUNCH) {
    // Dev test mode: say what would open, open nothing.
    if (program) log('launch (dry): program', target, 'args:', item.args ?? '(none)', 'in', cwd)
    else log('launch (dry):', kind, target, note ? `(${note})` : '')
    return { ok: true, ...(note ? { note } : {}) }
  }
  if (kind === 'web' || isUri(target)) {
    await shell.openExternal(target)
    return { ok: true, ...(note ? { note } : {}) }
  }
  if (isPath(target)) {
    if (!existsSync(target)) return { ok: false, error: `Couldn’t find ${target}` }
    if (program) {
      if (!existsSync(cwd)) return { ok: false, error: `Couldn’t find its Start in folder, ${cwd}` }
      return startProgram(target, item.args, cwd)
    }
    const error = await shell.openPath(target)
    return error ? { ok: false, error } : { ok: true }
  }
  openAppsFolderItem(target)
  return { ok: true }
}

/**
 * A web address that isn't a tile (a search shortcut, 3.0): opened the way websites open (Settings → Behavior's
 * browser, else Windows' default). http(s) only; dev test mode only logs it.
 */
export function openWebAddress(url: string, name: string): Promise<LaunchResult> {
  if (!webUrl(url)) return Promise.resolve({ ok: false, error: 'That isn’t a web address.' })
  return openTarget(url, { id: 'web-address', kind: 'web', name, target: url })
}

export async function launchItem(item: LaunchItem): Promise<LaunchResult> {
  const r = await openItem(item)
  // 2.5: when in the week you open it (Jump back in favors the usual ones).
  if (r.ok) noteLaunch(item.id)
  return r
}

async function openItem(item: LaunchItem): Promise<LaunchResult> {
  if (item.kind === 'group') return launchGroup(item)
  if (item.kind === 'stack')
    return { ok: false, error: 'A stack opens in Nova: pick one of its tiles.' }
  const target = item.target.trim()
  if (!target) return { ok: false, error: 'This tile doesn’t point at anything yet.' }

  const result = await openTarget(target, item)
  if (result.ok || !isPath(target)) return result

  const newTarget = await relink(item)
  if (!newTarget || newTarget === target) return result
  const retry = await openTarget(newTarget, item)
  return retry.ok ? { ok: true, newTarget } : retry
}

export function revealItem(item: LaunchItem): void {
  if (isPath(item.target)) shell.showItemInFolder(item.target)
}

// ---- Launch groups -------------------------------------------------------------------------------------------

const runningGroups = new Set<string>()
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Opens a group's steps in order, waiting each step's delay first, and reports progress to every Nova
 * window ('group:progress'). Returns as soon as it has started; the end result arrives as the last progress
 * message (finished: true, with the names that failed). A group that is still running isn't started twice.
 */
export function launchGroup(item: LaunchItem): LaunchResult {
  const steps = (item.steps ?? []).slice(0, GROUP_MAX_STEPS)
  if (!steps.length)
    return { ok: false, error: 'This group has no steps yet. Right-click → Edit to add some.' }
  if (runningGroups.has(item.id)) return { ok: true }
  runningGroups.add(item.id)
  void runGroup(item.id, steps).finally(() => runningGroups.delete(item.id))
  return { ok: true }
}

async function runGroup(id: string, steps: GroupStep[]): Promise<void> {
  const failed: string[] = []
  const progress = (done: number, finished = false): void =>
    broadcast('group:progress', {
      id,
      done,
      total: steps.length,
      finished,
      failed: finished ? failed : undefined
    } satisfies GroupProgress)
  progress(0)
  for (const [i, step] of steps.entries()) {
    const delay = i === 0 ? 0 : Math.min(Math.max(step.delayMs ?? 0, 0), 10_000)
    if (delay) await wait(delay)
    try {
      const result = await launchItem({ ...step })
      if (!result.ok) {
        failed.push(step.name)
        log('group step failed:', step.name, result.error ?? '')
      }
    } catch (err) {
      failed.push(step.name)
      log('group step failed:', step.name, String(err))
    }
    progress(i + 1, i === steps.length - 1)
  }
}
