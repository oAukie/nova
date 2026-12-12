// Back up / restore Nova's layout, settings, notes, and the icon files tiles reference.
//
// Restore accepts either a .novabackup file or a Nova data folder's config.json (its notes.json and
// icons\ come along). Restoring is two-step: read + summarize first, then apply after the user confirms.
//
// Automatic backups (2.3): once a day (when something changed) Nova writes config + notes to <data>\backups\
// nova-YYYY-MM-DD.novabackup and keeps the newest 7; Settings → Your data lists them for Restore. Optionally a full
// copy (with icons) also goes to a folder the user picks, e.g. in OneDrive: "Nova backup YYYY-MM-DD.novabackup",
// newest 3 kept. Nova only ever deletes its own files there (that exact name pattern).
import { BrowserWindow, dialog, ipcMain, powerMonitor, type OpenDialogOptions } from 'electron'
import { promises as fs } from 'fs'
import { createHash } from 'crypto'
import { dirname, isAbsolute, join } from 'path'
import type {
  BackupSnapshot,
  BackupSummary,
  Checkins,
  Gamebook,
  NotesData,
  NovaBackup,
  NovaConfig
} from '@shared/types'
import { allItems, allSections, sectionTiles } from '@shared/profiles'
import { withDefaults } from '@shared/settings'
import { picturesInUse } from '@shared/theme'
import { MAX_IMAGE } from '@shared/pictures'
import { getConfig, normalizeConfig, paths, saveConfig } from './store'
import { loadNotes, saveNotes } from './notes'
import { getGamebook, replaceGamebook } from './gamebook'
import { getCheckins, replaceCheckins } from './checkins'
import { isNovaSender } from './windows'
import { log } from './log'

const SAFE_NAME = /^[\w.-]+$/
const MAX_FILE = MAX_IMAGE // a custom icon or cover can be up to 10 MB (3.1)
/** 3.1: a restore source bigger than this isn't read at all (a real backup with pictures is far smaller). */
const MAX_RESTORE = 300 * 1024 * 1024
const MAX_BACKGROUND = 25_000_000

/**
 * Icon/cover/hero/logo files every profile's tiles (and launch-group steps) point at, plus the background picture
 * (plain file names only).
 */
function referencedFiles(config: NovaConfig): string[] {
  const names = new Set<string>()
  for (const i of allItems(config))
    for (const f of [
      i.icon,
      i.cover,
      i.hero,
      i.logo,
      ...(i.steps ?? []).flatMap((s) => [s.icon, s.cover])
    ])
      if (f && SAFE_NAME.test(f)) names.add(f)
  for (const bg of picturesInUse(config.settings)) if (SAFE_NAME.test(bg)) names.add(bg)
  return [...names]
}

async function readFiles(dir: string, names: string[]): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const name of names) {
    try {
      const data = await fs.readFile(join(dir, name))
      // Background pictures can be big (4K wallpapers); everything else is a small icon or cover.
      if (data.length <= (name.startsWith('bg-') ? MAX_BACKGROUND : MAX_FILE))
        files[name] = data.toString('base64')
    } catch {
      /* missing icon: the app re-creates app icons and game covers on its own */
    }
  }
  return files
}

function summarize(b: NovaBackup): BackupSummary {
  const sections = allSections(b.config)
  return {
    sections: sections.length,
    tiles: sections.reduce((n, s) => n + sectionTiles(s).length, 0),
    todos: b.notes?.todos.length ?? 0,
    hasNotes: !!b.notes?.notes.trim(),
    files: Object.keys(b.files).length,
    date: b.exportedAt
  }
}

export async function exportBackup(file: string): Promise<BackupSummary> {
  const config = getConfig()
  const backup: NovaBackup = {
    format: 'nova-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    config,
    notes: await loadNotes(),
    gamebook: await getGamebook(),
    checkins: await getCheckins(),
    files: await readFiles(paths.icons, referencedFiles(config))
  }
  await fs.writeFile(file, JSON.stringify(backup), 'utf8')
  log('backup exported', file, summarize(backup))
  return summarize(backup)
}

let pending: NovaBackup | null = null

export async function readRestoreSource(file: string): Promise<BackupSummary> {
  const size = (await fs.stat(file)).size
  if (size > MAX_RESTORE) {
    log('restore: refused a file of', Math.round(size / 1048576), 'MB')
    throw new Error('That file is too big to be a Nova backup.')
  }
  const raw = JSON.parse(
    (await fs.readFile(file, 'utf8')).trimStart() // trimStart also removes a byte-order mark
  ) as Partial<NovaBackup> & {
    sections?: unknown
  }
  let backup: NovaBackup
  if (raw.format === 'nova-backup' && raw.config) {
    backup = {
      format: 'nova-backup',
      version: 1,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
      config: normalizeConfig(raw.config),
      notes: (raw.notes as NotesData | null) ?? null,
      gamebook: (raw.gamebook as Gamebook | null) ?? null,
      checkins: (raw.checkins as Checkins | null) ?? null,
      files: raw.files && typeof raw.files === 'object' ? (raw.files as Record<string, string>) : {}
    }
  } else if (Array.isArray(raw.sections)) {
    // A Nova data folder's config.json: bring that folder's notes and referenced icons along.
    const dir = dirname(file)
    const config = normalizeConfig(raw)
    let notes: NotesData | null = null
    try {
      notes = JSON.parse(await fs.readFile(join(dir, 'notes.json'), 'utf8')) as NotesData
    } catch {
      /* no notes there */
    }
    let gamebook: Gamebook | null = null
    try {
      gamebook = JSON.parse((await fs.readFile(join(dir, 'gamebook.json'), 'utf8')).trimStart()) as Gamebook
    } catch {
      /* no notebooks there (or an older Nova) */
    }
    let checkins: Checkins | null = null
    try {
      checkins = JSON.parse((await fs.readFile(join(dir, 'checkins.json'), 'utf8')).trimStart()) as Checkins
    } catch {
      /* no habits there (or an older Nova) */
    }
    backup = {
      format: 'nova-backup',
      version: 1,
      exportedAt: (await fs.stat(file)).mtime.toISOString(),
      config,
      notes,
      gamebook,
      checkins,
      files: await readFiles(join(dir, 'icons'), referencedFiles(config))
    }
  } else {
    throw new Error('That file isn’t a Nova backup or a Nova config.json.')
  }
  if (allSections(backup.config).length === 0) throw new Error('That backup has no sections in it.')
  pending = backup
  log('restore source read', file, summarize(backup))
  return summarize(backup)
}

export async function applyPendingRestore(): Promise<void> {
  const b = pending
  if (!b) throw new Error('Choose a backup first.')
  pending = null
  // Keep what's there now as today's snapshot, so a restore can itself be undone from the list.
  await runAutoBackup('before restore').catch(() => {})
  await fs.mkdir(paths.icons, { recursive: true })
  for (const [name, b64] of Object.entries(b.files)) {
    if (!SAFE_NAME.test(name) || typeof b64 !== 'string') continue
    const data = Buffer.from(b64, 'base64')
    if (data.length > 0 && data.length <= (name.startsWith('bg-') ? MAX_BACKGROUND : MAX_FILE))
      await fs.writeFile(join(paths.icons, name), data)
  }
  await saveConfig(b.config)
  if (b.notes) await saveNotes(b.notes)
  if (b.gamebook) await replaceGamebook(b.gamebook)
  if (b.checkins) await replaceCheckins(b.checkins)
  log('restore applied', summarize(b))
}

// ---- Automatic backups ---------------------------------------------------------------------------------------

const KEEP_LOCAL = 7
const KEEP_EXTERNAL = 3
const LOCAL_NAME = /^nova-(\d{4}-\d{2}-\d{2})\.novabackup$/
const EXTERNAL_NAME = /^Nova backup (\d{4}-\d{2}-\d{2})\.novabackup$/
const FIRST_MS = 90_000
const EVERY_MS = 6 * 60 * 60 * 1000

const backupsDir = (): string => join(paths.root, 'backups')
const stateFile = (): string => join(backupsDir(), 'state.json')

interface AutoState {
  /** Hash of config + notes in the newest local / external backup. */
  local?: string
  external?: string
  externalFolder?: string
}

function localDay(d = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

async function readState(): Promise<AutoState> {
  try {
    return JSON.parse(await fs.readFile(stateFile(), 'utf8')) as AutoState
  } catch {
    return {}
  }
}

/** Keep the newest `keep` files whose names match (the date in the name sorts them). */
async function prune(dir: string, pattern: RegExp, keep: number): Promise<void> {
  const names = (await fs.readdir(dir))
    .filter((n) => pattern.test(n))
    .sort()
    .reverse()
  for (const name of names.slice(keep)) await fs.unlink(join(dir, name)).catch(() => {})
}

let running: Promise<void> | null = null

/** Write today's backups if anything changed since the last ones. */
export function runAutoBackup(why: string): Promise<void> {
  running ??= (async () => {
    try {
      const config = getConfig()
      const settings = withDefaults(config.settings)
      if (!settings.autoBackup) return
      const notes = await loadNotes()
      const gamebook = await getGamebook()
      const checkins = await getCheckins()
      const sig = createHash('sha1')
        .update(JSON.stringify([config, notes, gamebook, checkins]))
        .digest('hex')
      const state = await readState()
      const day = localDay()
      const base: NovaBackup = {
        format: 'nova-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        config,
        notes,
        gamebook,
        checkins,
        files: {}
      }
      await fs.mkdir(backupsDir(), { recursive: true })
      if (state.local !== sig) {
        await fs.writeFile(
          join(backupsDir(), `nova-${day}.novabackup`),
          JSON.stringify(base),
          'utf8'
        )
        await prune(backupsDir(), LOCAL_NAME, KEEP_LOCAL)
        state.local = sig
        log('auto backup written', day, `(${why})`)
      }
      const folder = settings.backupFolder
      if (
        folder &&
        isAbsolute(folder) &&
        (state.external !== sig || state.externalFolder !== folder)
      ) {
        try {
          if (!(await fs.stat(folder)).isDirectory()) throw new Error('not a folder')
          const full: NovaBackup = {
            ...base,
            files: await readFiles(paths.icons, referencedFiles(config))
          }
          await fs.writeFile(
            join(folder, `Nova backup ${day}.novabackup`),
            JSON.stringify(full),
            'utf8'
          )
          await prune(folder, EXTERNAL_NAME, KEEP_EXTERNAL)
          state.external = sig
          state.externalFolder = folder
          log('auto backup copied to the chosen folder', day)
        } catch (err) {
          log('auto backup: could not write to the chosen folder', String(err))
        }
      }
      await fs.writeFile(stateFile(), JSON.stringify(state), 'utf8')
    } catch (err) {
      log('auto backup failed', String(err))
    }
  })().finally(() => {
    running = null
  })
  return running
}

/** Settings → Your data: the automatic backups, newest first. */
export async function listBackups(): Promise<BackupSnapshot[]> {
  try {
    const names = (await fs.readdir(backupsDir())).filter((n) => LOCAL_NAME.test(n))
    const list = await Promise.all(
      names.map(async (file) => ({ file, at: (await fs.stat(join(backupsDir(), file))).mtimeMs }))
    )
    return list.sort((a, b) => b.at - a.at)
  } catch {
    return []
  }
}

let soonTimer: ReturnType<typeof setTimeout> | undefined

/** After the backup settings change (switched on, a folder picked): back up shortly. */
export function backupSoon(): void {
  clearTimeout(soonTimer)
  soonTimer = setTimeout(() => void runAutoBackup('settings changed'), 5000)
}

export function initAutoBackup(): void {
  setTimeout(() => void runAutoBackup('start'), FIRST_MS)
  setInterval(() => void runAutoBackup('every 6 h'), EVERY_MS)
  powerMonitor.on('resume', () => setTimeout(() => void runAutoBackup('resume'), FIRST_MS))

  ipcMain.handle('backup:list', (e) => (isNovaSender(e.sender) ? listBackups() : []))
  ipcMain.handle('backup:choose-snapshot', (e, file: unknown) => {
    if (!isNovaSender(e.sender) || typeof file !== 'string' || !LOCAL_NAME.test(file)) return null
    return readRestoreSource(join(backupsDir(), file))
  })
  ipcMain.handle('backup:pick-folder', async (e) => {
    if (!isNovaSender(e.sender)) return null
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: OpenDialogOptions = {
      title: 'Choose a folder for Nova’s backup copies',
      properties: ['openDirectory', 'createDirectory']
    }
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return res.canceled || !res.filePaths[0] ? null : res.filePaths[0]
  })
}
