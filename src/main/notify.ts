// Windows notifications that bring Nova forward when clicked (focus timer, game events, game-time reminder).
// Each one stays referenced until it's clicked or closed: a Notification that gets garbage-collected can lose its
// click handler, and the click would then do nothing.
import { Notification } from 'electron'
import { showWindow } from './behavior'

/** Notifications still on screen or in the notification center (oldest first). */
const live: Notification[] = []
/** Old toasts sit in the notification center without a 'close' event; don't keep more than this. */
const MAX_LIVE = 20

export function showNotification(title: string, body: string, silent: boolean): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body, silent })
  const forget = (): void => {
    const i = live.indexOf(n)
    if (i >= 0) live.splice(i, 1)
  }
  n.on('click', () => {
    forget()
    showWindow()
  })
  n.on('close', forget)
  n.on('failed', forget)
  live.push(n)
  if (live.length > MAX_LIVE) live.shift()
  n.show()
}
