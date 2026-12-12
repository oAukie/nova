import { app, BrowserWindow, nativeTheme } from 'electron'
import { join } from 'path'
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { getConfig, loadConfig, onConfigSaved } from './store'
import { SOLID_BG, withDefaults } from '@shared/settings'
import { lookOf, picturesInUse } from '@shared/theme'
import type { Settings } from '@shared/types'
import { handleIconProtocol, pruneBackgrounds, registerIconScheme } from './icons'
import { registerIpc } from './ipc'
import { scanStartApps } from './scanners/apps'
import { initStats } from './stats'
import { loadWindowState, trackWindowState } from './windowState'
import { applySettings, initBehavior, showWindow } from './behavior'
import { initUpdater } from './updater'
import { initMedia } from './media'
import { applyDockSettings, initDock } from './dock'
import { applyShotSettings, initCaptures, refreshCaptures } from './captures'
import { initActivity, refreshActivity } from './activity'
import { initHabits } from './habits'
import { initLibrary } from './library'
import { checkSchedule, initSchedule } from './schedule'
import { initEvents, planEvents } from './events'
import { novaWebPreferences, registerWindow } from './windows'
import { initTimer, refreshTimer } from './timer'
import { ALWAYS_VISIBLE, QUIET } from './dev'
import { log } from './log'
import { initHealth, setQuitReason } from './health'
import { applyQuickSettings, destroyQuick, initQuick } from './quick'
import { applyPanelSettings, destroyPanel, initPanel } from './panel'
import { applySideSettings, destroySide, initSide } from './side'
import { applyTileHotkeys, initHotkeys } from './hotkeys'
import { initFiles } from './files'
import { applyFileSearchSetting, initFileSearch } from './fileSearch'
import { initGamebook, refreshDailiesAlert } from './gamebook'
import { initCheckins } from './checkins'
import { initWebPanels } from './webpanels'
import { initNavigationGuard } from './guard'
import { backupSoon, initAutoBackup } from './backup'
import { handleArgs, refreshJumpList } from './jumplist'

/** Nova's own shortcuts (hub, dock, Quick bar, copy screenshot, in-game panel): a tile can't take one of these. */
const reservedHotkeys = (settings: Settings | undefined): string[] => {
  const s = withDefaults(settings ?? {})
  return [s.hotkey, s.dockHotkey, s.quickHotkey, s.shotHotkey, s.panelHotkey].filter(Boolean)
}

// Data folder: %APPDATA%\Nova for the installed app, %APPDATA%\Nova Dev when running from source.
// Keeping them apart lets `npm run dev` run next to the installed Nova (each gets its own one-instance
// lock) and keeps dev experiments out of the real layout.
// Note: when dev runs from inside a packaged Windows app (e.g. Claude's desktop app), Windows also
// redirects these AppData writes into that app's private LocalCache folder.
const appData = app.getPath('appData')
// Dev-only: NOVA_DATA_DIR points dev at a throwaway profile (first-run tests, demo screenshots).
const devDataDir = !app.isPackaged ? process.env['NOVA_DATA_DIR'] : undefined
const dataDir = devDataDir || join(appData, app.isPackaged ? 'Nova' : 'Nova Dev')
if (!devDataDir && !existsSync(join(dataDir, 'config.json'))) {
  // First run of this data folder: carry the layout over from the app's old name (Orbit) or, in dev,
  // from the main Nova folder. Only Nova's own files are copied; the source is left untouched.
  const sources = app.isPackaged
    ? [join(appData, 'Orbit')]
    : [join(appData, 'Nova'), join(appData, 'Orbit')]
  const source = sources.find((s) => existsSync(join(s, 'config.json')))
  if (source) {
    try {
      mkdirSync(dataDir, { recursive: true })
      for (const f of ['config.json', 'notes.json', 'window-state.json']) {
        if (existsSync(join(source, f))) copyFileSync(join(source, f), join(dataDir, f))
      }
      if (existsSync(join(source, 'icons')))
        cpSync(join(source, 'icons'), join(dataDir, 'icons'), { recursive: true })
    } catch (err) {
      console.error('Could not carry over data from', source, err)
    }
  }
}
app.setPath('userData', dataDir)
log(
  'start',
  { version: app.getVersion(), packaged: app.isPackaged, argv: process.argv, cwd: process.cwd() },
  { userData: app.getPath('userData'), appDataEnv: process.env['APPDATA'] }
)

// Only one Nova at a time: launching it again just brings the open window forward.
const isPrimary = app.requestSingleInstanceLock()
if (!isPrimary) {
  log('second launch: Nova is already open, showing it and exiting')
  app.quit()
} else {
  initHealth()
  // A jump list entry (--launch=<id>, --quick, --dock) does its thing; a plain second launch shows Nova.
  app.on('second-instance', (_e, argv) => {
    if (!handleArgs(argv)) showWindow()
  })
  registerIconScheme()
}

// Dev-only: lets scripts/cdp.mjs drive and inspect the UI over the DevTools protocol.
if (is.dev && process.env['NOVA_CDP_PORT']) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env['NOVA_CDP_PORT'])
}
// Dev-only (NOVA_VISIBLE=1): keep a covered window's page 'visible' so scripted tests don't stall.
if (ALWAYS_VISIBLE) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

// Height of the app's own title bar. Windows draws the real min/max/close
// buttons on top of it via titleBarOverlay (keeps Snap Layouts working).
const TITLE_BAR_HEIGHT = 44

function createWindow(): BrowserWindow {
  // Dark theme makes the acrylic material tint dark and the caption buttons light.
  nativeTheme.themeSource = 'dark'
  const state = loadWindowState()
  const glass = lookOf(getConfig()).surface === 'glass'

  const mainWindow = new BrowserWindow({
    title: 'Nova',
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 960,
    minHeight: 620,
    show: false,
    icon,
    autoHideMenuBar: true,
    // Settings → Background. Glass = Windows 11 acrylic behind a transparent page (Windows only draws it while
    // Nova is active); Solid = a plain dark window color that looks the same focused or not.
    backgroundMaterial: glass ? 'acrylic' : 'none',
    backgroundColor: glass ? '#00000000' : SOLID_BG,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#00000000',
      symbolColor: '#e8ebf5',
      height: TITLE_BAR_HEIGHT
    },
    // 3.0 web panels: <webview> in the hub only; main/webpanels.ts locks every one down.
    webPreferences: novaWebPreferences({ webviewTag: true })
  })

  mainWindow.on('ready-to-show', () => {
    if (QUIET) return mainWindow.showInactive() // dev: don't take focus from what the user is doing
    if (state.maximized) mainWindow.maximize()
    mainWindow.show()
  })

  // Nova's other windows (dock, Quick bar, panel) mustn't keep it running once the hub is really closed.
  mainWindow.on('closed', destroyQuick)
  mainWindow.on('closed', destroyPanel)
  mainWindow.on('closed', destroySide)
  trackWindowState(mainWindow)
  registerWindow('main', mainWindow)
  initStats()

  // 3.1: window.open and navigation for every Nova window are handled by guard.ts.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return mainWindow
}

if (isPrimary) {
  app.whenReady().then(async () => {
    electronApp.setAppUserModelId('com.nova.launcher')
    initNavigationGuard()

    // F12 toggles DevTools in dev; Ctrl+R reload is blocked in production.
    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    await loadConfig()
    handleIconProtocol()
    registerIpc()
    initMedia()
    initTimer()
    const win = createWindow()
    initBehavior(win, getConfig().settings)
    initUpdater(win)
    initActivity()
    initHabits()
    initLibrary()
    initDock(win)
    initCaptures()
    initSchedule()
    initEvents()
    initQuick()
    initPanel()
    initSide()
    initHotkeys()
    initFiles()
    initFileSearch()
    initGamebook()
    initCheckins()
    initWebPanels()
    initAutoBackup()
    applyShotSettings(withDefaults(getConfig().settings))
    applyTileHotkeys(reservedHotkeys(getConfig().settings))
    refreshJumpList()
    // Started from a jump list entry while Nova wasn't running: do that too.
    handleArgs(process.argv)

    // Every config change (the UI, a profile switch, a restore) re-applies what depends on it.
    let pruneTimer: ReturnType<typeof setTimeout> | undefined
    onConfigSaved((prev, next) => {
      const reserved = reservedHotkeys(next.settings)
      applyTileHotkeys(reserved) // first let go of a tile shortcut Nova itself now wants…
      applySettings(next.settings) // hotkeys / tray / start-at-login follow the settings
      applyDockSettings(withDefaults(next.settings)) // the dock's shortcut
      applyQuickSettings(withDefaults(next.settings)) // the Quick bar's shortcut
      applyPanelSettings(withDefaults(next.settings)) // the in-game panel's shortcut (3.0)
      applySideSettings(withDefaults(next.settings)) // the side screen on / off, its monitor (3.0)
      applyShotSettings(withDefaults(next.settings)) // copy the newest screenshot (2.5)
      applyTileHotkeys(reserved) // …then claim the ones Nova just let go of
      refreshJumpList() // most used tiles, names
      applyFileSearchSetting() // switched off: the helper stops at once
      refreshDailiesAlert() // the dailies reminder was switched on or off
      const backups = (c: typeof next | null): string =>
        JSON.stringify([c?.settings?.autoBackup, c?.settings?.backupFolder])
      if (prev && backups(prev) !== backups(next)) backupSoon() // switched on, or a new folder picked
      refreshActivity() // re-match tiles (a new one may already be running), tracking on/off
      refreshTimer() // an idle timer shows a new preset's length
      checkSchedule() // a schedule that was just set may already cover the current time
      planEvents() // an event was added, moved or removed
      const before = prev ? picturesInUse(prev.settings) : []
      const after = picturesInUse(next.settings)
      // Drop pictures no look uses, a minute later (3.1): Undo after "Use as background" can still go back.
      if (prev && after.join('|') !== before.join('|')) {
        clearTimeout(pruneTimer)
        pruneTimer = setTimeout(() => pruneBackgrounds(picturesInUse(getConfig().settings)), 60_000)
      }
      const sources = (c: typeof next | null): string =>
        JSON.stringify([c?.settings?.captureOff ?? [], c?.settings?.captureFolders ?? [], c?.settings?.showCaptures])
      if (prev && sources(prev) !== sources(next)) refreshCaptures() // capture folders switched on/off or added
    })

    // Warm the Start menu scan so the "Add apps" picker opens instantly.
    scanStartApps().catch((err) => console.error('App scan failed:', err))
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      setQuitReason('the window was closed')
      app.quit()
    }
  })
}
