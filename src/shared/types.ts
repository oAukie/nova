// Types shared by the main process, preload, and renderer.
import type { GameSource } from './games'

/** What a tile opens. */
export type ItemKind = 'app' | 'game' | 'web' | 'path' | 'group' | 'stack'

/**
 * One thing a launch group opens. A self-contained copy of a tile (or an app/site picked for the group), so
 * deleting or editing the original tile never breaks the group.
 */
export interface GroupStep {
  id: string
  name: string
  kind: Exclude<ItemKind, 'group' | 'stack'>
  target: string
  icon?: string
  glyph?: string
  colors?: [string, string]
  cover?: string
  startMenuName?: string
  /** Wait this long before opening this step, in ms (0-10 000). */
  delayMs?: number
  /** Programs (.exe targets, 2.6): command-line arguments, passed exactly as typed (≤ 500 characters). */
  args?: string
  /** Programs: the folder it starts in (absolute). Unset = the program's own folder. */
  cwd?: string
  /** Websites (2.6): which browser opens it (an id from listBrowsers()). Unset = Settings → Behavior's choice. */
  browser?: string
  /** Websites: open as an app window (Chrome, Edge, Brave, Vivaldi). */
  appWindow?: boolean
}

export interface LaunchItem {
  id: string
  kind: ItemKind
  name: string
  /**
   * How to open it. One of:
   * - a Start menu AppID (opened through `shell:AppsFolder\<AppID>`), e.g. `com.squirrel.Discord.Discord`
   * - an absolute path to an .exe / .lnk / file / folder
   * - a URI: `https://…`, `steam://rungameid/…`, `com.epicgames.launcher://…`
   */
  target: string
  /** Icon file name in the app's icons folder (renderer shows it as `nova-icon://i/<file>`). */
  icon?: string
  /** Built-in glyph chosen by the user (see renderer/src/lib/visuals.ts). Shown instead of `icon`. */
  glyph?: string
  /** Two-stop gradient behind a glyph or monogram. */
  colors?: [string, string]
  /** Tall 2:3 cover art file name (icons folder), used by game tiles. '' = the user removed it (don't auto-fill). */
  cover?: string
  /** Wide background art + transparent logo, combined into a cover when there's no portrait art. */
  hero?: string
  logo?: string
  /** Where a game came from, shown as a badge. */
  source?: GameSource | 'manual'
  /** Original Start menu name, used to re-find the app if its path changes after an update. */
  startMenuName?: string
  launchCount?: number
  lastLaunchedAt?: number
  /** Launch groups (kind 'group'): what it opens, in order (1-12 steps, no groups inside groups). */
  steps?: GroupStep[]
  /** The user's own Work Mode choice for this tile; unset = Nova decides (src/shared/workMode.ts). */
  workMode?: 'show' | 'hide'
  /** A global shortcut that opens this tile from anywhere (Electron accelerator, e.g. 'Control+Alt+1'). */
  hotkey?: string
  /** Stacks (kind 'stack', 2.6): the tiles inside, 1-24, never another stack (src/shared/stacks.ts). */
  items?: LaunchItem[]
  /** Programs (.exe targets, 2.6): command-line arguments, passed exactly as typed (≤ 500 characters). */
  args?: string
  /** Programs: the folder it starts in (absolute). Unset = the program's own folder. */
  cwd?: string
  /** Websites (2.6): which browser opens it (an id from listBrowsers()). Unset = Settings → Behavior's choice. */
  browser?: string
  /** Websites: open as an app window (Chrome, Edge, Brave, Vivaldi). */
  appWindow?: boolean
}

export interface Section {
  id: string
  title: string
  /** 'tiles' = square icon tiles, 'covers' = tall game covers. */
  layout: 'tiles' | 'covers'
  items: LaunchItem[]
}

/** User settings (stored in config.json). Defaults live in shared/settings.ts. */
export interface Settings {
  /** Shown in the greeting ("Good morning, <name>"). */
  userName?: string
  /** Accent color preset key (see ACCENTS in renderer/src/lib/visuals.ts). */
  accent?: string
  /** Darkness of the tint over the background, 0.15 (light) to 0.75 (dark). */
  tint?: number
  /**
   * Window background. 'solid' looks the same focused or not; 'glass' is Windows 11 acrylic, which Windows only
   * draws while Nova is the active window (it falls back to a flat color otherwise); 'image' is the user's own
   * picture (backgroundImage), blurred and dimmed.
   */
  surface?: 'solid' | 'glass' | 'image'
  /** Background picture file name in the icons folder ('bg-<hash>.<ext>'), used when surface is 'image'. */
  backgroundImage?: string
  /** Blur of the background picture, 0-40 px. */
  backgroundBlur?: number
  /** A dot on tiles whose app or game is running. */
  showRunning?: boolean
  /** The focus timer widget, and its focus/break lengths in minutes. */
  showTimer?: boolean
  timerPreset?: '25/5' | '50/10' | '90/15'
  /** A soft chime when a focus or break period ends. */
  timerSound?: boolean
  /** The "Continue playing / Surprise me" banner at the top of the games section. */
  showSpotlight?: boolean
  tileSize?: 'compact' | 'normal' | 'large'
  showStats?: boolean
  showNotes?: boolean
  /** true: the window's close button hides Nova to the tray instead of quitting. */
  closeToTray?: boolean
  /** Global shortcut that brings Nova forward (Electron accelerator); '' = off. */
  hotkey?: string
  /** Start Nova when you sign in to Windows. Only applied by the installed app. */
  startAtLogin?: boolean
  /** When the opening animation plays: first open of the day, every launch, or never. */
  intro?: 'daily' | 'always' | 'off'
  /** Check GitHub for new versions in the background and download them. Installed app only. */
  autoUpdate?: boolean
  /** Show the now-playing bar in the header while music or video plays. */
  showMedia?: boolean
  /** Now playing: 'expanded' = card with a seek bar, times, shuffle/repeat; 'compact' = slim bar. */
  mediaStyle?: 'expanded' | 'compact'
  /** Now playing: follow any media app, or only Spotify. */
  mediaSource?: 'any' | 'spotify'
  /** Now playing: after playback pauses, hide soon (a few seconds), after 2 minutes, or keep showing. */
  mediaHold?: 'soon' | '2m' | 'always'
  /** Now playing: soft album-art glow behind the bar. */
  mediaGlow?: boolean
  /** Where the search box sends a query that nothing in Nova or on the PC matches. */
  searchEngine?: 'google' | 'bing' | 'duckduckgo'
  /** "Jump back in": a row of the tiles you open most, above the board. */
  showRecent?: boolean
  /** true once the first-run welcome was finished or skipped. */
  welcomed?: boolean
  /** Screen time widget, and the background tracking of which apps are open (time open per app). */
  showScreenTime?: boolean
  /** Screenshots & clips widget. */
  showCaptures?: boolean
  /** 3.0 widgets: Day timeline (also turns on the hour-by-hour tracking while it's placed), Habits, Dailies. */
  showTimeline?: boolean
  showHabits?: boolean
  showDailies?: boolean
  /** 3.0: pressing a controller button while Nova is the active window opens the controller view. */
  padOpens?: boolean
  /**
   * 3.0 side screen: one page of the active profile shown full-size on another monitor (its own window, display and
   * launching only). sideDisplay = Electron display id ('' = the first monitor that isn't the main one); sidePage =
   * page id ('' = the profile's first page).
   */
  sideScreen?: boolean
  sideDisplay?: string
  sidePage?: string
  /** Capture folders Nova found by itself but the user switched off (source ids, see CaptureSource). */
  captureOff?: string[]
  /** Extra capture folders the user added (absolute paths). */
  captureFolders?: string[]
  /** A recap card after each game session. */
  showRecap?: boolean
  /** Steam achievement progress on covers, and the "Almost 100%" shelf. */
  showAchievements?: boolean
  /** The "Up next" shelf: games tagged Playing / Up next (2.4). */
  showUpNext?: boolean
  /** Global shortcut that shows/hides the mini dock (Electron accelerator); '' = off. */
  dockHotkey?: string
  /** Show the mini dock while Nova's window is minimized. */
  dockWhenMinimized?: boolean
  /** Tile ids shown in the dock (from any profile). Empty = the top "Jump back in" tiles. */
  dockItems?: string[]
  /** Profile to switch to while a game is running ('' = off). Switches back when the game closes. */
  gamingProfile?: string
  /** Turn Work Mode on during the focus timer's focus rounds, whatever the profile. */
  workDuringFocus?: boolean
  /** The clock's format: 'auto' follows Windows' own time format; '12' / '24' pick one. */
  clockHours?: 'auto' | '12' | '24'
  /** Show seconds on the big clock. */
  clockSeconds?: boolean
  /** The Game events widget (countdowns to events you set). Alerts fire either way. */
  showEvents?: boolean
  /** Remind once a day when today's game time passes this many minutes (0 = off). See GAME_LIMITS. */
  gameLimitMin?: number
  /** Global shortcut for the Quick bar (a small search that opens anywhere); '' = off. See QUICK_HOTKEY_CHOICES. */
  quickHotkey?: string
  /** "Jump back in" also lists the files you opened lately (Windows' own Recent list, read-only). */
  showRecentFiles?: boolean
  /** A small snapshot of the layout and notes once a day (backups folder, newest 7 kept). */
  autoBackup?: boolean
  /** Also keep a full backup (with icons) in this folder, e.g. one OneDrive syncs; '' = off. Newest 3 kept. */
  backupFolder?: string
  /** The one-time "keep Nova in the tray so reminders still go off?" question was answered. */
  closeAsked?: boolean
  /** The newest version whose "What's new" card was shown (or skipped on a fresh install). */
  seenVersion?: string
  /** 2.5: a "your week" card in the games area each week, and a monthly Rewind card. */
  showWeekly?: boolean
  showRewind?: boolean
  /** The Monday (YYYY-MM-DD) of the week whose recap card was dismissed. */
  weekSeen?: string
  /** The month (YYYY-MM) whose Rewind card was dismissed. */
  rewindSeen?: string
  /** Global shortcut that copies the newest screenshot (Electron accelerator); '' = off. See SHOT_HOTKEY_CHOICES. */
  shotHotkey?: string
  /** 3.0: global shortcut for the in-game panel (a side panel over the game); '' = off. See PANEL_HOTKEY_CHOICES. */
  panelHotkey?: string
  /** Widget edit mode (2.6): the side column's order, each widget's size, and the order of the games shelves.
   *  Hiding still uses the show* switches above. Since 3.0 only read once, to build a profile's first page
   *  (shared/layout.ts defaultPages); the layout itself is ProfileMeta.pages. */
  widgetOrder?: WidgetId[]
  widgetSize?: Partial<Record<WidgetId, WidgetSize>>
  shelfOrder?: ShelfId[]
  /** Themes (2.6): the two colors of the 'custom' accent, and the themes the user saved or imported. */
  accentCustom?: [string, string]
  themes?: Theme[]
  /** Adaptive accent (2.6): the accent follows the album art while music plays, else the spotlight game's cover. */
  accentFollow?: boolean
  /** Websites open in this browser (an id from listBrowsers(), 2.6); '' = Windows' default browser. */
  browser?: string
  /** Search shortcuts (3.0): "yt lofi" searches that site. Unset = the starter set (shared/searchKeys.ts). */
  searchShortcuts?: SearchShortcut[]
  /** Search files on this PC (3.0): Windows' own search index, read-only, your user folder only. */
  fileSearch?: boolean
  /** Recent searches (3.1): the last 5 searches you acted on, in Nova's own storage (on by default). */
  recentSearches?: boolean
  /** Dailies (3.0): a Windows notification an hour before a game's daily reset while some are left. Off by default. */
  dailiesAlert?: boolean
}

/**
 * When a game's dailies and weeklies reset (3.0). Times are 'HH:MM' in local time, or UTC when utc is set (many
 * games reset at a fixed UTC hour). The weekly reset is on weekDay (0 = Sunday … 6 = Saturday) at weekTime.
 */
export interface ResetRule {
  dayTime: string
  weekDay: number
  weekTime: string
  utc: boolean
}

/** One thing to do every day or every week; done while doneAt is after the last reset. */
export interface DailyItem {
  id: string
  text: string
  every: 'day' | 'week'
  doneAt?: number
}

export interface Dailies {
  rule: ResetRule
  items: DailyItem[]
}

/** A game's notebook and dailies (3.0). */
export interface GamebookEntry {
  notes: string
  notesAt?: number
  dailies?: Dailies
}

/**
 * gamebook.json (3.0), owned by main. Keys are library keys ("steam:730") or "tile:<id>" for a pinned program that
 * isn't a library game (a standalone Roblox, say).
 */
export interface Gamebook {
  version: 1
  games: Record<string, GamebookEntry>
}

/** A habit (3.0 habit tracker): the days it's meant for (0 = Sunday), an optional glyph and reminder time. */
export interface Habit {
  id: string
  name: string
  days: number[]
  glyph?: string
  /** 'HH:MM': a Windows notification then, if it isn't done yet that day. */
  remindAt?: string
}

/** checkins.json (3.0), owned by main: the habits and the local dates each was done (newest first). */
export interface Checkins {
  version: 1
  habits: Habit[]
  done: Record<string, string[]>
  /** The day each habit's reminder last went off (once a day). */
  reminded?: Record<string, string>
}

/** A search shortcut (3.0): key "yt", name "YouTube", url with %s where the search goes. */
export interface SearchShortcut {
  key: string
  name: string
  url: string
}

/** An installed browser (Windows' registered list, src/main/browsers.ts). */
export interface BrowserInfo {
  id: string
  name: string
  /** Can open a site as an app window. */
  app: boolean
  icon?: string
}

/**
 * A look (2.6): accent, background and darkness. Built-in ones live in shared/theme.ts; saved and imported ones in
 * Settings.themes. A profile can use one (ProfileMeta.look).
 */
export interface Theme {
  id: string
  name: string
  /** An accent preset key, or 'custom' (then accentCustom). */
  accent: string
  accentCustom?: [string, string]
  surface: 'solid' | 'glass' | 'image'
  tint: number
  /** Only for surface 'image': a bg-<hash> file in the icons folder. */
  backgroundImage?: string
  backgroundBlur?: number
}

export type ThemeExport = { ok: true; name: string } | { ok: false; error?: string }
export type ThemeImport = { ok: true; theme: Theme } | { ok: false; error?: string }

/** The side column's widgets (2.6). */
export type WidgetId =
  | 'stats'
  | 'timer'
  | 'events'
  | 'screenTime'
  | 'captures'
  | 'notes'
  /** 3.0: the day timeline, habit tracker and dailies widgets (not placed until the user adds them). */
  | 'timeline'
  | 'habits'
  | 'dailies'
/** The shelves above the first games section (2.6): week/Rewind cards, session recap, spotlight, Up next, Almost 100%. */
export type ShelfId = 'period' | 'recap' | 'spotlight' | 'upNext' | 'almost'
export type WidgetSize = 's' | 'm' | 'l'

/**
 * 3.0 layout (shared/layout.ts): each profile has pages; a page has 1–3 columns; a column is a list of blocks.
 * Every section of the profile is placed exactly once; a widget, shelf or "Jump back in" at most once per profile.
 */
export type ColumnWidth = 'wide' | 'narrow'
export type Block =
  | { type: 'section'; id: string }
  | { type: 'widget'; id: WidgetId; size?: WidgetSize }
  | { type: 'shelf'; id: ShelfId }
  | { type: 'recent' }
  /** A website live inside the board (3.0 web panels). */
  | { type: 'web'; id: string; url: string; name: string; size?: WidgetSize }
export interface Column {
  id: string
  width: ColumnWidth
  blocks: Block[]
}
export interface Page {
  id: string
  name: string
  columns: Column[]
}

/**
 * When a game event happens: once (local 'YYYY-MM-DDTHH:MM', or 'YYYY-MM-DDTHH:MM:SS' for timers), or every week on
 * some days (0 = Sunday) at 'HH:MM'.
 */
export type EventWhen =
  { kind: 'once'; at: string } | { kind: 'weekly'; days: number[]; time: string }

/** A moment in a game to be reminded of (a live event, a weekly reset). src/shared/events.ts, src/main/events.ts. */
export interface GameEvent {
  id: string
  name: string
  when: EventWhen
  /** Minutes before the start for an extra heads-up (0 = none). See EVENT_HEADS_UP. */
  headsUp: number
  /** A pinned game tile (any profile): its cover in the widget, and Play. */
  itemId?: string
  /**
   * Made from search ("remind me in 20 min to …", "timer 5m"): the notification says "Reminder" / "Time's up" instead
   * of "Starting now", it stays visible in Work Mode, and it's removed soon after it goes off.
   */
  reminder?: 'note' | 'timer'
}

/** Things the Quick bar (or another window) asks the hub to do: open a screen, or change something it owns. */
export type HubCommand =
  | { type: 'settings' }
  | { type: 'storage' }
  | { type: 'edit' }
  | { type: 'screen-time' }
  | { type: 'shortcuts' }
  | { type: 'work-mode'; on: boolean }
  | { type: 'focus'; preset: '25/5' | '50/10' | '90/15' }
  | { type: 'clock-seconds'; on: boolean }
  | { type: 'recap'; period: RecapAsk }
  | { type: 'copy-shot' }
  /** 3.0: open a game's notebook or dailies in the hub. */
  | { type: 'notebook'; key: string; name: string; part: 'notebook' | 'dailies' }
  /** 3.0: the controller view. */
  | { type: 'controller' }
  /** 3.0: a game's page in the hub (from the side screen). */
  | { type: 'game'; key: string }
  /** 3.0: turn the side screen on / off (no on = switch it). */
  | { type: 'side'; on?: boolean }
  /** 3.0: show one of the active profile's pages in the hub. */
  | { type: 'page'; id: string; name: string }

/**
 * Which recap to open (2.5): a week counted back from this one (0 = this week so far), a month (no month = last
 * month; a month without a year = the latest one that has started), or a year.
 */
export type RecapAsk =
  | { kind: 'week'; back: number }
  | { kind: 'month'; month?: number; year?: number }
  | { kind: 'year'; year: number }

/** A file or folder Nova shows (a folder tile's peek, recent files). Main keeps the path; the page gets an id. */
export interface FileEntry {
  id: string
  name: string
  isDir: boolean
  /** Last changed (peek) or last opened (recent files), epoch ms. */
  at: number
  /** Windows' icon for it, as a data: URL. */
  icon?: string
  /** File search (3.0): the folder it's in, shortened ("Documents › Taxes"). */
  where?: string
}

/** One automatic backup in Nova's backups folder. */
export interface BackupSnapshot {
  file: string
  /** When it was written (epoch ms). */
  at: number
}

/** A layout profile (e.g. Work, Gaming). */
export interface ProfileMeta {
  id: string
  name: string
  glyph?: string
  /** Accent color preset key used while this profile is active (falls back to Settings → accent). Before 2.6;
   *  a look replaces it. */
  accent?: string
  /** 2.6: a theme id (built-in or saved) used while this profile is active; none = Nova's own look. */
  look?: string
  /** This profile's sections. Only stored for INACTIVE profiles: the active one's are NovaConfig.sections. */
  sections?: Section[]
  /** 3.0: this profile's pages (every profile, the active one too). Missing = built from the old layout. */
  pages?: Page[]
  /** Work Mode: hide games and other distractions while this profile is in use. */
  workMode?: boolean
  /** Switch to this profile during a weekly time window (src/main/schedule.ts). */
  schedule?: ProfileSchedule
}

/** A weekly time window. Days are 0 (Sunday) to 6; times are 'HH:MM'. An end before the start runs past midnight. */
export interface ProfileSchedule {
  on: boolean
  days: number[]
  start: string
  end: string
}

/** Where the updater is at (installed app only). */
export type UpdateStatus =
  | { state: 'disabled' } // running from source
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'none'; checkedAt: number } // up to date
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string }

/** What's playing right now, from Windows' media controls. */
export interface MediaState {
  title: string
  artist: string
  /** Friendly name of the app playing it, e.g. "Spotify". */
  app: string
  playing: boolean
  canToggle: boolean
  canPrev: boolean
  canNext: boolean
  /** Track length in ms (0 = unknown). */
  durationMs: number
  /** Position in ms as of `positionAt` (epoch ms); add the time since then while playing. */
  positionMs: number
  positionAt: number
  canSeek: boolean
  /** null = the app doesn't support it. */
  shuffle: boolean | null
  repeat: 'none' | 'track' | 'list' | null
  /** Nova can bring the app to the front (false for browsers, which would open a new window). */
  canOpen: boolean
  /** Album/video art as a data: URL, when the app provides one. */
  art?: string
  /** 2.6: two accent colors taken from the art (shared/palette.ts), for Settings → Look → Follow the art. */
  palette?: [string, string]
}

/** 'seek' takes a position in ms. */
export type MediaCommand = 'toggle' | 'next' | 'prev' | 'shuffle' | 'repeat' | 'open' | 'seek'

/** Facts about the running app, shown in Settings. */
export interface AppInfo {
  version: string
  /** false while running from source (`npm run dev`). */
  packaged: boolean
  /** The hotkey that is actually registered right now ('' if none). */
  hotkey: string
  /** false when the chosen hotkey couldn't be registered (another app already uses it). */
  hotkeyOk: boolean
  /** Whether Windows will start Nova at sign-in; null when not applicable (dev mode). */
  loginItem: boolean | null
  dataPath: string
  /** Windows' own time format (Settings → Time & language) is 24-hour; null when it couldn't be read. */
  windows24h: boolean | null
  /** The Quick bar's shortcut as registered ('' if none), and false when another app already uses it. */
  quickHotkey: string
  quickHotkeyOk: boolean
  /** 2.5: the copy-last-screenshot shortcut as asked for ('' if none), and false when another app uses it. */
  shotHotkey: string
  shotHotkeyOk: boolean
  /** 3.0: the in-game panel's shortcut as asked for ('' if none), and false when another app uses it. */
  panelHotkey: string
  panelHotkeyOk: boolean
  /** Tile shortcuts that couldn't be registered (another app, or another Nova shortcut, uses them). */
  tileHotkeysTaken: string[]
  /** Dev only (NOVA_FAST_EVENTS): web panels sleep after seconds instead of minutes. */
  fastEvents?: boolean
  /** Dev only (NOVA_FAKE_PAD): the controller view takes pretend button presses (window.__novaPad) instead of a
   *  real controller, which is then never read. */
  fakePad?: boolean
}

export interface NovaConfig {
  /** 3 since Nova 3.0 (pages); 2 = profiles (2.0); 1 = a single layout. */
  version: 3
  /** The ACTIVE profile's layout. Kept at the top level so most code (and older Nova versions) just reads it. */
  sections: Section[]
  settings: Settings
  /** Every profile, in menu order. Inactive ones carry their own `sections`. */
  profiles: ProfileMeta[]
  activeProfile: string
  /** Game events (shared by every profile). Left out when there are none. */
  events?: GameEvent[]
  /** Per game (gameKey): backlog status (2.4). Shared by every profile. Left out when empty. */
  games?: Record<string, GameMeta>
}

/** Backlog status of a game: Playing / Up next / Finished / Dropped. */
export type BacklogStatus = 'playing' | 'next' | 'finished' | 'dropped'

export interface GameMeta {
  status?: BacklogStatus
  /** When the status was set (epoch ms); shelves list the newest first. */
  statusAt?: number
  /** "Where I left off" (2.5): one line the user wrote after a session, shown on the cover, spotlight and game page. */
  leftOff?: { text: string; at: number }
}

/** Longest "where I left off" line. */
export const LEFT_OFF_MAX = 140

/** A Start menu entry found by the scanner. */
export interface StartApp {
  name: string
  appId: string
  icon?: string
  isGame: boolean
  source?: GameSource
  /** The program it starts, when Windows knows it (used to tell whether it's running). */
  exe?: string
}

/** An installed game found in a launcher's library (Steam, Epic, the Xbox app, Riot Client). */
export interface LibraryGame {
  /** 'steam:<appid>', 'epic:<AppName>', 'xbox:<PackageFamilyName>', 'riot:<product>.<patchline>' (shared/games.ts). */
  key: string
  name: string
  source: GameSource
  /** Launch URI (Xbox and Riot games use Nova's own nova-game:// form, see shared/games.ts). */
  target: string
  cover?: string
  hero?: string
  logo?: string
  icon?: string
  /** Where the game is installed (a process inside it means the game is running). */
  installDir?: string
  /** Size on disk in bytes, when the launcher records it (Steam, Epic); the others are measured on request. */
  sizeBytes?: number
  /** Start menu AppIDs that open this same game, so search lists it once. */
  appIds?: string[]
}

/**
 * A game that isn't ready to play (2.4): Steam has an update (or the first install) waiting, paused, downloading or
 * being installed. Keyed by gameKey in GameDownloads; games that are ready aren't listed.
 */
export interface GameDownload {
  state: 'queued' | 'paused' | 'downloading' | 'installing'
  /** 0-1 while downloading / installing, when Steam says how far it is. */
  progress?: number
  /** Bytes still to download (or install). */
  bytesLeft?: number
}

export type GameDownloads = Record<string, GameDownload>

/** Everything the game page shows that the library entry doesn't carry (2.4). */
export interface GameDetail {
  key: string
  /** Size on disk in bytes (measured when the launcher doesn't record it), or undefined while unknown. */
  sizeBytes?: number
  installDir?: string
  /** Nova's own play sessions of this game (newest first, ≤ 200 kept by Nova overall). */
  sessions: { start: number; end: number }[]
  /** Steam achievements, locked ones included (locked hidden ones carry no description). */
  achievements?: AchievementList
  /** Screenshots and clips of this game, newest first (≤ 12), and how many in all. */
  captures: CaptureItem[]
  captureCount: number
  /** Whether the launcher has its own uninstall dialog Nova can open (Steam), else Windows' Installed apps. */
  uninstall: 'launcher' | 'windows' | null
}

/** The in-game panel (3.0): the game you're playing right now, as far as Nova can tell. */
export interface PanelGame {
  /** Notebook & dailies key: the library key, else tile:<id> for a pinned game that isn't in a library. */
  bookKey: string
  /** The library key (where you left off, achievements, screenshots, art); none for a pinned exe game. */
  libraryKey?: string
  name: string
  icon?: string
  cover?: string
  /** When this play session started (epoch ms); unknown when Nova only just started looking. */
  since?: number
  /** Seconds of it today (screen time counts), when Nova counts them. */
  todaySec?: number
}

export interface PanelState {
  game: PanelGame | null
  /** When main worked it out (epoch ms): "for 42 min" counts from here, so render stays pure. */
  at: number
}

export interface AchievementList extends AchievementInfo {
  list: { name: string; desc?: string; at: number; hidden?: boolean }[]
}

/** Installed games by size for Settings → Storage (2.4). */
export interface GameSize {
  key: string
  sizeBytes: number
  /** Measured (true) or recorded by the launcher (false). */
  measured?: boolean
}

/** Hours played and last played, per gameKey. Steam only (Epic keeps no local playtime). */
export type GameStats = Record<string, { playtimeMin: number; lastPlayed: number }>

/** The focus timer, owned by the main process so it keeps going while Nova is hidden. */
export interface TimerState {
  phase: 'idle' | 'focus' | 'break' | 'long'
  running: boolean
  /** When the current phase ends (epoch ms) while running; null while paused or idle. */
  endsAt: number | null
  /** Time left while paused (and the full length while idle). */
  remainingMs: number
  /** Full length of the current phase. */
  durationMs: number
  /** Focus round 1-4; every 4th break is a long one. */
  round: number
  /** Set only on the update sent when a phase runs out by itself (the page plays its chime). */
  finished?: 'focus' | 'break'
}

export type TimerCommand = 'start' | 'pause' | 'reset' | 'skip'

/** One app (or game) in screen time, with how long it was open. */
export interface ScreenTimeApp {
  key: string
  name: string
  seconds: number
  /** Icon file (icons folder) for apps; cover for games. */
  icon?: string
  cover?: string
  isGame?: boolean
}

/** One play session of a library game, seen by Nova's activity tracker. */
export interface GameSession {
  id: string
  /** gameKey, e.g. 'steam:620'. */
  key: string
  name: string
  start: number
  end: number
  /** The recap card for it was shown and dismissed. */
  seen?: boolean
}

/** What the Screen time widget and the session recap show. */
export interface ActivitySummary {
  /** false when screen time and session recap are both off (nothing is tracked). */
  tracking: boolean
  today: { tracked: number; apps: ScreenTimeApp[]; focus?: { rounds: number; minutes: number } }
  /** Last 7 days, oldest first; `tracked` = seconds with at least one app open. */
  week: { days: { date: string; tracked: number }[]; apps: ScreenTimeApp[] }
  /** Newest first. */
  sessions: GameSession[]
  /** Games running right now. */
  playing: { key: string; name: string; start: number }[]
  /** The Day timeline widget's data (3.0), only while it's switched on and placed on a page. */
  timeline?: ActivityTimeline
}

/**
 * Day timeline (3.0): for each hour 0–23 of today and yesterday, whole seconds per program in front. Keys are screen
 * time keys (names in `names`), 'nova' (Nova itself) or 'other' (a program without a tile or Start menu entry).
 */
export interface ActivityTimeline {
  /** The hour it is now (0–23, local), so the page can mark it without reading the clock while drawing. */
  hour: number
  today: Record<string, number>[]
  yesterday: Record<string, number>[]
  names: Record<string, { name: string; icon?: string; cover?: string; isGame?: boolean }>
}

/** The session recap card: the newest game session not dismissed yet, and what was captured during it. */
export interface SessionRecap {
  session: GameSession
  /** Screenshots and clips taken during the session (newest first, up to 4), and how many in all. */
  captures: CaptureItem[]
  captureCount: number
  /** Art from the Steam/Epic library (icons folder), when known. */
  cover?: string
  hero?: string
  /** Steam achievements unlocked during the session (2.5), oldest first, and the game's progress after it. */
  unlocked?: { name: string; desc?: string; at: number }[]
  progress?: { done: number; total: number }
}

/** A week, month or year of play (2.5): the weekly recap card and the Rewind. Dates are local 'YYYY-MM-DD'. */
export interface PeriodRecap {
  kind: 'week' | 'month' | 'year'
  from: string
  to: string
  /** Every day of the period, in order. */
  days: { date: string; gameSec: number; trackedSec: number }[]
  gameSec: number
  trackedSec: number
  /** Game time in the period before (same length); null when Nova has nothing from then. */
  prevGameSec: number | null
  /** Most played first (up to 10). `libraryKey` is set for launcher games (game page, art). */
  games: {
    key: string
    libraryKey?: string
    name: string
    sec: number
    sessions: number
    longest: number
    cover?: string
    icon?: string
    hero?: string
    /** Never played before this period (only when history reaches back further). */
    first?: boolean
  }[]
  apps: { key: string; name: string; sec: number; icon?: string }[]
  sessions: number
  longest: { name: string; sec: number; date: string } | null
  bestDay: { date: string; sec: number } | null
  streak: number
  activeDays: number
  focus: { rounds: number; minutes: number }
  /** Steam achievements unlocked in the period: how many, and the newest (up to 12). */
  achievements: { count: number; items: { key: string; game: string; name: string; at: number }[] }
  /** Screenshots and clips taken in the period: how many, and the best (favorites first, then newest; up to 6). */
  captures: { count: number; items: CaptureItem[] }
}

/** Achievements that unlocked while Nova was on screen (2.5): the hub shows a toast. */
export interface UnlockNotice {
  key: string
  game: string
  names: string[]
  done: number
  total: number
  /** When the newest of them unlocked (ms): the hub updates the cover's count without a re-scan. */
  lastAt: number
}

/** A screenshot or clip from a capture folder. The renderer never gets its path, only an id. */
export interface CaptureItem {
  id: string
  kind: 'image' | 'video'
  /** File name without folders. */
  name: string
  /** Game name, when Nova can tell (Steam appid folder, or a Game Bar file name). */
  game?: string
  gameKey?: string
  /** File time (epoch ms). */
  takenAt: number
  /** Thumbnail file in the icons folder (thumbs/...). */
  thumb?: string
  /** CaptureSource id it came from. */
  source: string
  /** Starred by the user (2.5). */
  fav?: boolean
}

/** Screenshots & clips of one game (2.5 gallery "By game"). */
export interface CaptureAlbum {
  /** The game's library key, else 'name:<game name>', else 'other'. */
  id: string
  game: string
  gameKey?: string
  count: number
  /** Thumbnail of its newest screenshot. */
  thumb?: string
}

/** A folder Nova looks in for screenshots and clips. */
export interface CaptureSource {
  /** 'steam', 'gamebar', 'nvidia', … or 'custom:<n>'. */
  id: string
  label: string
  /** Shown in Settings so the user knows where it looks. */
  path: string
  on: boolean
  custom: boolean
}

/** Steam achievements for one game. */
export interface AchievementInfo {
  done: number
  total: number
  /** Newest unlock (epoch ms), 0 if none. */
  lastAt: number
}

export type Achievements = Record<string, AchievementInfo>

export interface AchievementDetail extends AchievementInfo {
  /** Newest first, up to 5. */
  recent: { name: string; at: number }[]
}

/** Progress of a running launch group (pushed while it opens its steps). */
export interface GroupProgress {
  id: string
  done: number
  total: number
  finished: boolean
  /** Names of steps that couldn't be opened (set when finished). */
  failed?: string[]
}

/** One live sample for the System widget. Sizes are bytes; loads and temps are plain numbers. */
export interface SystemStats {
  cpu: { load: number; model: string; ghz: number; threads: number }
  memory: { used: number; total: number }
  /** Missing when no GPU was found. load/temp are only known for NVIDIA cards (via nvidia-smi). */
  gpu?: { name: string; load?: number; temp?: number; memUsed?: number; memTotal?: number }
  disks: { mount: string; used: number; total: number }[]
  at: number
}

export interface Todo {
  id: string
  text: string
  done: boolean
}

/** An addition made by main (smart search): a new to-do, or a line appended to the notes. */
export interface NotesChange {
  todo?: Todo
  note?: string
}

/** Contents of %APPDATA%\Nova\notes.json. */
export interface NotesData {
  todos: Todo[]
  notes: string
  tab: 'todo' | 'notes'
}

/** A .novabackup file: layout + settings + notes + the icon/cover files tiles reference (base64). */
export interface NovaBackup {
  format: 'nova-backup'
  version: 1
  exportedAt: string
  config: NovaConfig
  notes: NotesData | null
  /** 3.0: game notebooks and dailies (missing in older backups). */
  gamebook?: Gamebook | null
  /** 3.0: habits and their check-ins (missing in older backups). */
  checkins?: Checkins | null
  files: Record<string, string>
}

/** What a backup contains, shown before restoring. */
export interface BackupSummary {
  sections: number
  tiles: number
  todos: number
  hasNotes: boolean
  files: number
  date: string
}

/** A file, folder, or program the user picked in a file dialog. */
export interface PickedPath {
  path: string
  name: string
  isDirectory: boolean
  icon?: string
}

export type LaunchResult =
  | {
      ok: true
      /** Set when the app moved and Nova re-found it in the Start menu. */ newTarget?: string
      /** Something worth saying even though it opened (e.g. the chosen browser is gone: opened in the default). */
      note?: string
    }
  | { ok: false; error: string }

/** The API the preload script exposes to the renderer as `window.api`. */
export interface NovaApi {
  getConfig(): Promise<NovaConfig>
  saveConfig(config: NovaConfig): Promise<void>
  launch(itemId: string): Promise<LaunchResult>
  /** Opens an unpinned search result: a Start menu app (by AppID) or a library game (by gameKey). */
  launchFound(kind: 'app' | 'game', key: string): Promise<LaunchResult>
  /** Opens the query as a site, or searches the web for it with the chosen engine. */
  webSearch(query: string): Promise<boolean>
  /** A search shortcut ("yt lofi", 3.0): main matches the text against its own settings and opens the site. */
  searchShortcut(query: string): Promise<boolean>
  reveal(itemId: string): Promise<void>
  scanApps(force?: boolean): Promise<StartApp[]>
  /** Installed Steam + Epic games with cover art copied into the icons folder. */
  scanGames(force?: boolean): Promise<LibraryGame[]>
  pickPaths(kind: 'folder' | 'file' | 'program'): Promise<PickedPath[]>
  /** Browsers installed on this PC (2.6), for "Open in". */
  listBrowsers(): Promise<BrowserInfo[]>
  /** Lets the user choose an image; copies it into the icons folder and returns its file name. */
  pickImage(): Promise<string | null>
  /** Downloads the site's best icon into the icons folder and returns its file name. */
  fetchFavicon(url: string): Promise<string | null>
  /** Live system stats every ~2s. Returns an unsubscribe function. */
  onStats(callback: (stats: SystemStats) => void): () => void
  /** Pause/resume stats (e.g. while the page is hidden). */
  setStatsActive(active: boolean): void
  getNotes(): Promise<NotesData>
  saveNotes(data: NotesData): Promise<void>
  /** Blocking save, only for when the window is closing. */
  saveNotesSync(data: NotesData): void
  getAppInfo(): Promise<AppInfo>
  /** Opens %APPDATA%\Nova in File Explorer. */
  openDataFolder(): Promise<void>
  /** Save a backup file (asks where). null if cancelled. */
  backupExport(): Promise<BackupSummary | null>
  /** Pick a backup (or a Nova data folder's config.json) and read it; nothing changes yet. null if cancelled. */
  backupChooseRestore(): Promise<BackupSummary | null>
  /** Apply the backup chosen with backupChooseRestore (replaces layout, settings, notes). */
  backupApplyRestore(): Promise<void>
  getUpdateStatus(): Promise<UpdateStatus>
  /** Check GitHub for a newer Nova now (downloads it if found). */
  checkForUpdates(): Promise<void>
  /** Quit, install the downloaded update, and reopen Nova. */
  installUpdate(): void
  onUpdateStatus(callback: (status: UpdateStatus) => void): () => void
  /** What's playing (null = nothing). Runs only while subscribed. Returns an unsubscribe function. */
  onMedia(callback: (media: MediaState | null) => void): () => void
  /** Pause/resume the media watcher (e.g. while the page is hidden). */
  setMediaActive(active: boolean): void
  mediaControl(command: MediaCommand, value?: number): void
  /** Ids of tiles whose app or game is running. Runs only while subscribed. Returns an unsubscribe function. */
  onRunning(callback: (ids: string[]) => void): () => void
  setRunningActive(active: boolean): void
  /** Lets the user pick a picture; copies it into Nova's folder and returns its file name. */
  pickBackground(): Promise<string | null>
  /** Copies the current Windows desktop wallpaper into Nova's folder and returns its file name. */
  wallpaperBackground(): Promise<string | null>
  /** Saves a theme as a .novatheme where the user picks (its picture only when withPicture). */
  exportTheme(theme: Theme, withPicture: boolean): Promise<ThemeExport>
  /** Reads a .novatheme the user picks; an embedded picture is checked and copied in. ok false + no error = cancelled. */
  importTheme(): Promise<ThemeImport>
  /** Two accent colors from a picture in Nova's icons folder (a game cover), or null when it's mostly grey. */
  artPalette(file: string): Promise<[string, string] | null>
  /** The hub's adaptive accent (null = the theme's), passed on to the dock and the Quick bar. */
  setAdaptiveAccent(colors: [string, string] | null): void
  /** Dock / Quick bar: the hub's adaptive accent, now and whenever it changes. Returns an unsubscribe function. */
  onAdaptiveAccent(callback: (colors: [string, string] | null) => void): () => void
  getTimer(): Promise<TimerState>
  timerControl(command: TimerCommand): void
  onTimer(callback: (state: TimerState) => void): () => void
  /** Steam hours played / last played, fresh (the game list itself stays cached). */
  gameStats(): Promise<GameStats>
  /** Wide art (hero + logo) for one library game, copied/downloaded on demand. */
  gameArt(key: string): Promise<{ hero?: string; logo?: string } | null>

  /** The main process changed the config itself (profile auto-switch, tray, dock). Returns an unsubscribe. */
  onConfigChanged(callback: (config: NovaConfig) => void): () => void
  /** Switch the active profile (main swaps the layouts and pushes onConfigChanged). */
  switchProfile(id: string): Promise<void>
  /** Launch groups: progress while a group opens its steps. */
  onGroupProgress(callback: (progress: GroupProgress) => void): () => void

  getActivity(): Promise<ActivitySummary>
  /** Fresh summary about once a minute while subscribed and visible. */
  onActivity(callback: (summary: ActivitySummary) => void): () => void
  clearActivity(): Promise<void>
  /** The newest game session from the last 3 days that wasn't dismissed (null if none / recap is off). */
  getRecap(): Promise<SessionRecap | null>
  /** 2.5: the tiles you usually open at this time of the week (shared/habits.ts). */
  getHabits(): Promise<{ slot: number; items: Record<string, { boost: number; label: string }> }>
  /** The recap cards for these sessions were dismissed. */
  markSessionsSeen(ids: string[]): void

  getCaptures(): Promise<CaptureItem[]>
  /** New screenshots/clips as they appear. Returns an unsubscribe. */
  onCaptures(callback: (items: CaptureItem[]) => void): () => void
  getCaptureSources(): Promise<CaptureSource[]>
  /** Asks for a folder to add as a capture source; returns its path (the caller saves it in settings). */
  pickCaptureFolder(): Promise<string | null>
  openCapture(id: string): void
  revealCapture(id: string): void
  copyCapture(id: string): Promise<boolean>
  /** 3.1: copies a screenshot in as a background picture; its file name, or null (a clip, too big, not a picture). */
  captureAsBackground(id: string): Promise<string | null>

  achievements(): Promise<Achievements>
  achievementDetail(key: string): Promise<AchievementDetail | null>
  /** The library changed (a fresh scan found games installed or removed). Returns an unsubscribe. */
  onGamesChanged(callback: (games: LibraryGame[]) => void): () => void
  /** Steam games with an update waiting / paused / downloading (live while a window is on screen). */
  onDownloads(callback: (downloads: GameDownloads) => void): () => void
  /** The game page: sessions, achievements (locked too), captures, size when the launcher records it. */
  gameDetail(key: string): Promise<GameDetail | null>
  /** A game's size on disk, measured if needed (can take a few seconds). */
  gameSize(key: string): Promise<number | null>
  /** Every installed game's size, biggest first (Settings → Storage). */
  gameSizes(): Promise<GameSize[]>
  /** Opens the game's install folder in Explorer. */
  openGameFolder(key: string): Promise<boolean>
  /** Opens Steam's own uninstall dialog, or Windows' Installed apps page for other launchers. Deletes nothing. */
  uninstallGame(key: string): Promise<boolean>

  /** Game notebooks and dailies (3.0). Main owns them; every window gets 'gamebook:changed' with the new entry. */
  getGamebook(): Promise<Gamebook>
  /** Saves a game's notebook text (≤ 20,000 characters). */
  setGameNotes(key: string, text: string): Promise<void>
  /** Replaces a game's dailies (rule + items); null removes them. Main cleans what it gets. */
  setDailies(key: string, dailies: Dailies | null): Promise<void>
  /** Ticks a daily on (done now) or off. */
  tickDaily(key: string, id: string, done: boolean): Promise<void>
  onGamebookChanged(callback: (key: string, entry: GamebookEntry | null) => void): () => void

  /** Habit tracker (3.0). Main owns checkins.json; every window gets 'checkins:changed' with all of it. */
  getCheckins(): Promise<Checkins>
  /** Replaces the habit list (add / edit / remove / reorder); main cleans it. */
  setHabits(habits: Habit[]): Promise<void>
  /** Done / not done on a local date (today or up to 60 days back). false = refused. */
  checkHabit(id: string, date: string, done: boolean): Promise<boolean>
  onCheckinsChanged(callback: (checkins: Checkins) => void): () => void
  /** A web panel's "Open in browser" (http(s) only; opens the way websites open). */
  openWebPanel(url: string): Promise<boolean>

  /** Something was added outside the Notes widget (smart search "todo …" / "note …"); the widget applies it. */
  onNotesChanged(callback: (change: NotesChange) => void): () => void
  addTodo(text: string): Promise<void>
  appendNote(text: string): Promise<void>

  /** Mini dock: show (true), hide (false), or toggle (undefined). */
  toggleDock(show?: boolean): void
  getDockOpen(): Promise<boolean>
  onDockOpen(callback: (open: boolean) => void): () => void
  /** Dock page only: its content width, so the window fits it. */
  dockFit(width: number): void
  /** The dock's right-click menu (native, since the dock window is too small for one), for a tile or the bar. */
  dockMenu(id?: string): void
  /** Dock page only: bring the main Nova window forward. */
  showMain(): void

  /** Quick bar page only: hide the bar (Esc, after opening something). */
  quickHide(): void
  /** Quick bar page only: its content height, so the window fits it. */
  quickFit(height: number): void
  /** Quick bar page only: the bar was just shown (start fresh, focus the box). Returns an unsubscribe. */
  onQuickShown(callback: () => void): () => void
  /** 3.0 in-game panel: open it, or put it away when it's open. */
  togglePanel(): void
  /** Panel page only: put the panel away (Esc, ✕). */
  panelHide(): void
  /** Panel page only: the game being played (null = none) for the panel's header. */
  getPanelState(): Promise<PanelState | null>
  /** Panel page only: the panel was just shown / what's being played changed. Returns an unsubscribe. */
  onPanelState(callback: (state: PanelState, shown: boolean) => void): () => void
  /** Where you left off, saved by main (the panel has no config of its own to save). */
  saveLeftOff(key: string, text: string | null): Promise<boolean>
  /** 3.0 side screen: the monitors it can go on (Settings). */
  sideDisplays(): Promise<SideDisplay[]>
  /** Settings a page that doesn't own the config may change (the side screen's focus timer): main saves them. */
  patchSettings(patch: Partial<Settings>): Promise<boolean>
  /** A game event saved from a page that doesn't own the config (the side screen): added, or replaced by id. */
  saveEventMain(event: GameEvent): Promise<boolean>
  /** Removes a game event by id (side screen). */
  removeEventMain(id: string): Promise<boolean>
  /** Ask the hub to do something (main shows the hub and passes it on). */
  hubCommand(command: HubCommand): void
  /** Hub page only: commands from the Quick bar or a jump list entry. Returns an unsubscribe. */
  onHubCommand(callback: (command: HubCommand) => void): () => void
  /** Adds a game event / reminder (main saves it and tells every window). */
  addEvent(event: Omit<GameEvent, 'id'>): Promise<boolean>
  /** Hub page only: a tile was opened somewhere else (dock, Quick bar, its shortcut), so its counts can go up. */
  onItemLaunched(callback: (launch: { id: string; newTarget?: string }) => void): () => void
  /** Achievements a running Steam game unlocked, pushed while Nova is on screen (2.5). */
  onUnlocked(callback: (notice: UnlockNotice) => void): () => void
  /** A finished week (back: 1 = last week) or a month / year of play; null when Nova has nothing for it (2.5). */
  weekRecap(back: number): Promise<PeriodRecap | null>
  periodRecap(
    period: { kind: 'month'; year: number; month: number } | { kind: 'year'; year: number }
  ): Promise<PeriodRecap | null>
  /** Saves part of the window (the Rewind summary card) as a PNG where the user picks. Returns the file name or null. */
  saveRewindImage(
    rect: { x: number; y: number; width: number; height: number },
    name: string
  ): Promise<string | null>
  /** Screenshots (2.5): star / unstar, albums by game, one album's items, the starred ones, copy the newest one. */
  favoriteCapture(id: string, on: boolean): Promise<boolean>
  captureAlbums(): Promise<CaptureAlbum[]>
  captureAlbum(id: string, n: number): Promise<{ items: CaptureItem[]; count: number }>
  favoriteCaptures(): Promise<CaptureItem[]>
  copyLastShot(): Promise<{ ok: boolean; game?: string }>
  /** Whether a shortcut could be used: 'ok', 'taken' (another app has it), or 'invalid'. Registers nothing. */
  testHotkey(accelerator: string): Promise<'ok' | 'taken' | 'invalid'>
  /** A folder tile's newest files and folders (null when the tile isn't a folder). */
  peekFolder(itemId: string): Promise<FileEntry[] | null>
  /** Files opened lately (Windows' Recent list), newest first. */
  recentFiles(): Promise<FileEntry[]>
  /** File search (3.0): up to 8 files whose names match, from Windows' search index. null = off or unavailable. */
  searchFiles(text: string): Promise<FileEntry[] | null>
  openFile(id: string): Promise<boolean>
  revealFile(id: string): void
  /** Start dragging the file out of Nova (into another app). Call from a dragstart handler. */
  dragFile(id: string): void
  /** Hub page only: the window's close button was pressed and Nova would stop reminders: ask once. */
  onCloseAsk(callback: () => void): () => void
  /** The answer: keep Nova in the tray, or quit (both are remembered). */
  closeChoice(choice: 'tray' | 'quit'): void
  /** Automatic backups, newest first. */
  listBackups(): Promise<BackupSnapshot[]>
  /** Read an automatic backup for restoring (then backupApplyRestore). */
  chooseSnapshot(file: string): Promise<BackupSummary | null>
  /** Pick the folder for the extra full backup copy. */
  pickBackupFolder(): Promise<string | null>
}

/** A monitor the side screen can use (3.0). */
export interface SideDisplay {
  id: string
  label: string
  width: number
  height: number
  primary: boolean
}
