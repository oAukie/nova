// The "What's new" card shown once after an update (2.3). Only versions listed here get a card; a patch release
// without an entry just updates quietly.

export interface WhatsNew {
  title: string
  points: string[]
  /** Smart-search commands the card offers to try ("try: remind me in 20 min …"). */
  tryThis?: string
}

export const WHATS_NEW: Record<string, WhatsNew> = {
  '2.3.0': {
    title: 'Nova 2.3: Nova anywhere',
    points: [
      'Quick search: press Ctrl + Alt + K anywhere for a small search bar (change it in Settings → Behavior).',
      'Reminders and timers from search: “remind me in 20 min to stretch”, “timer 5m”, “raid at 9pm”.',
      'Give any tile its own shortcut: right-click → Edit → Shortcut.',
      'Hover a folder tile to peek at its newest files, and drag a file straight into another app.',
      'Arrow keys move across your tiles; press ? to see every shortcut.',
      'Automatic daily backups (Settings → Your data), and a jump list on the taskbar icon.'
    ],
    tryThis: 'remind me in 20 min to stretch'
  }
}
