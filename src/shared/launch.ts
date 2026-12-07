// Launch options (2.6): program arguments + start folder for .exe tiles, and which browser opens a website (or as an
// app window). Pure, shared by main (store validation, launcher, browser list) and the renderer (Edit dialog).

export const ARGS_MAX = 500
export const BROWSER_ID = /^[a-z0-9-]{1,40}$/
/** Chromium browsers that can open a site as its own app window (--app=<url>). */
export const APP_WINDOW_IDS = ['chrome', 'edge', 'brave', 'vivaldi']

const ABS = /^([a-z]:\\|\\\\)/i
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g
// eslint-disable-next-line no-control-regex
const HAS_CONTROL = /[\u0000-\u001f\u007f]/

export const isExeTarget = (t: string): boolean => ABS.test(t) && /\.exe$/i.test(t.trim())

/** An http(s) address a browser may open (nothing else ever goes to a browser's command line). */
export function webUrl(t: string): string | null {
  try {
    const u = new URL(t.trim())
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

export interface LaunchOptions {
  args?: string
  cwd?: string
  browser?: string
  appWindow?: boolean
}

/**
 * The options that fit this target, cleaned: arguments (one line, ≤ 500) and an absolute start folder for .exe
 * targets; a browser id and app window for http(s) addresses. Everything else is dropped.
 */
export function cleanLaunchOptions(target: string, raw: LaunchOptions): LaunchOptions {
  const out: LaunchOptions = {}
  if (isExeTarget(target)) {
    const args =
      typeof raw.args === 'string' ? raw.args.replace(CONTROL, ' ').trim().slice(0, ARGS_MAX) : ''
    if (args) out.args = args
    const cwd = typeof raw.cwd === 'string' ? raw.cwd.trim() : ''
    if (cwd && ABS.test(cwd) && !HAS_CONTROL.test(cwd) && cwd.length <= 260) out.cwd = cwd
  } else if (webUrl(target)) {
    if (typeof raw.browser === 'string' && BROWSER_ID.test(raw.browser)) out.browser = raw.browser
    if (raw.appWindow === true) out.appWindow = true
  }
  return out
}

/** Copies the options of `from` onto a copy of `to` (without the ones `to` no longer fits). */
export function withLaunchOptions<T extends LaunchOptions & { target: string }>(
  to: T,
  from: LaunchOptions
): T {
  const copy = { ...to }
  delete copy.args
  delete copy.cwd
  delete copy.browser
  delete copy.appWindow
  return { ...copy, ...cleanLaunchOptions(to.target, from) }
}

// ---- Installed browsers: Windows' registered list (reg query …\Clients\StartMenuInternet /s) ----

const KNOWN: [RegExp, string][] = [
  [/\\chrome\.exe$/i, 'chrome'],
  [/\\msedge\.exe$/i, 'edge'],
  [/\\firefox\.exe$/i, 'firefox'],
  [/\\brave\.exe$/i, 'brave'],
  [/\\vivaldi\.exe$/i, 'vivaldi'],
  [/\\opera\.exe$|\\opera\\launcher\.exe$/i, 'opera']
]

/** A stable id for a browser exe: 'chrome', 'edge', 'firefox', … else 'b-' + a hash of the path. */
export function browserId(exe: string): string {
  for (const [re, id] of KNOWN) if (re.test(exe)) return id
  let h = 0x811c9dc5 // FNV-1a
  for (const ch of exe.toLowerCase()) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return `b-${h.toString(16).padStart(8, '0')}`
}

export interface RegBrowser {
  id: string
  name: string
  exe: string
  /** Can open a site as an app window. */
  app: boolean
}

/**
 * Browsers from `reg query <…\StartMenuInternet> /s` output (several roots may be joined): each client key's
 * default value is its name, its shell\open\command default is how it starts. Internet Explorer is skipped;
 * the same exe listed twice (HKCU + HKLM) counts once.
 */
export function parseBrowserReg(
  text: string,
  exists: (exe: string) => boolean = () => true
): RegBrowser[] {
  const names = new Map<string, string>()
  const commands = new Map<string, string>()
  let key = ''
  for (const line of text.split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) {
      key = line.trim()
      continue
    }
    const m = /^\s+(.+?)\s{4}REG_(?:EXPAND_)?SZ\s{4}(.*)$/.exec(line)
    // The unnamed value shows as '(Default)' (in other display languages another word in brackets).
    if (!m || !key || !/^\(.+\)$/.test(m[1])) continue
    const parts = key.split('\\')
    const at = parts.findIndex((p) => /^StartMenuInternet$/i.test(p))
    if (at < 0 || !parts[at + 1]) continue
    const client = parts.slice(0, at + 2).join('\\').toLowerCase()
    const rest = parts.slice(at + 2).join('\\').toLowerCase()
    if (rest === '') names.set(client, m[2].trim())
    else if (rest === 'shell\\open\\command') commands.set(client, m[2].trim())
  }
  const out: RegBrowser[] = []
  const seen = new Set<string>()
  for (const [client, command] of commands) {
    const exe = (/^"([^"]+)"/.exec(command)?.[1] ?? /^(.+?\.exe)\b/i.exec(command)?.[1] ?? '').trim()
    if (!exe || !/\.exe$/i.test(exe) || /\\iexplore\.exe$/i.test(exe)) continue
    if (seen.has(exe.toLowerCase()) || !exists(exe)) continue
    seen.add(exe.toLowerCase())
    // A second copy of the same browser (e.g. a per-user Firefox next to the system one) gets the path-based id.
    let id = browserId(exe)
    if (out.some((b) => b.id === id)) id = browserId(`${exe}#`)
    let name = (names.get(client) || client.split('\\').pop() || 'Browser').slice(0, 60)
    // Two copies of one browser: tell them apart in the list.
    if (out.some((b) => b.name === name))
      name = `${name} (${/\\Users\\[^\\]+\\AppData\\/i.test(exe) ? 'just for you' : 'second copy'})`
    out.push({ id, name, exe, app: APP_WINDOW_IDS.includes(browserId(exe)) })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}
