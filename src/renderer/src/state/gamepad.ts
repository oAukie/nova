// Controller input (3.0): the browser's Gamepad API, read ~33 times a second only while Nova is the active window and
// a controller is connected (nothing watches the controller otherwise; it's read-only, Nova never rumbles or writes to it). Buttons
// fire once per press; the D-pad and the left stick repeat after 350 ms, then every 120 ms.
//
// Dev switch NOVA_FAKE_PAD (AppInfo.fakePad): window.__novaPad.press('a' | 'down' | …) drives the same handlers and a
// real controller is never read, so tests never touch the user's controller.
import { useEffect, useRef } from 'react'

export type PadButton =
  'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'view' | 'menu' | 'up' | 'down' | 'left' | 'right'

export const PAD_BUTTONS: readonly PadButton[] = [
  'a',
  'b',
  'x',
  'y',
  'lb',
  'rb',
  'view',
  'menu',
  'up',
  'down',
  'left',
  'right'
]

/** The "standard" mapping (Xbox layout): button index → name. Triggers, stick clicks and the guide button are ignored. */
const BUTTONS: [number, PadButton][] = [
  [0, 'a'],
  [1, 'b'],
  [2, 'x'],
  [3, 'y'],
  [4, 'lb'],
  [5, 'rb'],
  [8, 'view'],
  [9, 'menu'],
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right']
]
const REPEATS = new Set<PadButton>(['up', 'down', 'left', 'right'])
const DEAD_ZONE = 0.5
const REPEAT_FIRST_MS = 350
const REPEAT_MS = 120

/** What's held right now on one controller (buttons plus the left stick as directions). */
export function heldOf(pad: Pick<Gamepad, 'buttons' | 'axes'>): Set<PadButton> {
  const held = new Set<PadButton>()
  for (const [i, name] of BUTTONS) if (pad.buttons[i]?.pressed) held.add(name)
  const [x = 0, y = 0] = pad.axes
  if (x <= -DEAD_ZONE) held.add('left')
  if (x >= DEAD_ZONE) held.add('right')
  if (y <= -DEAD_ZONE) held.add('up')
  if (y >= DEAD_ZONE) held.add('down')
  return held
}

/**
 * Presses from one frame to the next: new presses fire at once, held directions repeat. `since` remembers when each
 * held direction last fired (and is updated). Pure, for the unit checks.
 */
export function pressesBetween(
  before: ReadonlySet<PadButton>,
  now: ReadonlySet<PadButton>,
  at: number,
  since: Map<PadButton, { first: number; last: number }>
): PadButton[] {
  const out: PadButton[] = []
  for (const b of now) {
    if (!before.has(b)) {
      out.push(b)
      if (REPEATS.has(b)) since.set(b, { first: at, last: at })
    } else if (REPEATS.has(b)) {
      const s = since.get(b)
      if (!s) since.set(b, { first: at, last: at })
      else if (at - s.first >= REPEAT_FIRST_MS && at - s.last >= REPEAT_MS) {
        out.push(b)
        s.last = at
      }
    }
  }
  for (const b of [...since.keys()]) if (!now.has(b)) since.delete(b)
  return out
}

type Handler = (button: PadButton) => void

/** Fake presses (NOVA_FAKE_PAD) go to every page handler that's listening. */
const fakeHandlers = new Set<Handler>()
declare global {
  interface Window {
    __novaPad?: { press: (button: string) => boolean }
  }
}
function installFakePad(): void {
  if (window.__novaPad) return
  window.__novaPad = {
    press: (button) => {
      if (!PAD_BUTTONS.includes(button as PadButton)) return false
      for (const h of [...fakeHandlers]) h(button as PadButton)
      return fakeHandlers.size > 0
    }
  }
}

/**
 * Calls `onPress` for each controller press while `enabled`. Reads the controller only while this window has focus
 * and a controller is connected; buttons already held when the window gets focus don't fire.
 */
export function usePad(enabled: boolean, fake: boolean, onPress: Handler): void {
  const handler = useRef(onPress)
  useEffect(() => {
    handler.current = onPress
  })

  useEffect(() => {
    if (!enabled) return
    const fire: Handler = (b) => handler.current(b)
    if (fake) {
      installFakePad()
      fakeHandlers.add(fire)
      return () => {
        fakeHandlers.delete(fire)
      }
    }
    if (typeof navigator.getGamepads !== 'function') return

    let timer: ReturnType<typeof setInterval> | undefined
    let before = new Set<PadButton>()
    const since = new Map<PadButton, { first: number; last: number }>()
    let fresh = true

    const read = (): Set<PadButton> => {
      const held = new Set<PadButton>()
      for (const pad of navigator.getGamepads())
        if (pad?.connected) for (const b of heldOf(pad)) held.add(b)
      return held
    }
    const anyPad = (): boolean => navigator.getGamepads().some((p) => !!p?.connected)

    const stop = (): void => {
      clearInterval(timer)
      timer = undefined
    }
    const tick = (): void => {
      if (!document.hasFocus() || !anyPad()) return stop() // focus / gamepadconnected start it again
      const now = read()
      if (fresh) {
        // Whatever is held as reading starts (the key combo that switched windows, a resting stick) doesn't count.
        fresh = false
        before = now
        return
      }
      const presses = pressesBetween(before, now, performance.now(), since)
      before = now
      for (const b of presses) handler.current(b)
    }
    /** `counts`: the press that woke the controller up (Chromium only reports one after a press) is a real one. */
    const start = (counts: boolean): void => {
      if (timer || !document.hasFocus() || !anyPad()) return
      fresh = !counts
      before = new Set()
      since.clear()
      timer = setInterval(tick, 30) // ~33 reads a second: plenty for menus, and no extra frames for the page
      tick()
    }
    const onFocus = (): void => start(false)
    const onConnect = (): void => start(true)
    start(false)
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', stop)
    window.addEventListener('gamepadconnected', onConnect)
    return () => {
      stop()
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', stop)
      window.removeEventListener('gamepadconnected', onConnect)
    }
  }, [enabled, fake])
}
