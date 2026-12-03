// Back up / restore Nova's layout, settings, notes, and the icon files tiles reference.
//
// Restore accepts either a .novabackup file or a Nova data folder's config.json (its notes.json and
// icons\ come along). Restoring is two-step: read + summarize first, then apply after the user confirms.
import { promises as fs } from 'fs'
import { dirname, join } from 'path'
import type { BackupSummary, NotesData, NovaBackup, NovaConfig } from '@shared/types'
import { allItems, allSections } from '@shared/profiles'
import { getConfig, normalizeConfig, paths, saveConfig } from './store'
import { loadNotes, saveNotes } from './notes'
import { log } from './log'

const SAFE_NAME = /^[\w.-]+$/
const MAX_FILE = 5_000_000
const MAX_BACKGROUND = 25_000_000

/**
 * Icon/cover/hero/logo files every profile's tiles (and launch-group steps) point at, plus the background picture
 * (plain file names only).
 */
function referencedFiles(config: NovaConfig): string[] {
  const names = new Set<string>()
  for (const i of allItems(config))
    for (const f of [i.icon, i.cover, i.hero, i.logo, ...(i.steps ?? []).flatMap((s) => [s.icon, s.cover])])
      if (f && SAFE_NAME.test(f)) names.add(f)
  const bg = config.settings?.backgroundImage
  if (bg && SAFE_NAME.test(bg)) names.add(bg)
  return [...names]
}

async function readFiles(dir: string, names: string[]): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const name of names) {
    try {
      const data = await fs.readFile(join(dir, name))
      // Background pictures can be big (4K wallpapers); everything else is a small icon or cover.
      if (data.length <= (name.startsWith('bg-') ? MAX_BACKGROUND : MAX_FILE)) files[name] = data.toString('base64')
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
    tiles: sections.reduce((n, s) => n + s.items.length, 0),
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
    files: await readFiles(paths.icons, referencedFiles(config))
  }
  await fs.writeFile(file, JSON.stringify(backup), 'utf8')
  log('backup exported', file, summarize(backup))
  return summarize(backup)
}

let pending: NovaBackup | null = null

export async function readRestoreSource(file: string): Promise<BackupSummary> {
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
    backup = {
      format: 'nova-backup',
      version: 1,
      exportedAt: (await fs.stat(file)).mtime.toISOString(),
      config,
      notes,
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
  await fs.mkdir(paths.icons, { recursive: true })
  for (const [name, b64] of Object.entries(b.files)) {
    if (!SAFE_NAME.test(name) || typeof b64 !== 'string') continue
    const data = Buffer.from(b64, 'base64')
    if (data.length > 0 && data.length <= (name.startsWith('bg-') ? MAX_BACKGROUND : MAX_FILE))
      await fs.writeFile(join(paths.icons, name), data)
  }
  await saveConfig(b.config)
  if (b.notes) await saveNotes(b.notes)
  log('restore applied', summarize(b))
}
