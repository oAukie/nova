// Taskbar jump list (2.3): right-click Nova on the taskbar (or in Start) → your most used tiles, plus Quick search
// and Mini dock. Each entry starts Nova.exe with an argument; the running Nova gets it through 'second-instance'
// (index.ts → handleArgs) and acts on it without bringing the hub forward.
//
// Only the installed app sets it: dev and the installed Nova share the AppUserModelID, so a dev jump list would
// replace the real one with entries pointing at node_modules\electron.
import { app, type JumpListCategory, type JumpListItem } from 'electron'
import { isAbsolute } from 'path'
import { recentItems } from '@shared/recent'
import { sectionTiles } from '@shared/profiles'
import { findItem, getConfig } from './store'
import { launchItem } from './launcher'
import { reportLaunched } from './hotkeys'
import { habitsNow } from './habits'
import { toggleQuick } from './quick'
import { togglePanel } from './panel'
import { toggleDock } from './dock'
import { DRY_LAUNCH } from './dev'
import { log } from './log'

const COUNT = 6
const LAUNCH_ARG = '--launch='

let signature = ''
let timer: ReturnType<typeof setTimeout> | undefined

function build(): JumpListCategory[] {
  const sections = getConfig().sections
  let items = recentItems(sections, COUNT, habitsNow().items)
  if (!items.length) items = sections.flatMap(sectionTiles).slice(0, COUNT)
  const tiles: JumpListItem[] = items.map((item) => ({
    type: 'task',
    title: item.name,
    description: `Open ${item.name}`,
    program: process.execPath,
    args: `${LAUNCH_ARG}${item.id}`,
    // A program tile shows its own icon; everything else Nova's.
    iconPath:
      isAbsolute(item.target) && /\.exe$/i.test(item.target) ? item.target : process.execPath,
    iconIndex: 0
  }))
  const tasks: JumpListItem[] = [
    {
      type: 'task',
      title: 'Quick search',
      description: 'Search and open anything',
      program: process.execPath,
      args: '--quick',
      iconPath: process.execPath,
      iconIndex: 0
    },
    {
      type: 'task',
      title: 'Mini dock',
      description: 'Show the mini dock',
      program: process.execPath,
      args: '--dock',
      iconPath: process.execPath,
      iconIndex: 0
    }
  ]
  return [
    ...(tiles.length ? [{ type: 'custom' as const, name: 'Jump back in', items: tiles }] : []),
    { type: 'tasks', items: tasks }
  ]
}

function apply(): void {
  const list = build()
  const sig = JSON.stringify(list)
  if (sig === signature) return
  signature = sig
  if (!app.isPackaged) {
    const names = list.flatMap((c) => (c.items ?? []).map((i) => i.title))
    log('jump list (dev, not set):', names.join(', '))
    return
  }
  const result = app.setJumpList(list)
  if (result !== 'ok') log('jump list:', result)
}

/** After a config save (launch counts, renames, a profile switch): rebuild it a moment later. */
export function refreshJumpList(): void {
  clearTimeout(timer)
  timer = setTimeout(apply, 2000)
}

/**
 * Arguments from a jump list entry (or a shortcut someone made). True when they asked for something, so the caller
 * doesn't also bring the hub forward.
 */
export function handleArgs(argv: string[]): boolean {
  const launch = argv.find((a) => a.startsWith(LAUNCH_ARG))
  if (launch) {
    const item = findItem(launch.slice(LAUNCH_ARG.length))
    if (!item) return false // a tile that's gone: show Nova instead
    log('jump list: open', item.name, DRY_LAUNCH ? '(dry)' : '')
    void launchItem(item)
      .then((r) => {
        if (r.ok) reportLaunched(item.id, r.newTarget)
        else log('jump list: could not open', item.name, r.error ?? '')
      })
      .catch((err) => log('jump list: could not open', item.name, String(err)))
    return true
  }
  if (argv.includes('--quick')) {
    toggleQuick(true)
    return true
  }
  if (argv.includes('--panel')) {
    togglePanel(true)
    return true
  }
  if (argv.includes('--dock')) {
    toggleDock(true)
    return true
  }
  return false
}
