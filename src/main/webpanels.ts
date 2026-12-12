// Web panels (3.0): websites live inside the hub as <webview> elements. Main sets every rule here, whatever the
// page asks for:
// - only the hub window may attach webviews, at most WEB_PANELS_MAX at a time, http(s) addresses only;
// - each runs in the 'persist:nova-web' session (its own cookies and storage, nothing shared with Nova), sandboxed,
//   with no preload and no Node;
// - nothing opens a window: links that open a new window go to the browser (the way websites open: Settings →
//   Behavior's browser);
// - navigation stays on http(s); camera, microphone, notifications, location and every other permission are
//   denied; downloads are cancelled. Each refusal is logged (host only).
import { app, ipcMain, session, webContents, type WebContents } from 'electron'
import { cleanWebUrl, WEB_PANELS_MAX } from '@shared/layout'
import { getWindow, isNovaSender } from './windows'
import { openWebAddress } from './launcher'
import { log } from './log'

export const WEB_PARTITION = 'persist:nova-web'

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname
  } catch {
    return '(no host)'
  }
}
const isWeb = (url: string): boolean => /^https?:\/\//i.test(url)

/** Guest pages attached right now (webContents ids). */
const guests = new Set<number>()

function lockGuest(guest: WebContents): void {
  guests.add(guest.id)
  guest.once('destroyed', () => guests.delete(guest.id))
  guest.on('select-bluetooth-device', (e, _devices, callback) => {
    e.preventDefault()
    log('web panel: refused a Bluetooth device request from', hostOf(guest.getURL()))
    callback('')
  })
  guest.setWindowOpenHandler(({ url }) => {
    if (isWeb(url)) {
      log('web panel: new window → browser', hostOf(url))
      void openWebAddress(url, hostOf(url))
    } else log('web panel: blocked a new window', url.slice(0, 12))
    return { action: 'deny' }
  })
  const keepWeb = (e: Electron.Event, url: string): void => {
    if (isWeb(url)) return
    e.preventDefault()
    log('web panel: blocked navigation to', url.slice(0, 12))
  }
  guest.on('will-navigate', keepWeb)
  guest.on('will-redirect', keepWeb)
  guest.on('will-frame-navigate', (e) => {
    if (!isWeb(e.url) && e.url !== 'about:blank' && !e.url.startsWith('about:srcdoc')) {
      e.preventDefault()
      log('web panel: blocked a frame navigation to', e.url.slice(0, 12))
    }
  })
}

function lockSession(): void {
  const s = session.fromPartition(WEB_PARTITION)
  s.setPermissionRequestHandler((wc, permission, callback, details) => {
    log('web panel: denied', permission, 'for', hostOf(details.requestingUrl || wc.getURL()))
    callback(false)
  })
  s.setPermissionCheckHandler(() => false)
  s.setDevicePermissionHandler(() => false)
  // 3.1: Electron's device pickers would otherwise pick a device on their own; screen capture is never offered.
  s.on('select-hid-device', (e, _details, callback) => {
    e.preventDefault()
    log('web panel: refused a HID device request')
    callback(null)
  })
  s.on('select-serial-port', (e, _ports, wc, callback) => {
    e.preventDefault()
    log('web panel: refused a serial port request from', hostOf(wc?.getURL() ?? ''))
    callback('')
  })
  s.on('select-usb-device', (e, _details, callback) => {
    e.preventDefault()
    log('web panel: refused a USB device request')
    callback()
  })
  s.setDisplayMediaRequestHandler((request, callback) => {
    log('web panel: refused screen capture for', hostOf(request.securityOrigin || request.frame?.url || ''))
    callback({})
  })
  s.on('will-download', (e, item, wc) => {
    e.preventDefault()
    item.cancel()
    log('web panel: download cancelled from', hostOf(wc?.getURL() ?? ''))
  })
}

export function initWebPanels(): void {
  lockSession()
  // The hub exists already when this runs: watch it and every window made later.
  const watched = new WeakSet<WebContents>()
  const watch = (contents: WebContents): void => {
    if (watched.has(contents)) return
    watched.add(contents)
    contents.on('will-attach-webview', (e, prefs, params) => {
      const hub = getWindow('main')
      const src = cleanWebUrl(params.src)
      if (!hub || hub.webContents.id !== contents.id || !src || guests.size >= WEB_PANELS_MAX) {
        e.preventDefault()
        log('web panel: refused a webview', !src ? '(not a web address)' : guests.size >= WEB_PANELS_MAX ? '(too many)' : '(not the hub)')
        return
      }
      delete prefs.preload
      prefs.nodeIntegration = false
      prefs.nodeIntegrationInSubFrames = false
      prefs.nodeIntegrationInWorker = false
      prefs.contextIsolation = true
      prefs.sandbox = true
      prefs.webSecurity = true
      prefs.allowRunningInsecureContent = false
      prefs.experimentalFeatures = false
      prefs.webviewTag = false
      prefs.navigateOnDragDrop = false
      prefs.partition = WEB_PARTITION
      // Popups reach the window-open handler (which always says no and sends http(s) links to the browser);
      // without this a webview drops them silently and links that open a new tab would do nothing.
      ;(prefs as Record<string, unknown>).disablePopups = false
      params.partition = WEB_PARTITION
      params.src = src
      delete (params as Record<string, unknown>).preload
    })
    contents.on('did-attach-webview', (_e2, guest) => {
      lockGuest(guest)
      guest.once('did-finish-load', () => log('web panel: loaded', hostOf(guest.getURL()), `(${guests.size} open)`))
    })
  }
  for (const wc of webContents.getAllWebContents()) watch(wc)
  app.on('web-contents-created', (_e, contents) => watch(contents))
  // The panel header's "Open in browser": http(s) only, the way websites open.
  ipcMain.handle('webpanel:open', async (e, url: unknown) => {
    if (!isNovaSender(e.sender) || typeof url !== 'string' || url.length > 4096 || !isWeb(url)) return false
    return (await openWebAddress(url, hostOf(url))).ok
  })
}

/** How many web panels are loaded right now (the health check). */
export const openWebPanels = (): number => guests.size
