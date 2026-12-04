// Profile schedules (Settings → Profiles → clock): switch to a profile when its weekly window starts, and back to the
// profile you were on when it ends. Only the edges act, so switching by hand inside a window sticks until the window
// ends. While a game has switched to the gaming profile, edges wait until the game closes (activity.ts switches back
// first, then the next check here catches up). Runs in main, so it works while Nova is hidden or in the tray.
import { powerMonitor } from 'electron'
import { scheduledProfile } from '@shared/schedule'
import { getConfig } from './store'
import { switchProfile } from './profiles'
import { gameSwitchActive } from './activity'
import { log } from './log'

const CHECK_MS = 30_000

/** The scheduled profile Nova last acted on: null = outside every window, undefined = not checked yet. */
let applied: string | null | undefined
/** The profile you were on before the schedule switched (to go back to when the window ends). */
let before: string | null = null

export function checkSchedule(): void {
  if (gameSwitchActive()) return
  const c = getConfig()
  const want = scheduledProfile(c, new Date())
  if (want === applied) return
  const prev = applied
  applied = want
  if (want) {
    // A window started (or Nova started inside one). Going straight from one window into the next keeps the
    // profile from before the first, so the end of the second still goes back there.
    if (c.activeProfile !== want) {
      if (!prev) before = c.activeProfile
      switchProfile(want, 'the schedule')
    } else if (!prev) {
      before = null
    }
    return
  }
  if (prev) {
    // The window ended: back to where you were, unless you've switched somewhere else yourself meanwhile.
    const back = before
    before = null
    if (back && back !== prev && c.activeProfile === prev && c.profiles.some((p) => p.id === back))
      switchProfile(back, 'the schedule ended')
    else log('schedule: window ended; staying on', c.activeProfile)
  }
}

export function initSchedule(): void {
  checkSchedule()
  setInterval(checkSchedule, CHECK_MS)
  // After sleep or a locked screen the clock may have jumped past an edge.
  powerMonitor.on('resume', checkSchedule)
  powerMonitor.on('unlock-screen', checkSchedule)
}
