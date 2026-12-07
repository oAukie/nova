// Serves cached icons to the renderer and fetches website / custom icons into the icons folder.
import { net, protocol } from 'electron'
import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { basename, extname, join } from 'path'
import { pathToFileURL } from 'url'
import { paths } from './store'

export const ICON_SCHEME = 'nova-icon'

/** Must run before app 'ready'. */
export function registerIconScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ICON_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
  ])
}

/** nova-icon://i/<file> -> <userData>/icons/<file>. Only plain file names inside the icons folder. */
export function handleIconProtocol(): void {
  protocol.handle(ICON_SCHEME, (req) => {
    const name = basename(decodeURIComponent(new URL(req.url).pathname))
    if (!/^[\w.-]+$/.test(name)) return new Response('Bad icon name', { status: 400 })
    return net.fetch(pathToFileURL(join(paths.icons, name)).toString())
  })
}

const hash = (s: string | Buffer): string => createHash('sha1').update(s).digest('hex').slice(0, 20)

const IMAGE_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'image/svg+xml': '.svg',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif'
}

/** Copies a user-chosen image into the icons folder. Returns the new file name. */
export async function importImage(src: string): Promise<string> {
  const data = await fs.readFile(src)
  const ext = extname(src).toLowerCase() || '.png'
  const name = `custom-${hash(data)}${ext}`
  await fs.writeFile(join(paths.icons, name), data)
  return name
}

/** Picture type from its first bytes (Windows' own wallpaper copy has no file extension). */
function pictureExt(data: Buffer): string | null {
  if (data[0] === 0xff && data[1] === 0xd8) return '.jpg'
  if (data.subarray(0, 4).toString('hex') === '89504e47') return '.png'
  if (data.subarray(0, 2).toString('latin1') === 'BM') return '.bmp'
  if (data.subarray(0, 3).toString('latin1') === 'GIF') return '.gif'
  if (
    data.subarray(0, 4).toString('latin1') === 'RIFF' &&
    data.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return '.webp'
  return null
}

export const MAX_BACKGROUND = 40 * 1024 * 1024

/** Copies a picture into the icons folder as the window background ('bg-<hash>.<ext>'). Null if it isn't one. */
export async function importBackground(src: string): Promise<string | null> {
  const stat = await fs.stat(src)
  if (!stat.isFile() || stat.size > MAX_BACKGROUND) return null
  return importBackgroundData(await fs.readFile(src))
}

/** The same for picture bytes (a picture inside an imported .novatheme, 2.6): ≤ 40 MB and a real picture format. */
export async function importBackgroundData(data: Buffer): Promise<string | null> {
  if (data.length > MAX_BACKGROUND) return null
  const ext = pictureExt(data)
  if (!ext) return null
  const name = `bg-${hash(data)}${ext}`
  await fs.writeFile(join(paths.icons, name), data)
  return name
}

/**
 * Called when the pictures in use changed (Settings → Look and saved themes, 2.6): deletes the other bg-* copies
 * so swapping pictures doesn't pile up big files. Only touches bg-* files in Nova's own icons folder.
 */
export function pruneBackgrounds(keep: string[]): void {
  fs.readdir(paths.icons)
    .then((files) =>
      Promise.all(
        files
          .filter((f) => /^bg-[a-f0-9]+\.\w+$/i.test(f) && !keep.includes(f))
          .map((f) => fs.unlink(join(paths.icons, f)).catch(() => {}))
      )
    )
    .catch(() => {})
}

async function fetchWithTimeout(url: string, ms = 7000): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    return await net.fetch(url, { signal: ctrl.signal, redirect: 'follow' })
  } finally {
    clearTimeout(timer)
  }
}

/** Icon candidates from the page's <link> tags, best first, then /favicon.ico. */
function iconCandidates(html: string, base: string): string[] {
  const found: { href: string; score: number }[] = []
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() ?? ''
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
    if (!href || !/icon/.test(rel)) continue
    const size = Number(/\bsizes\s*=\s*["']?(\d+)/i.exec(tag)?.[1] ?? 0)
    let score = size || 32
    if (rel.includes('apple-touch-icon')) score = Math.max(score, 180)
    if (/\.svg(\?|$)/i.test(href)) score = 150 // scalable; good but apple-touch icons look nicer on tiles
    if (rel.includes('mask-icon')) score = 1 // single-color silhouettes
    try {
      found.push({ href: new URL(href, base).toString(), score })
    } catch {
      /* ignore bad hrefs */
    }
  }
  found.sort((a, b) => b.score - a.score)
  return [...found.map((f) => f.href), new URL('/favicon.ico', base).toString()]
}

/** Downloads the site's best icon (contacting only that site). Returns the icon file name or null. */
export async function fetchFavicon(pageUrl: string): Promise<string | null> {
  let base: string
  try {
    const u = new URL(pageUrl)
    if (!/^https?:$/.test(u.protocol)) return null
    base = u.origin + '/'
  } catch {
    return null
  }

  let html = ''
  try {
    const res = await fetchWithTimeout(base)
    if (res.ok) html = (await res.text()).slice(0, 300_000)
    base = res.url || base // follow redirects (e.g. to www.)
  } catch {
    /* fall through to /favicon.ico */
  }

  for (const candidate of iconCandidates(html, base).slice(0, 6)) {
    try {
      const res = await fetchWithTimeout(candidate)
      if (!res.ok) continue
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      const ext = IMAGE_EXT[type] ?? (type.startsWith('image/') ? '.png' : null)
      if (!ext) continue
      const data = Buffer.from(await res.arrayBuffer())
      if (data.length < 64 || data.length > 2_000_000) continue
      const name = `web-${hash(data)}${ext}`
      await fs.writeFile(join(paths.icons, name), data)
      return name
    } catch {
      /* try the next candidate */
    }
  }
  return null
}
