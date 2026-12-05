import { app, shell, BrowserWindow, nativeTheme } from 'electron'
import { join } from 'path'
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { getConfig, loadConfig, onConfigSaved } from './store'
import { SOLID_BG, withDefaults } from '@shared/settings'
import { handleIconProtocol, pruneBackgrounds, registerIconScheme } from './icons'
import { registerIpc } from './ipc'
import { scanStartApps } from './scanners/apps'
import { setupStats } from './stats'
import { loadWindowState, trackWindowState } from './windowState'
import { applySettings, initBehavior, showWindow } from './behavior'
import { initUpdater } from './updater'
import { initMedia } from './media'
import { applyDockSettings, initDock } from './dock'
import { initCaptures, refreshCaptures } from './captures'
import { initActivity, refreshActivity } from './activity'
import { checkSchedule, initSchedule } from './schedule'
import { initEvents, planEvents } from './events'
import { registerWindow } from './windows'
import { initTimer, refreshTimer } from './timer'
import { QUIET } from './dev'
import { log } from './log'
import { initHealth, setQuitReason } from './health'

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
  app.on('second-instance', () => showWindow())
  registerIconScheme()
}

// Dev-only: lets scripts/cdp.mjs drive and inspect the UI over the DevTools protocol.
if (is.dev && process.env['NOVA_CDP_PORT']) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env['NOVA_CDP_PORT'])
}

// Height of the app's own title bar. Windows draws the real min/max/close
// buttons on top of it via titleBarOverlay (keeps Snap Layouts working).
const TITLE_BAR_HEIGHT = 44

function createWindow(): BrowserWindow {
  // Dark theme makes the acrylic material tint dark and the caption buttons light.
  nativeTheme.themeSource = 'dark'
  const state = loadWindowState()
  const glass = withDefaults(getConfig().settings).surface === 'glass'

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
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    if (QUIET) return mainWindow.showInactive() // dev: don't take focus from what the user is doing
    if (state.maximized) mainWindow.maximize()
    mainWindow.show()
  })

  trackWindowState(mainWindow)
  registerWindow('main', mainWindow)
  setupStats(mainWindow)

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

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
    initDock(win)
    initCaptures()
    initSchedule()
    initEvents()

    // Every config change (the UI, a profile switch, a restore) re-applies what depends on it.
    onConfigSaved((prev, next) => {
      applySettings(next.settings) // hotkeys / tray / start-at-login follow the settings
      applyDockSettings(withDefaults(next.settings)) // the dock's shortcut
      refreshActivity() // re-match tiles (a new one may already be running), tracking on/off
      refreshTimer() // an idle timer shows a new preset's length
      checkSchedule() // a schedule that was just set may already cover the current time
      planEvents() // an event was added, moved or removed
      const before = prev?.settings?.backgroundImage ?? ''
      const after = next.settings?.backgroundImage ?? ''
      if (prev && after !== before) pruneBackgrounds(after) // drop the picture that was replaced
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
