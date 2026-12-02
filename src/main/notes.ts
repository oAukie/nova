// To-do list + notes, saved to %APPDATA%\Nova\notes.json (separate from the layout so typing
// notes never rewrites config.json). Writes are atomic (temp file + rename) and serialized.
import { promises as fs, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { NotesData, Todo } from '@shared/types'
import { paths } from './store'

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
