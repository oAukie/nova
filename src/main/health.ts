// Leaves a trace of what used to vanish silently: a crashed page (which is reloaded by itself), a page that hangs,
// crashed Chromium helper processes (GPU, utility), errors in the main process, and why Nova quit. Everything goes
// to logs\main.log, so "did Nova crash or did I close it?" can be answered from the log.
import { app, type BrowserWindow } from 'electron'
import { log } from './log'

/** A page that keeps crashing is reloaded at most this often per minute (no crash loop). */
const RELOADS_PER_MINUTE = 3

let quitReason = ''

/** What started the quit (the first reason wins: e.g. "tray: Quit Nova" before the generic "app quit"). */
export function setQuitReason(why: string): void {
  if (!quitReason) quitReason = why
}

export function watchWindow(win: BrowserWindow, label: string): void {
  const reloads: number[] = []
  win.webContents.on('render-process-gone', (_e, d) => {
    log(`${label}: page process gone (${d.reason}, exit code ${d.exitCode})`)
    if (d.reason === 'clean-exit' || win.isDestroyed()) return
    const now = Date.now()
    while (reloads.length && now - reloads[0] > 60_000) reloads.shift()
    if (reloads.length >= RELOADS_PER_MINUTE) {
      log(`${label}: crashed ${RELOADS_PER_MINUTE} times in a minute; not reloading again`)
      return
    }
    reloads.push(now)
    setTimeout(() => {
      if (win.isDestroyed()) return
      log(`${label}: reloading the page`)
      win.webContents.reload()
    }, 500)
  })
  win.on('unresponsive', () => log(`${label}: page not responding`))
  win.on('responsive', () => log(`${label}: page responding again`))
  // Windows is signing out or shutting down: Nova is ended without the usual quit events.
  win.on('session-end', () => log(`${label}: Windows is signing out or shutting down`))
}

export function initHealth(): void {
  app.on('child-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit') return
    log(
      `process gone: ${d.type}${d.name ? ` (${d.name})` : ''} ${d.reason}, exit code ${d.exitCode}`
    )
  })
  // Logged instead of Electron's error dialog; Nova keeps running.
  process.on('uncaughtException', (err) => log('main error:', err?.stack ?? String(err)))
  process.on('unhandledRejection', (r) =>
    log('main promise rejected:', (r as Error)?.stack ?? String(r))
  )
  app.on('before-quit', () => log('quit:', quitReason || 'app quit'))
}
