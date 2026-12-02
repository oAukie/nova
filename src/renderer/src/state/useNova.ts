// The renderer owns the layout state; every change is saved to disk through window.api.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LaunchItem, LibraryGame, NovaConfig, Section, Settings } from '@shared/types'
import { gameKey } from '@shared/games'

export const newId = (): string => crypto.randomUUID()

export interface NovaActions {
  addItems(sectionId: string, items: LaunchItem[]): void
  updateItem(id: string, patch: Partial<LaunchItem>): void
  /** Several item updates in one save. */
  patchItems(patches: Record<string, Partial<LaunchItem>>): void
  /** Fills in cover art for pinned Steam/Epic games that don't have any yet. */
  attachGameArt(library: LibraryGame[]): void
  updateSettings(patch: Partial<Settings>): void
  removeItem(id: string): { item: LaunchItem; sectionId: string; index: number } | null
  restoreItem(sectionId: string, index: number, item: LaunchItem): void
  /** Replace all sections at once (used by drag-and-drop). */
  setSections(sections: Section[]): void
  addSection(title: string, layout: Section['layout']): string
  updateSection(id: string, patch: Partial<Pick<Section, 'title' | 'layout'>>): void
  moveSection(id: string, delta: -1 | 1): void
  removeSection(id: string): void
}

function mapItems(config: NovaConfig, fn: (items: LaunchItem[], section: Section) => LaunchItem[]): NovaConfig {
  return { ...config, sections: config.sections.map((s) => ({ ...s, items: fn(s.items, s) })) }
}

export function useNova(): { config: NovaConfig | null; error: string | null; actions: NovaActions } {
  const [config, setConfig] = useState<NovaConfig | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Latest config for actions; updated wherever config is set (never during render).
  const configRef = useRef<NovaConfig | null>(null)

  useEffect(() => {
    window.api
      .getConfig()
      .then((c) => {
        configRef.current = c
        setConfig(c)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  /** Applies a change and persists it. */
  const commit = useCallback((fn: (c: NovaConfig) => NovaConfig) => {
    const prev = configRef.current
    if (!prev) return
    const next = fn(prev)
    if (next === prev) return
    configRef.current = next
    setConfig(next)
    window.api.saveConfig(next).catch((e: Error) => setError(`Couldn’t save: ${e.message}`))
  }, [])

  // Stable across renders: everything goes through commit(), which reads the latest config from a ref.
  const actions = useMemo<NovaActions>(() => ({
    addItems: (sectionId, items) =>
      commit((c) => mapItems(c, (list, s) => (s.id === sectionId ? [...list, ...items] : list))),

    updateItem: (id, patch) =>
      commit((c) => mapItems(c, (list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)))),

    patchItems: (patches) =>
      commit((c) => mapItems(c, (list) => list.map((i) => (patches[i.id] ? { ...i, ...patches[i.id] } : i)))),

    attachGameArt: (library) =>
      commit((c) => {
        const byKey = new Map(library.map((g) => [g.key, g]))
        let changed = false
        const next = mapItems(c, (list) =>
          list.map((i) => {
            // cover === '' means the user removed it on purpose; hero means art is already attached.
            if (i.cover !== undefined || i.hero) return i
            const key = gameKey(i.target)
            const g = key ? byKey.get(key) : undefined
            if (!g || (!g.cover && !g.hero)) return i
            changed = true
            return { ...i, cover: g.cover, hero: g.hero, logo: g.logo, source: i.source ?? g.source }
          })
        )
        return changed ? next : c
      }),

    removeItem: (id) => {
      const c = configRef.current
      if (!c) return null
      for (const s of c.sections) {
        const index = s.items.findIndex((i) => i.id === id)
        if (index >= 0) {
          const item = s.items[index]
          commit((cfg) => mapItems(cfg, (list) => list.filter((i) => i.id !== id)))
          return { item, sectionId: s.id, index }
        }
      }
      return null
    },

    restoreItem: (sectionId, index, item) =>
      commit((c) =>
        mapItems(c, (list, s) => (s.id === sectionId ? [...list.slice(0, index), item, ...list.slice(index)] : list))
      ),

    setSections: (sections) => commit((c) => ({ ...c, sections })),

    addSection: (title, layout) => {
      const id = newId()
      commit((c) => ({ ...c, sections: [...c.sections, { id, title, layout, items: [] }] }))
      return id
    },

    updateSection: (id, patch) =>
      commit((c) => ({ ...c, sections: c.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) })),

    moveSection: (id, delta) =>
      commit((c) => {
        const i = c.sections.findIndex((s) => s.id === id)
        const j = i + delta
        if (i < 0 || j < 0 || j >= c.sections.length) return c
        const sections = [...c.sections]
        ;[sections[i], sections[j]] = [sections[j], sections[i]]
        return { ...c, sections }
      }),

    removeSection: (id) => commit((c) => ({ ...c, sections: c.sections.filter((s) => s.id !== id) })),

    updateSettings: (patch) => commit((c) => ({ ...c, settings: { ...c.settings, ...patch } }))
  }), [commit])

  return { config, error, actions }
}
