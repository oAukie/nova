// Auto-update from GitHub Releases (oAukie/nova) via electron-updater. Installed app only.
//
// The build publishes latest.yml + the installer + its .blockmap to each release. Nova checks ~15s after launch
// and every 6 hours (when Settings → "Update automatically" is on), downloads in the background, and installs on
// quit or right away when the user clicks Restart. Unsigned builds update fine: electron-updater only verifies
// signatures when the running app is signed.
import { app, powerMonitor, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '@shared/types'
import { log } from './log'
import { setQuitReason } from './health'

const FIRST_CHECK_MS = 15_000
const EVERY_MS = 6 * 60 * 60 * 1000
/** After sleep or unlock: check again if the last check is older than this (2.3). */
const STALE_MS = 60 * 60 * 1000
/** …once the network is back up. */
const WAKE_DELAY_MS = 30_000

let win: BrowserWindow | null = null
let status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'disabled' }
let initialized = false
let auto = true
let firstTimer: ReturnType<typeof setTimeout> | null = null
let repeatTimer: ReturnType<typeof setInterval> | null = null
let wakeTimer: ReturnType<typeof setTimeout> | null = null
let lastCheckAt = 0

function set(next: UpdateStatus): void {
  status = next
  if (win && !win.isDestroyed()) win.webContents.send('update:status', status)
}

export function getUpdateStatus(): UpdateStatus {
  return status
}

/** Dev only (NOVA_FAKE_UPDATE=check:<version>): the version a click on Check pretends to find. */
let fakeVersion = ''

/** Dev: checking (1 s) → downloading 0–100 % (about 3 s) → ready, with nothing downloaded or installed. */
function fakeCheck(): void {
  if (status.state === 'checking' || status.state === 'downloading' || status.state === 'ready') return
  log('updater: (dev) pretend check, finds', fakeVersion)
  set({ state: 'checking' })
  setTimeout(() => {
    let percent = 0
    set({ state: 'downloading', version: fakeVersion, percent })
    const tick = setInterval(() => {
      percent = Math.min(100, percent + 20)
      if (percent < 100) return set({ state: 'downloading', version: fakeVersion, percent })
      clearInterval(tick)
      set({ state: 'ready', version: fakeVersion })
    }, 600)
  }, 1000)
}

export async function checkForUpdates(): Promise<void> {
  if (fakeVersion) return fakeCheck()
  if (!initialized) return
  // Nothing to do while a download is running or an update is waiting to install.
  if (status.state === 'checking' || status.state === 'downloading' || status.state === 'ready') return
  lastCheckAt = Date.now()
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    set({ state: 'error', message: friendly(err) })
  }
}

export function installUpdate(): void {
  if (status.state !== 'ready') return
  if (!app.isPackaged) {
    log('updater: (dev) Restart clicked for', status.version, '- nothing to install when running from source')
    return
  }
  log('updater: restarting to install', status.version)
  setQuitReason(`installing update ${status.version}`)
  // Silent install, then reopen Nova.
  autoUpdater.quitAndInstall(true, true)
}

function friendly(err: unknown): string {
  const msg = (err as Error)?.message ?? String(err)
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|net::/i.test(msg)) return 'You seem to be offline.'
  return 'Couldn’t reach GitHub.'
}

function schedule(): void {
  if (firstTimer) clearTimeout(firstTimer)
  if (repeatTimer) clearInterval(repeatTimer)
  firstTimer = repeatTimer = null
  if (!initialized || !auto) return
  firstTimer = setTimeout(() => void checkForUpdates(), FIRST_CHECK_MS)
  repeatTimer = setInterval(() => void checkForUpdates(), EVERY_MS)
}

/** Follows Settings → "Update automatically". Safe to call before initUpdater. */
export function setAutoUpdate(on: boolean): void {
  // Called on every config save: leave running timers alone unless the setting actually changed.
  if (on === auto && repeatTimer) return
  auto = on
  schedule()
}

export function initUpdater(window: BrowserWindow): void {
  win = window
  if (!app.isPackaged) {
    log('updater: skipped (not packaged)')
    // Dev only: NOVA_FAKE_UPDATE=1.2.9 pretends that version finished downloading, to test the "ready" notice.
    // NOVA_FAKE_UPDATE=check:1.2.9 waits for a click on Check now / Check for updates and then pretends to find,
    // download and get that version ready (3.0.1).
    const fake = /^(check:)?(\d+\.\d+\.\d+)$/.exec(process.env.NOVA_FAKE_UPDATE ?? '')
    if (fake?.[1]) {
      fakeVersion = fake[2]
      status = { state: 'idle' }
    } else if (fake) setTimeout(() => set({ state: 'ready', version: fake[2] }), 4000)
    return
  }
  autoUpdater.logger = {
    info: (m?: unknown) => log('updater:', m),
    warn: (m?: unknown) => log('updater warn:', m),
    error: (m?: unknown) => log('updater error:', m),
    debug: () => {}
  }
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.disableWebInstaller = true // Nova ships a full installer, never a web installer
  autoUpdater.on('checking-for-update', () => set({ state: 'checking' }))
  autoUpdater.on('update-not-available', () => set({ state: 'none', checkedAt: Date.now() }))
  autoUpdater.on('update-available', (info) => set({ state: 'downloading', version: info.version, percent: 0 }))
  autoUpdater.on('download-progress', (p) => {
    const version = status.state === 'downloading' ? status.version : ''
    set({ state: 'downloading', version, percent: Math.round(p.percent) })
  })
  autoUpdater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version }))
  autoUpdater.on('error', (err) => {
    // Keep a finished download usable even if a later check fails.
    if (status.state !== 'ready') set({ state: 'error', message: friendly(err) })
  })
  initialized = true
  schedule()
  // A PC that sleeps more than it restarts would otherwise only check every 6 hours of being awake.
  const woke = (): void => {
    if (!auto || Date.now() - lastCheckAt < STALE_MS) return
    if (wakeTimer) clearTimeout(wakeTimer)
    wakeTimer = setTimeout(() => void checkForUpdates(), WAKE_DELAY_MS)
  }
  powerMonitor.on('resume', woke)
  powerMonitor.on('unlock-screen', woke)
}
