// The focus timer. Lives in the main process so it keeps counting while Nova is hidden or reloading.
//
// Focus → break (starts by itself) → next focus (waits for Start). Every 4th break is a long one. When a period runs
// out, Nova shows a Windows notification (click = bring Nova forward) and the page plays its chime. The tray tooltip
// shows the time left while the tray icon is on.
import { app, ipcMain } from 'electron'
import { broadcast, isNovaSender } from './windows'
import type { TimerCommand, TimerState } from '@shared/types'
import { TIMER_PRESETS, withDefaults } from '@shared/settings'
import { getConfig } from './store'
import { setTrayStatus } from './behavior'
import { showNotification } from './notify'
import { FAST_TIMER, QUIET } from './dev'
import { recordFocus } from './activity'
import { log } from './log'

const MINUTE = FAST_TIMER ? 1000 : 60_000
const ROUNDS = 4

const lengths = (): { focus: number; short: number; long: number } => {
  const p = TIMER_PRESETS[withDefaults(getConfig().settings).timerPreset]
  return { focus: p.focus * MINUTE, short: p.short * MINUTE, long: p.long * MINUTE }
}

const idle = (): TimerState => {
  const focus = lengths().focus
  return {
    phase: 'idle',
    running: false,
    endsAt: null,
    remainingMs: focus,
    durationMs: focus,
    round: 1
  }
}

const fmt = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

let onConfigChange: (() => void) | null = null
let runningNow = false

/** A focus or break period is counting down (closing Nova would lose its notification). */
export function timerRunning(): boolean {
  return runningNow
}

/** After a config save: an idle timer picks up a new preset right away (a running one keeps its period). */
export function refreshTimer(): void {
  onConfigChange?.()
}

export function initTimer(): void {
  let state: TimerState = idle()
  let tick: ReturnType<typeof setInterval> | null = null

  onConfigChange = () => {
    if (state.phase !== 'idle') return
    const next = idle()
    if (next.durationMs === state.durationMs) return
    state = next
    push()
  }

  const left = (): number =>
    state.running && state.endsAt ? state.endsAt - Date.now() : state.remainingMs

  const trayStatus = (): void => {
    const label = state.phase === 'focus' ? 'Focus' : state.phase === 'idle' ? '' : 'Break'
    setTrayStatus(label ? `${label} ${fmt(left())}${state.running ? '' : ' (paused)'}` : null)
  }

  /** A real change (start, pause, a new phase…). Pages count down from endsAt themselves, so the 1 s tick below only
   *  refreshes the tray tooltip: broadcasting the same state every second re-rendered every window for nothing. */
  const push = (finished?: TimerState['finished']): void => {
    runningNow = state.running
    broadcast('timer:update', finished ? { ...state, finished } : state)
    trayStatus()
  }

  const notify = (title: string, body: string): void => {
    if (QUIET) return log('timer (quiet): would notify:', title, '-', body)
    showNotification(title, body, true) // silent: the page plays Nova's own chime
  }

  const setTicking = (): void => {
    if (state.running && !tick) {
      tick = setInterval(() => {
        if (state.running && state.endsAt && Date.now() >= state.endsAt) finish(true)
        else trayStatus()
      }, 1000)
    } else if (!state.running && tick) {
      clearInterval(tick)
      tick = null
    }
  }

  /** The current period ended (by itself, or Skip). */
  function finish(natural: boolean): void {
    const len = lengths()
    if (state.phase === 'focus') {
      const long = state.round % ROUNDS === 0
      const ms = long ? len.long : len.short
      state = {
        phase: long ? 'long' : 'break',
        running: true,
        endsAt: Date.now() + ms,
        remainingMs: ms,
        durationMs: ms,
        round: state.round
      }
      // A focus round that ran its full length counts for the weekly recap / Rewind (2.5).
      if (natural) recordFocus(Math.round(len.focus / MINUTE))
      if (natural)
        notify(
          'Focus done',
          `Nice work. Time for a ${Math.round(ms / MINUTE)}-minute ${long ? 'long ' : ''}break.`
        )
      setTicking()
      push(natural ? 'focus' : undefined)
    } else if (state.phase === 'break' || state.phase === 'long') {
      const round = state.phase === 'long' ? 1 : state.round + 1
      state = {
        phase: 'focus',
        running: false,
        endsAt: null,
        remainingMs: len.focus,
        durationMs: len.focus,
        round
      }
      if (natural)
        notify('Break’s over', `Ready for focus round ${round} of ${ROUNDS}? Press Start in Nova.`)
      setTicking()
      push(natural ? 'break' : undefined)
    }
  }

  const control = (cmd: TimerCommand): void => {
    switch (cmd) {
      case 'start':
        if (state.running) return
        if (state.phase === 'idle') state = { ...idle(), phase: 'focus' }
        state = { ...state, running: true, endsAt: Date.now() + state.remainingMs }
        break
      case 'pause':
        if (!state.running) return
        state = { ...state, running: false, remainingMs: Math.max(0, left()), endsAt: null }
        break
      case 'reset':
        state = idle()
        break
      case 'skip':
        if (state.phase === 'idle') return
        finish(false)
        return
    }
    setTicking()
    push()
  }

  ipcMain.handle('timer:get', (e) => {
    if (!isNovaSender(e.sender)) return null
    if (state.phase === 'idle') state = idle() // pick up a preset change
    return state
  })
  ipcMain.on('timer:control', (e, cmd: unknown) => {
    if (!isNovaSender(e.sender)) return
    if (cmd === 'start' || cmd === 'pause' || cmd === 'reset' || cmd === 'skip') control(cmd)
  })
  app.on('will-quit', () => {
    if (tick) clearInterval(tick)
  })
}
