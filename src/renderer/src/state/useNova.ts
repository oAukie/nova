// The renderer owns the layout state; every change is saved to disk through window.api.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  BacklogStatus,
  GameEvent,
  LaunchItem,
  LibraryGame,
  NovaConfig,
  Page,
  ProfileMeta,
  Section,
  Settings
} from '@shared/types'
import { libraryKeyOf } from '@shared/games'
import { nudgeBlock, pagesOf, placeBlock, placeSwitchedOn, withPages } from '@shared/layout'
import { withActiveProfile } from '@shared/profiles'
import { insertTile, mapTiles, removeTile, type TilePlace } from '@shared/stacks'
import { LEFT_OFF_MAX } from '@shared/types'

export const newId = (): string => crypto.randomUUID()

export interface NovaActions {
  addItems(sectionId: string, items: LaunchItem[]): void
  updateItem(id: string, patch: Partial<LaunchItem>): void
  /** A tile was opened (here, from the dock, the Quick bar or its shortcut): count it for Jump back in. */
  recordLaunch(id: string, newTarget?: string): void
  /** Several item updates in one save. */
  patchItems(patches: Record<string, Partial<LaunchItem>>): void
  /** Fills in cover art for pinned Steam/Epic games that don't have any yet. */
  attachGameArt(library: LibraryGame[]): void
  updateSettings(patch: Partial<Settings>): void
  /** Removes a tile (inside a stack too) and returns where it was (for Undo). */
  removeItem(id: string): { item: LaunchItem; place: TilePlace } | null
  restoreItem(place: TilePlace, item: LaunchItem): void
  /** Applies a layout change from src/shared/stacks.ts (merge, unstack, move out, …) to the current sections. */
  changeSections(fn: (sections: Section[]) => Section[]): void
  /** Replace all sections at once (used by drag-and-drop). */
  setSections(sections: Section[]): void
  /** Adds a section (on the given page's first wide column; else wherever cleanPages puts it) and returns its id. */
  addSection(title: string, layout: Section['layout'], pageId?: string): string
  updateSection(id: string, patch: Partial<Pick<Section, 'title' | 'layout'>>): void
  /** One place up or down in its column (3.0). */
  moveSection(id: string, delta: -1 | 1): void
  /** The active profile's pages (3.0; shared/layout.ts). */
  setPages(pages: Page[]): void
  removeSection(id: string): void
  /** Profiles. Switching goes through main (it swaps the layouts and pushes the new config back). */
  switchProfile(id: string): void
  /** Adds a profile (empty, or a copy of the current layout) and returns its id. */
  addProfile(name: string, copyCurrent: boolean): string
  updateProfile(
    id: string,
    patch: Partial<Pick<ProfileMeta, 'name' | 'glyph' | 'accent' | 'look' | 'workMode' | 'schedule'>>
  ): void
  /** Removes a profile; removing the active one switches to the first other profile. Never removes the last one. */
  removeProfile(id: string): void
  /** Game events: adds a new one, or replaces the one with the same id. */
  saveEvent(event: GameEvent): void
  /** Removes an event and returns where it was (for Undo). */
  removeEvent(id: string): { event: GameEvent; index: number } | null
  restoreEvent(index: number, event: GameEvent): void
  /** Backlog tag of a library game (gameKey); null clears it. */
  setGameStatus(key: string, status: BacklogStatus | null): void
  /** "Where I left off" line of a library game (gameKey); empty or null clears it. */
  setLeftOff(key: string, text: string | null): void
}

/** A copy of a layout with fresh ids (tile ids must stay unique across profiles). */
function cloneSections(sections: Section[], ids?: Map<string, string>): Section[] {
  return sections.map((s) => ({
    ...s,
    id: ids ? ids.set(s.id, newId()).get(s.id)! : newId(),
    items: s.items.map((i) => ({
      ...i,
      id: newId(),
      ...(i.items ? { items: i.items.map((k) => ({ ...k, id: newId() })) } : {})
    }))
  }))
}

const starterSections = (): Section[] => [
  { id: newId(), title: 'Apps', layout: 'tiles', items: [] },
  { id: newId(), title: 'Games', layout: 'covers', items: [] }
]

function mapItems(
  config: NovaConfig,
  fn: (items: LaunchItem[], section: Section) => LaunchItem[]
): NovaConfig {
  return { ...config, sections: config.sections.map((s) => ({ ...s, items: fn(s.items, s) })) }
}

/** Maps every tile of the current layout, the tiles inside stacks too. */
const mapEvery = (config: NovaConfig, fn: (i: LaunchItem) => LaunchItem): NovaConfig =>
  mapItems(config, (list) => mapTiles(list, fn))

export function useNova(): {
  config: NovaConfig | null
  error: string | null
  actions: NovaActions
} {
  const [config, setConfig] = useState<NovaConfig | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Latest config for actions; updated wherever config is set (never during render).
  const configRef = useRef<NovaConfig | null>(null)

  useEffect(() => {
    window.api
      .getConfig()
      .then((c) => {
        performance.mark('nova:config') // startup timing (read by scripts over CDP)
        configRef.current = c
        setConfig(c)
      })
      .catch((e: Error) => setError(e.message))
    // Main changed the config itself (profile switched by the tray, a game starting, the dock).
    return window.api.onConfigChanged((c) => {
      configRef.current = c
      setConfig(c)
    })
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
  const actions = useMemo<NovaActions>(
    () => ({
      addItems: (sectionId, items) =>
        commit((c) => mapItems(c, (list, s) => (s.id === sectionId ? [...list, ...items] : list))),

      updateItem: (id, patch) =>
        commit((c) => mapEvery(c, (i) => (i.id === id ? { ...i, ...patch } : i))),

      recordLaunch: (id, newTarget) => {
        const at = Date.now()
        commit((c) =>
          mapEvery(c, (i) =>
            i.id === id
              ? {
                  ...i,
                  launchCount: (i.launchCount ?? 0) + 1,
                  lastLaunchedAt: at,
                  ...(newTarget ? { target: newTarget } : {})
                }
              : i
          )
        )
      },

      patchItems: (patches) =>
        commit((c) => mapEvery(c, (i) => (patches[i.id] ? { ...i, ...patches[i.id] } : i))),

      attachGameArt: (library) =>
        commit((c) => {
          const byKey = new Map(library.map((g) => [g.key, g]))
          let changed = false
          const next = mapEvery(c, (i) => {
            // cover === '' means the user removed it on purpose; hero means art is already attached.
            if (i.cover !== undefined || i.hero) return i
            const key = libraryKeyOf(i.target, library)
            const g = key ? byKey.get(key) : undefined
            if (!g || (!g.cover && !g.hero)) return i
            changed = true
            return {
              ...i,
              cover: g.cover,
              hero: g.hero,
              logo: g.logo,
              source: i.source ?? g.source
            }
          })
          return changed ? next : c
        }),

      removeItem: (id) => {
        const c = configRef.current
        const r = c ? removeTile(c.sections, id) : null
        if (!r) return null
        commit((cfg) => ({ ...cfg, sections: r.sections }))
        return { item: r.item, place: r.place }
      },

      restoreItem: (place, item) =>
        commit((c) => ({ ...c, sections: insertTile(c.sections, place, item) })),

      changeSections: (fn) =>
        commit((c) => {
          const sections = fn(c.sections)
          return sections === c.sections ? c : { ...c, sections }
        }),

      setSections: (sections) => commit((c) => ({ ...c, sections })),

      addSection: (title, layout, pageId) => {
        const id = newId()
        commit((c) => {
          const next = { ...c, sections: [...c.sections, { id, title, layout, items: [] }] }
          return pageId ? withPages(next, placeBlock(pagesOf(next), { type: 'section', id }, pageId)) : next
        })
        return id
      },

      setPages: (pages) => commit((c) => withPages(c, pages)),

      updateSection: (id, patch) =>
        commit((c) => ({
          ...c,
          sections: c.sections.map((s) => (s.id === id ? { ...s, ...patch } : s))
        })),

      moveSection: (id, delta) =>
        commit((c) => withPages(c, nudgeBlock(pagesOf(c), `s:${id}`, delta))),

      removeSection: (id) =>
        commit((c) => ({ ...c, sections: c.sections.filter((s) => s.id !== id) })),

      updateSettings: (patch) =>
        commit((c) => {
          const next = { ...c, settings: { ...c.settings, ...patch } }
          // A widget / shelf switched on while it isn't on any page comes back on the first page (3.0).
          const pages = pagesOf(next)
          const placed = placeSwitchedOn(pages, patch)
          return placed === pages ? next : withPages(next, placed)
        }),

      switchProfile: (id) => {
        window.api.switchProfile(id).catch((e: Error) => setError(e.message))
      },

      addProfile: (name, copyCurrent) => {
        const id = newId().slice(0, 8)
        commit((c) => {
          // A copy keeps the pages too (with the copied sections' new ids); a new profile starts with one page.
          const ids = new Map<string, string>()
          const sections = copyCurrent ? cloneSections(c.sections, ids) : starterSections()
          const pages = copyCurrent
            ? pagesOf(c).map((p) => ({
                ...p,
                columns: p.columns.map((col) => ({
                  ...col,
                  blocks: col.blocks.map((b) =>
                    b.type === 'section' ? { ...b, id: ids.get(b.id) ?? b.id } : b
                  )
                }))
              }))
            : undefined
          return {
            ...c,
            profiles: [
              ...c.profiles,
              { id, name: name.trim() || 'Profile', sections, ...(pages ? { pages } : {}) }
            ]
          }
        })
        return id
      },

      updateProfile: (id, patch) =>
        commit((c) => ({
          ...c,
          profiles: c.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p))
        })),

      removeProfile: (id) =>
        commit((c) => {
          if (c.profiles.length < 2 || !c.profiles.some((p) => p.id === id)) return c
          const base =
            id === c.activeProfile
              ? withActiveProfile(c, c.profiles.find((p) => p.id !== id)!.id)
              : c
          const settings =
            base.settings.gamingProfile === id
              ? { ...base.settings, gamingProfile: '' }
              : base.settings
          return { ...base, settings, profiles: base.profiles.filter((p) => p.id !== id) }
        }),

      saveEvent: (event) =>
        commit((c) => {
          const list = c.events ?? []
          const events = list.some((e) => e.id === event.id)
            ? list.map((e) => (e.id === event.id ? event : e))
            : [...list, event]
          return { ...c, events }
        }),

      removeEvent: (id) => {
        const list = configRef.current?.events ?? []
        const index = list.findIndex((e) => e.id === id)
        if (index < 0) return null
        commit((c) => ({ ...c, events: (c.events ?? []).filter((e) => e.id !== id) }))
        return { event: list[index], index }
      },

      restoreEvent: (index, event) =>
        commit((c) => {
          const list = (c.events ?? []).filter((e) => e.id !== event.id)
          return { ...c, events: [...list.slice(0, index), event, ...list.slice(index)] }
        }),

      setGameStatus: (key, status) => {
        const at = Date.now()
        commit((c) => {
          const games = { ...c.games }
          if (status) games[key] = { ...games[key], status, statusAt: at }
          else if (games[key]) {
            const rest = { ...games[key] }
            delete rest.status
            delete rest.statusAt
            if (Object.keys(rest).length) games[key] = rest
            else delete games[key]
          } else return c
          return { ...c, games }
        })
      },

      setLeftOff: (key, text) => {
        const at = Date.now()
        const clean = (text ?? '').replace(/\s+/g, ' ').trim().slice(0, LEFT_OFF_MAX)
        commit((c) => {
          const games = { ...c.games }
          if (clean) games[key] = { ...games[key], leftOff: { text: clean, at } }
          else if (games[key]?.leftOff) {
            const rest = { ...games[key] }
            delete rest.leftOff
            if (Object.keys(rest).length) games[key] = rest
            else delete games[key]
          } else return c
          return { ...c, games }
        })
      }
    }),
    [commit]
  )

  return { config, error, actions }
}
