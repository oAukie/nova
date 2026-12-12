// The "What's new" card shown once after an update (2.3). Only versions listed here get a card. A patch release
// without an entry of its own shows the newest card you haven't seen yet (2.6 → 3.0.1 still shows 3.0's), else it
// updates quietly (3.0.0 → 3.0.1).

export interface WhatsNew {
  title: string
  points: string[]
  /** Smart-search commands the card offers to try ("try: remind me in 20 min …"). */
  tryThis?: string
}

export const WHATS_NEW: Record<string, WhatsNew> = {
  '3.1.0': {
    title: 'Nova 3.1',
    points: [
      'Right-click a screenshot → Use as Nova’s background (or with its colors too). Undo puts your old look back.',
      'Recent searches: your last 5 wait under the empty search box and in the Quick bar; ↑ brings the last one back.',
      'Tighter security: every Nova window is sandboxed, and nothing can steer Nova’s pages to another site.',
      'Lighter on your PC: the GPU readings and the Steam update check do far less work in the background.',
      'Fixes: the dailies reminder says the real time left, “panel” finds the in-game panel first, and more.'
    ],
    tryThis: 'game panel'
  },
  '3.0.0': {
    title: 'Nova 3.0: Nova Home',
    points: [
      'Pages: edit mode → Layout puts sections, widgets and shelves in up to three columns, on up to eight pages.',
      'Controller view: press any button on a controller while Nova is in front (or type “controller”).',
      'In-game panel: Ctrl + Alt + G over a game for where you left off, dailies, its notebook, timer and music.',
      'Each game gets a notebook and dailies that reset on their own schedule; covers show how many are left.',
      'New widgets in Layout → Add to this page: day timeline, habits, dailies and live web panels.',
      'Search shortcuts (“yt lofi”), files in search, and a side screen for your other monitor (Settings → Side screen).'
    ],
    tryThis: 'controller view'
  },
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

const versionParts = (v: string): number[] => v.split('.').map((n) => Number.parseInt(n, 10) || 0)

/** Negative when a is older than b, 0 when they're the same version, positive when a is newer ('3.0.1' vs '3.0.0'). */
export function compareVersions(a: string, b: string): number {
  const x = versionParts(a)
  const y = versionParts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d) return d
  }
  return 0
}

/**
 * The card to show after an update: the newest notes up to the running version that are newer than the last version
 * whose card was seen. Undefined = nothing new to show.
 */
export function whatsNewFor(
  version: string,
  seen: string | undefined,
  notes: Record<string, WhatsNew> = WHATS_NEW
): WhatsNew | undefined {
  const fits = Object.keys(notes)
    .filter((v) => compareVersions(v, version) <= 0 && (!seen || compareVersions(v, seen) > 0))
    .sort(compareVersions)
  const newest = fits[fits.length - 1]
  return newest ? notes[newest] : undefined
}
