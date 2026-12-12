// Which addresses a Nova window may show (3.1). Pure, so it has unit checks; main/guard.ts applies it.

/** The page Nova loads: the built renderer file (with any ?view= or #) or, running from source, the dev server. */
export interface OwnPage {
  /** file:///C:/…/out/renderer/index.html */
  file?: string
  /** http://localhost:5173 (dev only) */
  devOrigin?: string
}

const pathOf = (u: URL): string => {
  try {
    return decodeURIComponent(u.pathname).toLowerCase()
  } catch {
    return u.pathname.toLowerCase()
  }
}

/** True for Nova's own page only: the same file (any query or hash), or the dev server's origin. */
export function isOwnPage(url: string, own: OwnPage): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (own.devOrigin && /^https?:$/.test(u.protocol) && u.origin === own.devOrigin) return true
  if (!own.file || u.protocol !== 'file:') return false
  let base: URL
  try {
    base = new URL(own.file)
  } catch {
    return false
  }
  // Windows paths aren't case-sensitive; a file:// URL with a host (\\server\share) is never Nova's page.
  return u.host === base.host && pathOf(u) === pathOf(base)
}

/** What a window.open may hand to the browser: a plain http(s) address. */
export const isWebAddress = (url: string): boolean => /^https?:\/\/[^\s]+$/i.test(url)

/** The part of an address that's safe to log: the host of a web address, else only its scheme. */
export function addressForLog(url: string): string {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? u.host : u.protocol
  } catch {
    return '(not an address)'
  }
}
