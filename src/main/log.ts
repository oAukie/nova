// Tiny append-only log at %APPDATA%\Nova\logs\main.log (for troubleshooting the installed app).
// Rotates to main.old.log past 512 KB. Never throws: logging must not break the app.
import { app } from 'electron'
import { appendFileSync, mkdirSync, renameSync, statSync } from 'fs'
import { join } from 'path'

export function log(...parts: unknown[]): void {
  try {
    const dir = join(app.getPath('userData'), 'logs')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'main.log')
    try {
      if (statSync(file).size > 512 * 1024) renameSync(file, join(dir, 'main.old.log'))
    } catch {
      /* no log yet */
    }
    const text = parts
      .map((p) => (p instanceof Error ? `${p.name}: ${p.message}` : typeof p === 'string' ? p : JSON.stringify(p)))
      .join(' ')
    appendFileSync(file, `${new Date().toISOString()} [${process.pid}] ${text}\n`, 'utf8')
  } catch {
    /* ignore */
  }
}
