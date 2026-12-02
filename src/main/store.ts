// Loads and saves the user's layout: %APPDATA%\Nova\config.json (+ icons\ folder).
import { app } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import type { LaunchItem, NovaConfig, Section } from '@shared/types'
import { cleanSettings } from '@shared/settings'
import { log } from './log'

export const paths = {
  get root(): string {
    return app.getPath('userData')
  },
  get config(): string {
    return join(this.root, 'config.json')
  },
  get icons(): string {
    return join(this.root, 'icons')
  }
}

let current: NovaConfig | null = null
let writeChain: Promise<void> = Promise.resolve()

function defaultConfig(): NovaConfig {
  const folder = (name: string, path: string, glyph: string, colors: [string, string]): LaunchItem => ({
    id: randomUUID(),
    kind: 'path',
    name,
    target: path,
    glyph,
    colors
  })
  return {
    version: 1,
    settings: {},
    sections: [
      { id: randomUUID(), title: 'Daily', layout: 'tiles', items: [] },
      { id: randomUUID(), title: 'Games', layout: 'covers', items: [] },
      { id: randomUUID(), title: 'Web', layout: 'tiles', items: [] },
      {
        id: randomUUID(),
        title: 'Folders',
        layout: 'tiles',
        items: [
          folder('Desktop', app.getPath('desktop'), 'monitor', ['#34495e', '#6c8197']),
          folder('Documents', app.getPath('documents'), 'file-text', ['#3d5a80', '#6f93c4']),
          folder('Downloads', app.getPath('downloads'), 'download', ['#1f6f8b', '#47b4d8'])
        ]
      }
    ]
  }
}

/** Accepts anything shaped roughly right; drops broken entries instead of failing. */
export function normalizeConfig(raw: unknown): NovaConfig {
  const obj = (raw ?? {}) as Partial<NovaConfig>
  const sections: Section[] = Array.isArray(obj.sections)
    ? obj.sections
        .filter((s): s is Section => !!s && typeof s.id === 'string' && typeof s.title === 'string')
        .map((s) => ({
          id: s.id,
          title: s.title,
          layout: s.layout === 'covers' ? 'covers' : 'tiles',
          items: Array.isArray(s.items)
            ? s.items.filter(
                (i): i is LaunchItem =>
                  !!i && typeof i.id === 'string' && typeof i.name === 'string' && typeof i.target === 'string'
              )
            : []
        }))
    : []
  return { version: 1, sections, settings: cleanSettings(obj.settings) }
}

export async function loadConfig(): Promise<NovaConfig> {
  await fs.mkdir(paths.icons, { recursive: true })
  try {
    current = normalizeConfig(JSON.parse(await fs.readFile(paths.config, 'utf8')))
    log('config loaded', paths.config, current.sections.map((s) => `${s.title}:${s.items.length}`).join(' '))
  } catch (err) {
    log('config load failed', paths.config, (err as NodeJS.ErrnoException).code ?? '', err)
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      // Keep the unreadable file for recovery rather than silently overwriting it.
      await fs.rename(paths.config, join(paths.root, `config.unreadable-${Date.now()}.json`)).catch(() => {})
    }
    current = defaultConfig()
    await saveConfig(current)
  }
  return current
}

export function getConfig(): NovaConfig {
  if (!current) throw new Error('Config not loaded yet')
  return current
}

export function findItem(id: string): LaunchItem | undefined {
  for (const s of getConfig().sections) {
    const item = s.items.find((i) => i.id === id)
    if (item) return item
  }
  return undefined
}

/** Updates the in-memory copy immediately, then writes to disk atomically (writes are serialized). */
export function saveConfig(next: unknown): Promise<void> {
  current = normalizeConfig(next)
  const json = JSON.stringify(current, null, 2)
  writeChain = writeChain.then(async () => {
    const tmp = `${paths.config}.tmp`
    await fs.writeFile(tmp, json, 'utf8')
    await fs.rename(tmp, paths.config)
  })
  return writeChain
}
