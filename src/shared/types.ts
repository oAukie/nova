// Types shared by the main process, preload, and renderer.

/** What a tile opens. */
export type ItemKind = 'app' | 'game' | 'web' | 'path'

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
  source?: 'steam' | 'epic' | 'manual'
  /** Original Start menu name, used to re-find the app if its path changes after an update. */
  startMenuName?: string
  launchCount?: number
  lastLaunchedAt?: number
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
}

export interface NovaConfig {
  version: 1
  sections: Section[]
  settings: Settings
}

/** A Start menu entry found by the scanner. */
export interface StartApp {
  name: string
  appId: string
  icon?: string
  isGame: boolean
  source?: 'steam' | 'epic'
  /** The program it starts, when Windows knows it (used to tell whether it's running). */
  exe?: string
}

/** An installed game found in a launcher's library (Steam, Epic). */
export interface LibraryGame {
  /** 'steam:<appid>' or 'epic:<AppName>' — see gameKey() in shared/games.ts. */
  key: string
  name: string
  source: 'steam' | 'epic'
  /** Launch URI. */
  target: string
  cover?: string
  hero?: string
  logo?: string
  icon?: string
  /** Where the game is installed (a process inside it means the game is running). */
  installDir?: string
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
  | { ok: true; /** Set when the app moved and Nova re-found it in the Start menu. */ newTarget?: string }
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
  reveal(itemId: string): Promise<void>
  scanApps(force?: boolean): Promise<StartApp[]>
  /** Installed Steam + Epic games with cover art copied into the icons folder. */
  scanGames(force?: boolean): Promise<LibraryGame[]>
  pickPaths(kind: 'folder' | 'file' | 'program'): Promise<PickedPath[]>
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
  getTimer(): Promise<TimerState>
  timerControl(command: TimerCommand): void
  onTimer(callback: (state: TimerState) => void): () => void
  /** Steam hours played / last played, fresh (the game list itself stays cached). */
  gameStats(): Promise<GameStats>
  /** Wide art (hero + logo) for one library game, copied/downloaded on demand. */
  gameArt(key: string): Promise<{ hero?: string; logo?: string } | null>
}
