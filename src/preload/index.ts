import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  Checkins,
  GamebookEntry,
  MediaState,
  NovaApi,
  PanelState,
  SystemStats,
  TimerState,
  UpdateStatus
} from '@shared/types'

// The only bridge between the UI and the system. Every call is a narrow, typed IPC request.
const api: NovaApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  launch: (itemId) => ipcRenderer.invoke('item:launch', itemId),
  launchFound: (kind, key) => ipcRenderer.invoke('found:launch', kind, key),
  webSearch: (query) => ipcRenderer.invoke('web:search', query),
  searchShortcut: (query) => ipcRenderer.invoke('web:shortcut', query),
  reveal: (itemId) => ipcRenderer.invoke('item:reveal', itemId),
  scanApps: (force) => ipcRenderer.invoke('apps:scan', force),
  scanGames: (force) => ipcRenderer.invoke('games:scan', force),
  pickPaths: (kind) => ipcRenderer.invoke('paths:pick', kind),
  listBrowsers: () => ipcRenderer.invoke('browsers:list'),
  pickImage: () => ipcRenderer.invoke('image:pick'),
  fetchFavicon: (url) => ipcRenderer.invoke('favicon:fetch', url),
  onStats: (callback) => {
    const listener = (_e: IpcRendererEvent, stats: SystemStats): void => callback(stats)
    ipcRenderer.on('stats:update', listener)
    ipcRenderer.send('stats:subscribe', true)
    return () => {
      ipcRenderer.removeListener('stats:update', listener)
      ipcRenderer.send('stats:subscribe', false)
    }
  },
  setStatsActive: (active) => ipcRenderer.send('stats:active', active),
  getNotes: () => ipcRenderer.invoke('notes:get'),
  saveNotes: (data) => ipcRenderer.invoke('notes:save', data),
  saveNotesSync: (data) => {
    ipcRenderer.sendSync('notes:save-sync', data)
  },
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  backupExport: () => ipcRenderer.invoke('backup:export'),
  backupChooseRestore: () => ipcRenderer.invoke('backup:choose-restore'),
  backupApplyRestore: () => ipcRenderer.invoke('backup:apply-restore'),
  getUpdateStatus: () => ipcRenderer.invoke('update:get'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.send('update:install'),
  onUpdateStatus: (callback) => {
    const listener = (_e: IpcRendererEvent, status: UpdateStatus): void => callback(status)
    ipcRenderer.on('update:status', listener)
    return () => {
      ipcRenderer.removeListener('update:status', listener)
    }
  },
  onMedia: (callback) => {
    const listener = (_e: IpcRendererEvent, media: MediaState | null): void => callback(media)
    ipcRenderer.on('media:update', listener)
    ipcRenderer.send('media:subscribe', true)
    return () => {
      ipcRenderer.removeListener('media:update', listener)
      ipcRenderer.send('media:subscribe', false)
    }
  },
  setMediaActive: (active) => ipcRenderer.send('media:active', active),
  mediaControl: (command, value) => ipcRenderer.send('media:control', command, value),
  onRunning: (callback) => {
    const listener = (_e: IpcRendererEvent, ids: string[]): void => callback(ids)
    ipcRenderer.on('running:update', listener)
    ipcRenderer.send('running:subscribe', true)
    return () => {
      ipcRenderer.removeListener('running:update', listener)
      ipcRenderer.send('running:subscribe', false)
    }
  },
  setRunningActive: (active) => ipcRenderer.send('running:active', active),
  pickBackground: () => ipcRenderer.invoke('background:pick'),
  wallpaperBackground: () => ipcRenderer.invoke('background:wallpaper'),
  exportTheme: (theme, withPicture) => ipcRenderer.invoke('theme:export', theme, withPicture),
  importTheme: () => ipcRenderer.invoke('theme:import'),
  artPalette: (file) => ipcRenderer.invoke('art:palette', file),
  setAdaptiveAccent: (colors) => ipcRenderer.send('look:accent', colors),
  onAdaptiveAccent: (callback) => {
    const listener = (_e: IpcRendererEvent, colors: [string, string] | null): void => callback(colors)
    ipcRenderer.on('look:accent', listener)
    ipcRenderer
      .invoke('look:get-accent')
      .then(callback)
      .catch(() => {})
    return () => {
      ipcRenderer.removeListener('look:accent', listener)
    }
  },
  getTimer: () => ipcRenderer.invoke('timer:get'),
  timerControl: (command) => ipcRenderer.send('timer:control', command),
  onTimer: (callback) => {
    const listener = (_e: IpcRendererEvent, state: TimerState): void => callback(state)
    ipcRenderer.on('timer:update', listener)
    return () => {
      ipcRenderer.removeListener('timer:update', listener)
    }
  },
  gameStats: () => ipcRenderer.invoke('games:stats'),
  gameArt: (key) => ipcRenderer.invoke('games:art', key),

  onConfigChanged: (callback) => listen('config:changed', callback),
  switchProfile: (id) => ipcRenderer.invoke('profile:switch', id),
  onGroupProgress: (callback) => listen('group:progress', callback),

  getActivity: () => ipcRenderer.invoke('activity:get'),
  onActivity: (callback) => feed('activity', callback),
  clearActivity: () => ipcRenderer.invoke('activity:clear'),
  markSessionsSeen: (ids) => ipcRenderer.send('activity:seen', ids),
  getRecap: () => ipcRenderer.invoke('activity:recap'),
  getHabits: () => ipcRenderer.invoke('activity:habits'),

  getCaptures: () => ipcRenderer.invoke('captures:get'),
  onCaptures: (callback) => feed('captures', callback),
  getCaptureSources: () => ipcRenderer.invoke('captures:sources'),
  pickCaptureFolder: () => ipcRenderer.invoke('captures:pick-folder'),
  openCapture: (id) => ipcRenderer.send('captures:open', id),
  revealCapture: (id) => ipcRenderer.send('captures:reveal', id),
  copyCapture: (id) => ipcRenderer.invoke('captures:copy', id),
  captureAsBackground: (id) => ipcRenderer.invoke('captures:as-background', id),

  achievements: () => ipcRenderer.invoke('games:achievements'),
  achievementDetail: (key) => ipcRenderer.invoke('games:achievement-detail', key),
  onGamesChanged: (callback) => listen('games:changed', callback),
  onDownloads: (callback) => feed('downloads', callback),
  gameDetail: (key) => ipcRenderer.invoke('games:detail', key),
  gameSize: (key) => ipcRenderer.invoke('games:size', key),
  gameSizes: () => ipcRenderer.invoke('games:sizes'),
  openGameFolder: (key) => ipcRenderer.invoke('games:open-folder', key),
  uninstallGame: (key) => ipcRenderer.invoke('games:uninstall', key),

  getGamebook: () => ipcRenderer.invoke('gamebook:get'),
  setGameNotes: (key, text) => ipcRenderer.invoke('gamebook:notes', key, text),
  setDailies: (key, dailies) => ipcRenderer.invoke('gamebook:dailies', key, dailies),
  tickDaily: (key, id, done) => ipcRenderer.invoke('gamebook:tick', key, id, done),
  openWebPanel: (url) => ipcRenderer.invoke('webpanel:open', url),
  getCheckins: () => ipcRenderer.invoke('checkins:get'),
  setHabits: (habits) => ipcRenderer.invoke('checkins:habits', habits),
  checkHabit: (id, date, done) => ipcRenderer.invoke('checkins:check', id, date, done),
  onCheckinsChanged: (callback) => {
    const listener = (_e: IpcRendererEvent, c: Checkins): void => callback(c)
    ipcRenderer.on('checkins:changed', listener)
    return () => ipcRenderer.removeListener('checkins:changed', listener)
  },
  onGamebookChanged: (callback) => {
    const listener = (_e: IpcRendererEvent, key: string, entry: GamebookEntry | null): void => callback(key, entry)
    ipcRenderer.on('gamebook:changed', listener)
    return () => ipcRenderer.removeListener('gamebook:changed', listener)
  },
  onNotesChanged: (callback) => listen('notes:changed', callback),
  addTodo: (text) => ipcRenderer.invoke('notes:add-todo', text),
  appendNote: (text) => ipcRenderer.invoke('notes:append', text),

  toggleDock: (show) => ipcRenderer.send('dock:toggle', show),
  getDockOpen: () => ipcRenderer.invoke('dock:get'),
  onDockOpen: (callback) => listen('dock:open', callback),
  dockFit: (width) => ipcRenderer.send('dock:fit', width),
  dockMenu: (id) => ipcRenderer.send('dock:menu', id),
  showMain: () => ipcRenderer.send('main:show'),

  quickHide: () => ipcRenderer.send('quick:hide'),
  quickFit: (height) => ipcRenderer.send('quick:fit', height),
  onQuickShown: (callback) => listen('quick:shown', () => callback()),
  togglePanel: () => ipcRenderer.send('panel:toggle'),
  panelHide: () => ipcRenderer.send('panel:hide'),
  getPanelState: () => ipcRenderer.invoke('panel:state'),
  onPanelState: (callback) => {
    const listener = (_e: IpcRendererEvent, state: PanelState, shown: boolean): void => callback(state, !!shown)
    ipcRenderer.on('panel:state', listener)
    return () => {
      ipcRenderer.removeListener('panel:state', listener)
    }
  },
  saveLeftOff: (key, text) => ipcRenderer.invoke('games:left-off', key, text),
  hubCommand: (command) => ipcRenderer.send('hub:command', command),
  onHubCommand: (callback) => listen('hub:command', callback),
  addEvent: (event) => ipcRenderer.invoke('events:add', event),
  saveEventMain: (event) => ipcRenderer.invoke('events:save', event),
  removeEventMain: (id) => ipcRenderer.invoke('events:remove', id),
  sideDisplays: () => ipcRenderer.invoke('side:displays'),
  patchSettings: (patch) => ipcRenderer.invoke('settings:patch', patch),
  onItemLaunched: (callback) => listen('item:launched', callback),
  onUnlocked: (callback) => listen('achievements:unlocked', callback),
  weekRecap: (back) => ipcRenderer.invoke('history:week', back),
  periodRecap: (period) => ipcRenderer.invoke('history:period', period),
  saveRewindImage: (rect, name) => ipcRenderer.invoke('history:save-image', rect, name),
  favoriteCapture: (id, on) => ipcRenderer.invoke('captures:favorite', id, on),
  captureAlbums: () => ipcRenderer.invoke('captures:albums'),
  captureAlbum: (id, n) => ipcRenderer.invoke('captures:album', id, n),
  favoriteCaptures: () => ipcRenderer.invoke('captures:favorites'),
  copyLastShot: () => ipcRenderer.invoke('captures:copy-last'),
  testHotkey: (accelerator) => ipcRenderer.invoke('hotkey:test', accelerator),

  peekFolder: (itemId) => ipcRenderer.invoke('files:peek', itemId),
  recentFiles: () => ipcRenderer.invoke('files:recent'),
  searchFiles: (text) => ipcRenderer.invoke('files:search', text),
  openFile: (id) => ipcRenderer.invoke('files:open', id),
  revealFile: (id) => ipcRenderer.send('files:reveal', id),
  dragFile: (id) => ipcRenderer.send('files:drag', id),

  // Answering 'close:ask' right away tells main the page is alive (else it closes after 1.5 s).
  onCloseAsk: (callback) =>
    listen('close:ask', () => {
      ipcRenderer.send('close:ack')
      callback()
    }),
  closeChoice: (choice) => ipcRenderer.send('close:choice', choice),

  listBackups: () => ipcRenderer.invoke('backup:list'),
  chooseSnapshot: (file) => ipcRenderer.invoke('backup:choose-snapshot', file),
  pickBackupFolder: () => ipcRenderer.invoke('backup:pick-folder')
}

/** Listen to a push from main. Returns an unsubscribe function. */
function listen<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, value: T): void => callback(value)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

/** A live feed main only runs while some page subscribes (see liveFeed in src/main/windows.ts). */
function feed<T>(channel: string, callback: (value: T) => void): () => void {
  const off = listen(`${channel}:update`, callback)
  ipcRenderer.send(`${channel}:subscribe`, true)
  return () => {
    off()
    ipcRenderer.send(`${channel}:subscribe`, false)
  }
}

contextBridge.exposeInMainWorld('api', api)
