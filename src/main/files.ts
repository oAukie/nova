// Files Nova shows (2.3): a folder tile's newest files (hover peek) and the documents you opened lately ("Jump back
// in", from Windows' own Recent list). Read-only: Nova lists, opens, shows in Explorer, or lets you drag a file out
// into another app (a copy or link, never a move). The page only ever gets ids; main keeps id → path.
import { app, ipcMain, nativeImage, shell, type NativeImage } from 'electron'
import { promises as fs } from 'fs'
import { basename, extname, isAbsolute, join } from 'path'
import { createHash } from 'crypto'
import type { FileEntry } from '@shared/types'
import { findItem } from './store'
import { isNovaSender } from './windows'
import { DRY_LAUNCH } from './dev'
import { DEMO } from './demo'
import { log } from './log'
import appIcon from '../../resources/icon.png?asset'

const PEEK_COUNT = 8
/** A huge folder (Downloads can be) is only looked at this far. */
const PEEK_SCAN = 600
const RECENT_COUNT = 8
const RECENT_SCAN = 120
const RECENT_TTL = 30_000
/** Remembered id → path entries (old ones are dropped first). */
const MAX_IDS = 400

const SKIP_NAMES = /^(desktop\.ini|thumbs\.db|\.ds_store)$/i
/** Recent files that aren't documents: programs, shortcuts and scripts. */
const NOT_DOCUMENTS = new Set(['.exe', '.msi', '.bat', '.cmd', '.lnk', '.url', '.ps1', '.vbs', '.com', '.scr', '.tmp'])

const paths = new Map<string, string>()
const icons = new Map<string, NativeImage>()

function idFor(path: string): string {
  const id = createHash('sha1').update(path.toLowerCase()).digest('hex').slice(0, 16)
  paths.delete(id)
  paths.set(id, path)
  while (paths.size > MAX_IDS) {
    const oldest = paths.keys().next().value
    if (oldest === undefined) break
    paths.delete(oldest)
    icons.delete(oldest)
  }
  return id
}

async function iconFor(id: string, path: string): Promise<string | undefined> {
  try {
    const img = await app.getFileIcon(path, { size: 'normal' })
    if (img.isEmpty()) return undefined
    icons.set(id, img)
    return img.toDataURL()
  } catch {
    return undefined
  }
}

async function entry(path: string, isDir: boolean, at: number): Promise<FileEntry> {
  const id = idFor(path)
  return { id, name: basename(path) || path, isDir, at, icon: await iconFor(id, path) }
}

/** A file search hit (3.0, fileSearch.ts): an id the page can open / reveal / drag, plus where it lives. */
export async function fileEntry(path: string, isDir: boolean, at: number, where: string): Promise<FileEntry> {
  return { ...(await entry(path, isDir, at)), where }
}

/** The newest things in a folder tile's folder (null: not a folder tile, or the folder is gone). */
export async function peekFolder(itemId: string): Promise<FileEntry[] | null> {
  if (DEMO) return [] // screenshot mode never shows real files
  const item = findItem(itemId)
  if (!item || item.kind !== 'path' || !isAbsolute(item.target)) return null
  const dir = item.target
  try {
    if (!(await fs.stat(dir)).isDirectory()) return null
    const names = (await fs.readdir(dir, { withFileTypes: true }))
      .filter((d) => !d.name.startsWith('.') && !d.name.startsWith('~$') && !SKIP_NAMES.test(d.name))
      .slice(0, PEEK_SCAN)
    const stats = await Promise.all(
      names.map(async (d) => {
        try {
          const st = await fs.stat(join(dir, d.name))
          return { path: join(dir, d.name), isDir: st.isDirectory(), at: st.mtimeMs }
        } catch {
          return null // locked, or gone since the listing
        }
      })
    )
    const newest = stats
      .filter((s): s is NonNullable<typeof s> => !!s)
      .sort((a, b) => b.at - a.at)
      .slice(0, PEEK_COUNT)
    return Promise.all(newest.map((s) => entry(s.path, s.isDir, s.at)))
  } catch {
    return null
  }
}

let recentCache: { at: number; list: FileEntry[] } | null = null

/** Documents opened lately: Windows' Recent folder holds a shortcut per opened file, newest first by its time. */
export async function recentFiles(): Promise<FileEntry[]> {
  if (DEMO) return [] // screenshot mode never shows real files
  if (recentCache && Date.now() - recentCache.at < RECENT_TTL) return recentCache.list
  const folder = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Recent')
  const list: FileEntry[] = []
  try {
    const links = await Promise.all(
      (await fs.readdir(folder))
        .filter((n) => n.toLowerCase().endsWith('.lnk'))
        .map(async (n) => {
          try {
            return { file: join(folder, n), at: (await fs.stat(join(folder, n))).mtimeMs }
          } catch {
            return null
          }
        })
    )
    const newest = links
      .filter((l): l is NonNullable<typeof l> => !!l)
      .sort((a, b) => b.at - a.at)
      .slice(0, RECENT_SCAN)
    const seen = new Set<string>()
    const temp = app.getPath('temp').toLowerCase()
    for (const link of newest) {
      if (list.length >= RECENT_COUNT) break
      let target = ''
      try {
        target = shell.readShortcutLink(link.file).target
      } catch {
        continue
      }
      const key = target.toLowerCase()
      if (!target || !isAbsolute(target) || seen.has(key) || key.startsWith(temp)) continue
      if (NOT_DOCUMENTS.has(extname(target).toLowerCase())) continue
      seen.add(key)
      try {
        const st = await fs.stat(target)
        if (st.isDirectory()) continue // folders are what folder tiles are for
        list.push(await entry(target, false, link.at))
      } catch {
        // moved or deleted since: skip it
      }
    }
  } catch (err) {
    log('recent files: could not read the Recent folder', String(err))
  }
  recentCache = { at: Date.now(), list }
  return list
}

async function open(id: unknown): Promise<boolean> {
  const path = typeof id === 'string' ? paths.get(id) : undefined
  if (!path) return false
  if (DRY_LAUNCH) {
    log('launch (dry): file', path)
    return true
  }
  const error = await shell.openPath(path)
  if (error) log('open file failed:', path, error)
  return !error
}

/** When Windows has no icon for the file: Nova's own, small. */
const dragFallback = (): NativeImage => nativeImage.createFromPath(appIcon).resize({ width: 32, height: 32 })

export function initFiles(): void {
  ipcMain.handle('files:peek', (e, itemId: unknown) =>
    isNovaSender(e.sender) && typeof itemId === 'string' ? peekFolder(itemId) : null
  )
  ipcMain.handle('files:recent', (e) => (isNovaSender(e.sender) ? recentFiles() : []))
  ipcMain.handle('files:open', (e, id: unknown) => (isNovaSender(e.sender) ? open(id) : false))
  ipcMain.on('files:reveal', (e, id: unknown) => {
    const path = isNovaSender(e.sender) && typeof id === 'string' ? paths.get(id) : undefined
    if (!path) return
    if (DRY_LAUNCH) log('launch (dry): show in folder', path)
    else shell.showItemInFolder(path)
  })
  // Drag out: Windows does the rest (dropping into Discord, Chrome, Explorer = copy).
  ipcMain.on('files:drag', (e, id: unknown) => {
    const path = isNovaSender(e.sender) && typeof id === 'string' ? paths.get(id) : undefined
    if (!path) return
    const icon = icons.get(id as string)
    e.sender.startDrag({ file: path, icon: icon && !icon.isEmpty() ? icon : dragFallback() })
  })
}
