// Remembers the window's size, position, and maximized state in %APPDATA%\Nova\window-state.json.
import { BrowserWindow, screen } from 'electron'
import { readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { paths } from './store'
import { log } from './log'

export interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

const DEFAULT: WindowState = { width: 1320, height: 840, maximized: false }
const file = (): string => join(paths.root, 'window-state.json')

/** Saved state, or the default if missing. Drops the position if it's no longer on any screen. */
export function loadWindowState(): WindowState {
  let s: Partial<WindowState>
  try {
    s = JSON.parse(readFileSync(file(), 'utf8'))
    log('window state loaded', file(), s)
  } catch (err) {
    log('window state not loaded', file(), (err as NodeJS.ErrnoException).code ?? '', err)
    return { ...DEFAULT }
  }
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  const state: WindowState = {
    width: num(s.width) ? Math.max(960, Math.round(s.width)) : DEFAULT.width,
    height: num(s.height) ? Math.max(620, Math.round(s.height)) : DEFAULT.height,
    maximized: s.maximized === true
  }

  // The screen the window will land on (or the primary one), used to sanity-check the saved bounds.
  let area = screen.getPrimaryDisplay().workArea
  let keepPosition = false
  if (num(s.x) && num(s.y)) {
    // Keep the position only if a decent part of the window lands on a connected display.
    const rect = { x: Math.round(s.x), y: Math.round(s.y), width: state.width, height: state.height }
    const target = screen.getDisplayMatching(rect).workArea
    const overlapW = Math.min(rect.x + rect.width, target.x + target.width) - Math.max(rect.x, target.x)
    const overlapH = Math.min(rect.y + rect.height, target.y + target.height) - Math.max(rect.y, target.y)
    if (overlapW >= 200 && overlapH >= 120) {
      area = target
      keepPosition = true
      state.x = rect.x
      state.y = rect.y
    }
  }

  // Never restore a window bigger than its screen (protects against a bogus saved size).
  state.width = Math.min(state.width, area.width)
  state.height = Math.min(state.height, area.height)
  if (keepPosition && state.x !== undefined && state.y !== undefined) {
    state.x = Math.min(Math.max(state.x, area.x), area.x + area.width - state.width)
    state.y = Math.min(Math.max(state.y, area.y), area.y + area.height - state.height)
  }
  return state
}

function write(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  const b = win.getNormalBounds() // un-maximized bounds, so restoring from maximized works
  const state: WindowState = { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }
  try {
    const tmp = `${file()}.tmp`
    writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
    renameSync(tmp, file())
  } catch (err) {
    console.error('Could not save window state:', err)
  }
}

/** Saves the window state shortly after it's moved/resized, and when the window closes. */
export function trackWindowState(win: BrowserWindow): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => write(win), 600)
  }
  win.on('resize', soon)
  win.on('move', soon)
  win.on('maximize', soon)
  win.on('unmaximize', soon)
  win.on('close', () => {
    clearTimeout(timer)
    write(win)
  })
}
