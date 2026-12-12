// Nova's own windows only ever show Nova's page (3.1). Navigating or redirecting anywhere else is refused, and
// window.open never makes a window: an http(s) address opens the way websites open (Settings → Behavior's browser),
// anything else is refused. Each refusal is logged (host or scheme only). Web panels (<webview> guests) have their own
// rules in webpanels.ts.
import { app } from 'electron'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { is } from '@electron-toolkit/utils'
import { addressForLog, isOwnPage, isWebAddress, type OwnPage } from '@shared/navigation'
import { openWebAddress } from './launcher'
import { log } from './log'

export function initNavigationGuard(): void {
  const dev = is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined
  let devOrigin: string | undefined
  try {
    devOrigin = dev ? new URL(dev).origin : undefined
  } catch {
    devOrigin = undefined
  }
  const own: OwnPage = {
    file: pathToFileURL(join(__dirname, '../renderer/index.html')).href,
    ...(devOrigin ? { devOrigin } : {})
  }
  app.on('web-contents-created', (_e, contents) => {
    // Nova's windows only: web panel guests (type 'webview') and DevTools have their own rules.
    if (contents.getType() !== 'window') return
    const refuse = (e: Electron.Event, url: string): void => {
      if (isOwnPage(url, own)) return
      e.preventDefault()
      log('guard: refused navigation to', addressForLog(url))
    }
    contents.on('will-navigate', refuse)
    contents.on('will-redirect', refuse)
    contents.setWindowOpenHandler(({ url }) => {
      if (isWebAddress(url)) {
        log('guard: new window → browser', addressForLog(url))
        void openWebAddress(url, addressForLog(url))
      } else log('guard: refused a new window', addressForLog(url))
      return { action: 'deny' }
    })
  })
}
