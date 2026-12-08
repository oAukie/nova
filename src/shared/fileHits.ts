// File search (3.0), the pure part: reading files-helper.ps1's JSON lines, ranking the hits and the short
// "Documents › Taxes" label. Used by main/fileSearch.ts; kept here so it can be unit-checked without Electron.

export interface FileHit {
  /** Full path. */
  p: string
  /** File name. */
  n: string
  /** Modified, epoch ms. */
  m: number
  /** A folder. */
  d: boolean
}

export type HelperLine =
  | { kind: 'ready'; ok: boolean; error?: string }
  | { kind: 'answer'; id: number; hits: FileHit[] | null; error?: string }

const ABSOLUTE = /^(?:[A-Za-z]:\\|\\\\)/
const PATH_MAX = 1024

function cleanHit(raw: unknown): FileHit | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.p !== 'string' || r.p.length > PATH_MAX || !ABSOLUTE.test(r.p) || /[\r\n\0]/.test(r.p)) return null
  const n = typeof r.n === 'string' && r.n ? r.n : r.p.slice(r.p.lastIndexOf('\\') + 1)
  if (!n) return null
  const m = typeof r.m === 'number' && Number.isFinite(r.m) ? r.m : 0
  return { p: r.p, n, m, d: r.d === true }
}

/** One line from the helper → what it says; null for anything else (PowerShell noise, broken JSON). */
export function parseHelperLine(line: string): HelperLine | null {
  const text = line.trim()
  if (!text.startsWith('{')) return null
  let msg: Record<string, unknown>
  try {
    msg = JSON.parse(text)
  } catch {
    return null
  }
  if (!msg || typeof msg !== 'object') return null
  const error = typeof msg.error === 'string' ? msg.error.slice(0, 300) : undefined
  if (typeof msg.ready === 'boolean') return { kind: 'ready', ok: msg.ready, error }
  if (typeof msg.id !== 'number' || !Number.isInteger(msg.id)) return null
  const hits = Array.isArray(msg.hits)
    ? msg.hits.map(cleanHit).filter((h): h is FileHit => h !== null)
    : null
  return { kind: 'answer', id: msg.id, hits, error }
}

/** Names that start with what you typed first, then names starting with its first word, newest first in each. */
export function rankHits(hits: FileHit[], text: string): FileHit[] {
  const q = text.trim().toLowerCase()
  const first = q.split(/\s+/)[0]
  const score = (h: FileHit): number => {
    const n = h.n.toLowerCase()
    return n.startsWith(q) ? 0 : n.startsWith(first) ? 1 : 2
  }
  return [...hits].sort((a, b) => score(a) - score(b) || b.m - a.m)
}

/** "Documents › Taxes" for a file under your user folder ("Your folder" right in it); the full folder otherwise. */
export function whereOf(path: string, home: string): string {
  const norm = (s: string): string => s.replace(/\//g, '\\').replace(/\\+$/, '')
  const p = norm(path)
  const h = norm(home)
  const cut = p.lastIndexOf('\\')
  const dir = cut > 0 ? p.slice(0, cut) : p
  const lower = dir.toLowerCase()
  const homeLower = h.toLowerCase()
  if (lower === homeLower) return 'Your folder'
  if (!lower.startsWith(homeLower + '\\')) return dir
  const parts = dir.slice(h.length + 1).split('\\').filter(Boolean)
  return (parts.length > 3 ? [parts[0], '…', ...parts.slice(-2)] : parts).join(' › ')
}
