// The "What's new" card shown once after an update (2.3). Only versions listed here get a card; a patch release
// without an entry just updates quietly.

export interface WhatsNew {
  title: string
  points: string[]
  /** Smart-search commands the card offers to try ("try: remind me in 20 min …"). */
  tryThis?: string
}

export const WHATS_NEW: Record<string, WhatsNew> = {
  '2.6.0': {
    title: 'Nova 2.6: Make it yours',
    points: [
      'Stacks: in edit mode, drag a tile onto another and hold, or right-click → Add to stack….',
      'Edit mode now arranges your widgets and games shelves too: drag, hide, and pick S / M / L sizes.',
      'Themes in Settings → Look: seven to start, save your own, share them as .novatheme files, one per profile.',
      'Follow the art (Settings → Look): the accent takes its colors from your album art or the spotlight game.',
      'Edit → More options: arguments and a start folder for programs, a browser or an app window for websites.',
      'Search is faster on big layouts, and your tiles show up sooner.'
    ],
    tryThis: 'edit'
  },
  '2.5.0': {
    title: 'Nova 2.5: Pick up where you left off',
    points: [
      'After you play, the recap asks where you left off and shows it on the cover, the spotlight and the game page.',
      'The recap lists the Steam achievements you unlocked, and a toast shows each one while Nova is open.',
      'A recap of your week each week, and a Rewind story of each month (and in December, the year).',
      'Jump back in learns when you usually open things and puts them first at those times.',
      'Star your screenshots, browse them by game, and copy the newest one with a shortcut (Settings → Widgets).'
    ],
    tryThis: 'rewind'
  },
  '2.4.0': {
    title: 'Nova 2.4: Every game, every detail',
    points: [
      'Games from the Xbox app and Riot Client now show up next to Steam and Epic.',
      'Right-click a game → Details… for its hours, a 14-day chart, achievements, screenshots and size.',
      'Covers show Steam updates: “Update waiting”, “Updating 42%”, “Installing”.',
      'Tag games Playing / Up next / Finished / Dropped; the Up next shelf and Surprise me use them.',
      'Settings → Game storage lists your games by size and by when you last played them.',
      'Right-click the clock to show seconds or switch 12/24-hour time.'
    ],
    tryThis: 'storage'
  },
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
