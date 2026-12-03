// To-do list + notes, saved to %APPDATA%\Nova\notes.json (separate from the layout so typing
// notes never rewrites config.json). Writes are atomic (temp file + rename) and serialized.
import { promises as fs, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import type { NotesChange, NotesData, Todo } from '@shared/types'
import { paths } from './store'
import { broadcast } from './windows'
import { appendedNote } from '@shared/notes'

const file = (): string => join(paths.root, 'notes.json')
let writeChain: Promise<void> = Promise.resolve()

function normalize(raw: unknown): NotesData {
  const obj = (raw ?? {}) as Partial<NotesData>
  const todos: Todo[] = Array.isArray(obj.todos)
    ? obj.todos
        .filter((t): t is Todo => !!t && typeof t.id === 'string' && typeof t.text === 'string')
        .map((t) => ({ id: t.id, text: t.text, done: !!t.done }))
    : []
  return {
    todos,
    notes: typeof obj.notes === 'string' ? obj.notes : '',
    tab: obj.tab === 'notes' ? 'notes' : 'todo'
  }
}

export async function loadNotes(): Promise<NotesData> {
  try {
    return normalize(JSON.parse(await fs.readFile(file(), 'utf8')))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      await fs.rename(file(), join(paths.root, `notes.unreadable-${Date.now()}.json`)).catch(() => {})
    }
    return normalize(null)
  }
}

export function saveNotes(data: unknown): Promise<void> {
  const json = JSON.stringify(normalize(data), null, 2)
  writeChain = writeChain.then(async () => {
    const tmp = `${file()}.tmp`
    await fs.writeFile(tmp, json, 'utf8')
    await fs.rename(tmp, file())
  })
  return writeChain
}

/** Used only while the window closes, when an async write might not finish. */
export function saveNotesSync(data: unknown): void {
  const tmp = `${file()}.tmp`
  writeFileSync(tmp, JSON.stringify(normalize(data), null, 2), 'utf8')
  renameSync(tmp, file())
}

/**
 * Smart search: add a to-do or a note line without the Notes widget. The file is updated here (so it works
 * while the widget is hidden), then the change is sent to the windows; a mounted widget applies it to its own
 * state and saves, which keeps any unsaved typing.
 */
export function addToNotes(kind: 'todo' | 'note', raw: unknown): Promise<void> {
  if (typeof raw !== 'string' || !raw.trim()) return Promise.resolve()
  const text = raw.trim().slice(0, 500)
  const change: NotesChange = kind === 'todo' ? { todo: { id: randomUUID(), text, done: false } } : { note: text }
  writeChain = writeChain.then(async () => {
    const data = await loadNotes()
    const next: NotesData =
      kind === 'todo'
        ? { ...data, todos: [...data.todos, change.todo!] }
        : { ...data, notes: appendedNote(data.notes, text) }
    const tmp = `${file()}.tmp`
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8')
    await fs.rename(tmp, file())
  })
  return writeChain.then(() => broadcast('notes:changed', change))
}
