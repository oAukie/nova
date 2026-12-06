// Installed Xbox app / PC Game Pass games (read-only, no network).
//
// The Xbox app installs PC games into an "XboxGames" folder on any drive; each drive that has one carries a small
// <drive>:\.GamingRoot file naming it ("RGBX", a count, then UTF-16 folder names relative to the drive root).
// Each game lives in <root>\<Game>\Content with:
//   appxmanifest.xml       Identity Name + Publisher (→ the package family name) and the Application Id
//   MicrosoftGame.config   ShellVisuals: display name, Square480x480Logo (icon). Its SplashScreenImage is only a logo
//                          on a plain color, so it isn't used as wide art (covers fall back to the blurred icon).
// Games launch through the shell's Apps folder (shell:AppsFolder\<PFN>!<AppId>), like Start menu Store apps.
import { createHash } from 'crypto'
import { existsSync, promises as fs } from 'fs'
import { basename, dirname, extname, join } from 'path'
import type { LibraryGame } from '@shared/types'
import { novaGameTarget } from '@shared/games'
import { paths } from '../store'

/** Not games: the Xbox app's own save-game folder. */
const SKIP_FOLDERS = new Set(['gamesave'])

/**
 * Windows' publisher id: Crockford-style base32 of the first 8 bytes of SHA-256(publisher as UTF-16LE), 13 chars.
 * 'CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US' → '8wekyb3d8bbwe'.
 */
export function publisherId(publisher: string): string {
  const hash = createHash('sha256').update(Buffer.from(publisher, 'utf16le')).digest()
  const alphabet = '0123456789abcdefghjkmnpqrstvwxyz'
  let bits = ''
  for (let i = 0; i < 8; i++) bits += hash[i].toString(2).padStart(8, '0')
  bits += '0' // 64 bits + 1 = 13 groups of 5
  let out = ''
  for (let i = 0; i < 65; i += 5) out += alphabet[parseInt(bits.slice(i, i + 5), 2)]
  return out
}

/** Folder names listed in a .GamingRoot file (relative to its drive), e.g. ['XboxGames']. */
export function parseGamingRoot(buf: Buffer): string[] {
  if (buf.length < 10 || buf.toString('latin1', 0, 4) !== 'RGBX') return []
  return buf
    .subarray(8)
    .toString('utf16le')
    .split('\0')
    .map((s) => s.trim().replace(/^\\+/, ''))
    .filter((s) => s && !s.includes('..') && /^[^<>:"|?*]+$/.test(s))
}

const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))])

/** Every XboxGames folder: from each drive's .GamingRoot, else the default <drive>:\XboxGames. */
async function gameRoots(): Promise<string[]> {
  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
  const found = await Promise.all(
    letters.map(async (l) => {
      const drive = `${l}:\\`
      // A slow or offline drive (a sleeping USB disk, a mapped network drive) must not hold up the scan.
      const listed = await withTimeout(
        fs.readFile(join(drive, '.GamingRoot')).then(parseGamingRoot, () => [] as string[]),
        1500,
        [] as string[]
      )
      const dirs = listed.length
        ? listed.map((d) => join(drive, d))
        : l === 'C'
          ? [join(drive, 'XboxGames')]
          : []
      return dirs.filter((d) => existsSync(d))
    })
  )
  return [...new Set(found.flat())]
}

const attr = (xml: string, tag: string, name: string): string | undefined => {
  const el = new RegExp(`<${tag}\\b[^>]*>`, 'i').exec(xml)?.[0]
  const v = el ? new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(el)?.[1] : undefined
  return v?.trim() || undefined
}

const readText = (p: string): Promise<string> =>
  fs.readFile(p, 'utf8').then(
    (t) => t.trimStart(),
    () => ''
  )

/**
 * An image named in a manifest, which may only exist with a scale/size qualifier
 * ("Logo.png" → "Logo.scale-200.png", "SmallLogo.targetsize-256.png"): the biggest variant wins.
 */
async function resolveAsset(content: string, rel: string | undefined): Promise<string | undefined> {
  if (!rel || /^ms-|:/i.test(rel)) return undefined
  const full = join(content, rel.replace(/\//g, '\\'))
  if (!full.startsWith(content)) return undefined
  if (existsSync(full)) return full
  const dir = dirname(full)
  const stem = basename(full, extname(full)).toLowerCase()
  const ext = extname(full).toLowerCase()
  const names = await fs.readdir(dir).catch(() => [] as string[])
  let best: { p: string; size: number } | undefined
  for (const n of names) {
    const lower = n.toLowerCase()
    if (!lower.startsWith(stem + '.') || !lower.endsWith(ext) || /contrast|altform/.test(lower))
      continue
    const size = (await fs.stat(join(dir, n)).catch(() => null))?.size ?? 0
    if (!best || size > best.size) best = { p: join(dir, n), size }
  }
  return best?.p
}

async function importArt(src: string | undefined, name: string): Promise<string | undefined> {
  if (!src) return undefined
  const dest = join(paths.icons, name)
  try {
    const [s, d] = await Promise.all([fs.stat(src), fs.stat(dest).catch(() => null)])
    if (!d || d.size !== s.size) await fs.copyFile(src, dest)
    return name
  } catch {
    return undefined
  }
}

async function readGame(folder: string): Promise<LibraryGame | null> {
  const content = join(folder, 'Content')
  const manifest = await readText(join(content, 'appxmanifest.xml'))
  if (!manifest) return null
  const config =
    (await readText(join(content, 'MicrosoftGame.config'))) ||
    (await readText(join(content, 'MicrosoftGame.Config')))
  const name = attr(manifest, 'Identity', 'Name')
  const publisher = attr(manifest, 'Identity', 'Publisher')
  const appId = attr(manifest, 'Application', 'Id')
  if (!name || !publisher || !appId || /Framework>\s*true/i.test(manifest)) return null
  const pfn = `${name}_${publisherId(publisher)}`
  if (!/^[A-Za-z0-9._-]+$/.test(pfn) || !/^[A-Za-z0-9._-]+$/.test(appId)) return null

  const shown = (v: string | undefined): string | undefined =>
    v && !/^ms-resource:/i.test(v) ? v : undefined
  const display =
    shown(attr(config, 'ShellVisuals', 'DefaultDisplayName')) ??
    shown(/<DisplayName>([^<]+)<\/DisplayName>/i.exec(manifest)?.[1]?.trim()) ??
    basename(folder)

  const safe = pfn.replace(/[^\w.-]/g, '_')
  const iconSrc =
    (await resolveAsset(content, attr(config, 'ShellVisuals', 'Square480x480Logo'))) ??
    (await resolveAsset(content, attr(config, 'ShellVisuals', 'Square150x150Logo'))) ??
    (await resolveAsset(content, attr(manifest, 'VisualElements', 'Square150x150Logo')))
  const icon = await importArt(
    iconSrc,
    `xbox-${safe}-icon${extname(iconSrc ?? '.png').toLowerCase()}`
  )

  return {
    key: `xbox:${pfn}`,
    name: display,
    source: 'xbox',
    target: novaGameTarget('xbox', `${pfn}!${appId}`),
    icon,
    installDir: content,
    appIds: [`${pfn}!${appId}`]
  }
}

export async function scanXbox(): Promise<LibraryGame[]> {
  const games: LibraryGame[] = []
  const seen = new Set<string>()
  for (const root of await gameRoots()) {
    const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      if (!e.isDirectory() || SKIP_FOLDERS.has(e.name.toLowerCase())) continue
      const g = await readGame(join(root, e.name)).catch(() => null)
      if (g && !seen.has(g.key)) {
        seen.add(g.key)
        games.push(g)
      }
    }
  }
  return games
}
