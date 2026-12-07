// Stacks (2.6): one tile that holds other tiles; clicking it opens a small popover with them. The tiles inside are
// real tiles (same ids, launch counts, shortcuts, dock and event references), so code that looks tiles up must see
// them too: allItems() in profiles.ts includes them. A stack holds 1-STACK_MAX tiles and never another stack.
// Pure helpers shared by main and the renderer.
import type { LaunchItem, Section } from './types'

export const STACK_MAX = 24

/** The tiles a list really holds: each stack is replaced by its tiles. */
export function openTiles(items: LaunchItem[]): LaunchItem[] {
  return items.flatMap((i) => (i.kind === 'stack' ? (i.items ?? []) : [i]))
}

/** Every tile of a list, each stack followed by its tiles. */
export function withChildren(items: LaunchItem[]): LaunchItem[] {
  return items.flatMap((i) => (i.kind === 'stack' ? [i, ...(i.items ?? [])] : [i]))
}

/** Maps every tile, the tiles inside stacks too (a stack is passed to fn after its tiles). Unchanged = same object. */
export function mapTiles(items: LaunchItem[], fn: (i: LaunchItem) => LaunchItem): LaunchItem[] {
  return items.map((i) => {
    if (i.kind !== 'stack' || !i.items) return fn(i)
    const kids = i.items.map(fn)
    return fn(kids.every((k, n) => k === i.items![n]) ? i : { ...i, items: kids })
  })
}

/** A name for a new stack from what it holds. */
export function stackName(items: LaunchItem[]): string {
  const kinds = new Set(items.map((i) => i.kind))
  if (kinds.size === 1) {
    const [k] = [...kinds]
    if (k === 'game') return 'Games'
    if (k === 'web') return 'Sites'
    if (k === 'path') return 'Folders'
    if (k === 'app') return 'Apps'
  }
  return 'Stack'
}

export function makeStack(id: string, items: LaunchItem[], name?: string): LaunchItem {
  return {
    id,
    kind: 'stack',
    name: name ?? stackName(items),
    target: '',
    items: items.slice(0, STACK_MAX)
  }
}

export interface TileSpot {
  item: LaunchItem
  sectionId: string
  /** Index in the section (of the stack, when the tile is inside one). */
  index: number
  /** Set when the tile is inside a stack. */
  stack?: LaunchItem
  stackIndex?: number
}

/** Where a tile is: its section and index, and the stack holding it (if any). */
export function locateTile(sections: Section[], id: string): TileSpot | null {
  for (const s of sections) {
    for (let index = 0; index < s.items.length; index++) {
      const i = s.items[index]
      if (i.id === id) return { item: i, sectionId: s.id, index }
      if (i.kind !== 'stack' || !i.items) continue
      const stackIndex = i.items.findIndex((k) => k.id === id)
      if (stackIndex >= 0)
        return { item: i.items[stackIndex], sectionId: s.id, index, stack: i, stackIndex }
    }
  }
  return null
}

/** The stack holding a tile, if it's in one. */
export function stackOf(sections: Section[], id: string): LaunchItem | undefined {
  return locateTile(sections, id)?.stack
}

/** Where a removed tile was, so Undo can put it back. */
export interface TilePlace {
  sectionId: string
  index: number
  /** In this stack, at `index` of its tiles. */
  stackId?: string
}

const withSection = (
  sections: Section[],
  id: string,
  fn: (items: LaunchItem[]) => LaunchItem[]
): Section[] => sections.map((s) => (s.id === id ? { ...s, items: fn(s.items) } : s))

/**
 * Takes a tile out of the layout. A stack left empty goes too; then `item` is that stack (still holding the tile),
 * so putting it back restores both.
 */
export function removeTile(
  sections: Section[],
  id: string
): { sections: Section[]; item: LaunchItem; place: TilePlace } | null {
  const at = locateTile(sections, id)
  if (!at) return null
  if (!at.stack || at.stackIndex === undefined || (at.stack.items?.length ?? 0) <= 1) {
    const item = at.stack ?? at.item
    return {
      sections: withSection(sections, at.sectionId, (list) => list.filter((i) => i.id !== item.id)),
      item,
      place: { sectionId: at.sectionId, index: at.index }
    }
  }
  const stack = at.stack
  const kids = (stack.items ?? []).filter((k) => k.id !== id)
  return {
    sections: withSection(sections, at.sectionId, (list) =>
      list.map((i) => (i.id === stack.id ? { ...i, items: kids } : i))
    ),
    item: at.item,
    place: { sectionId: at.sectionId, index: at.stackIndex, stackId: stack.id }
  }
}

/** Puts a tile (back) at a place. A stack that's gone or full takes it next to it instead; a lost section, the end. */
export function insertTile(sections: Section[], place: TilePlace, item: LaunchItem): Section[] {
  if (place.stackId && item.kind !== 'stack') {
    const at = locateTile(sections, place.stackId)
    if (at && !at.stack && at.item.kind === 'stack') {
      const kids = at.item.items ?? []
      if (kids.length < STACK_MAX) {
        const next = [...kids.slice(0, place.index), item, ...kids.slice(place.index)]
        return withSection(sections, at.sectionId, (list) =>
          list.map((i) => (i.id === place.stackId ? { ...i, items: next } : i))
        )
      }
      return insertTile(sections, { sectionId: at.sectionId, index: at.index + 1 }, item)
    }
  }
  if (!sections.some((s) => s.id === place.sectionId)) {
    if (!sections.length) return sections
    return withSection(sections, sections[0].id, (list) => [...list, item])
  }
  return withSection(sections, place.sectionId, (list) => [
    ...list.slice(0, place.index),
    item,
    ...list.slice(place.index)
  ])
}

/**
 * Drops tile `dragId` onto tile `targetId`: into it when it's a stack, else both become a new stack where the target
 * was. Stacks never go inside stacks; a full stack refuses (returns the same sections).
 */
export function mergeTiles(
  sections: Section[],
  dragId: string,
  targetId: string,
  newStackId: string
): Section[] {
  if (dragId === targetId) return sections
  const drag = locateTile(sections, dragId)
  const target = locateTile(sections, targetId)
  if (!drag || !target || drag.item.kind === 'stack' || target.stack) return sections
  if (target.item.kind === 'stack' && (target.item.items?.length ?? 0) >= STACK_MAX) return sections
  if (target.item.kind === 'stack' && drag.stack?.id === target.item.id) return sections
  const removed = removeTile(sections, dragId)
  if (!removed) return sections
  const after = removed.sections
  const t = locateTile(after, targetId)
  if (!t) return sections
  if (t.item.kind === 'stack') {
    const kids = [...(t.item.items ?? []), drag.item]
    return withSection(after, t.sectionId, (list) =>
      list.map((i) => (i.id === targetId ? { ...i, items: kids } : i))
    )
  }
  const stack = makeStack(newStackId, [t.item, drag.item])
  return withSection(after, t.sectionId, (list) => list.map((i) => (i.id === targetId ? stack : i)))
}

/** Moves a tile into a stack (the "Add to stack" menu). */
export function addToStack(sections: Section[], tileId: string, stackId: string): Section[] {
  if (locateTile(sections, stackId)?.item.kind !== 'stack') return sections
  return mergeTiles(sections, tileId, stackId, stackId)
}

/** Turns a tile into a new one-tile stack in its place. */
export function stackAlone(sections: Section[], tileId: string, newStackId: string): Section[] {
  const at = locateTile(sections, tileId)
  if (!at || at.stack || at.item.kind === 'stack') return sections
  const stack = makeStack(newStackId, [at.item])
  return withSection(sections, at.sectionId, (list) =>
    list.map((i) => (i.id === tileId ? stack : i))
  )
}

/** Breaks a stack up: its tiles take its place in the section. */
export function unstack(sections: Section[], stackId: string): Section[] {
  const at = locateTile(sections, stackId)
  if (!at || at.stack || at.item.kind !== 'stack') return sections
  const kids = at.item.items ?? []
  return withSection(sections, at.sectionId, (list) =>
    list.flatMap((i) => (i.id === stackId ? kids : [i]))
  )
}

/** Takes a tile out of its stack and puts it right after the stack (in the stack's place if it was the last one). */
export function moveOutOfStack(sections: Section[], tileId: string): Section[] {
  const at = locateTile(sections, tileId)
  if (!at?.stack) return sections
  const stack = at.stack
  const kids = (stack.items ?? []).filter((k) => k.id !== tileId)
  return withSection(sections, at.sectionId, (list) =>
    list.flatMap((i) =>
      i.id !== stack.id ? [i] : kids.length ? [{ ...i, items: kids }, at.item] : [at.item]
    )
  )
}

/** Reorders a stack's tiles (the stack editor). Ids not in the stack are ignored; missing ones keep their order. */
export function reorderStack(sections: Section[], stackId: string, ids: string[]): Section[] {
  const at = locateTile(sections, stackId)
  if (!at || at.item.kind !== 'stack') return sections
  const kids = at.item.items ?? []
  const byId = new Map(kids.map((k) => [k.id, k]))
  const ordered = ids.map((id) => byId.get(id)).filter((k): k is LaunchItem => !!k)
  const rest = kids.filter((k) => !ids.includes(k.id))
  const next = [...ordered, ...rest]
  return withSection(sections, at.sectionId, (list) =>
    list.map((i) => (i.id === stackId ? { ...i, items: next } : i))
  )
}

/**
 * Undo for unstack / move out: takes the stack's tiles from wherever they are now and puts the stack (as it was)
 * back at its place.
 */
export function restoreStack(sections: Section[], place: TilePlace, stack: LaunchItem): Section[] {
  const ids = new Set([stack.id, ...(stack.items ?? []).map((k) => k.id)])
  const without = sections.map((s) => ({
    ...s,
    items: s.items.flatMap((i): LaunchItem[] => {
      if (ids.has(i.id)) return []
      if (i.kind !== 'stack' || !i.items?.some((k) => ids.has(k.id))) return [i]
      const kids = i.items.filter((k) => !ids.has(k.id))
      return kids.length ? [{ ...i, items: kids }] : []
    })
  }))
  return insertTile(without, place, stack)
}

/** Tile id → the name of the stack it's in (search shows "in <stack>"). */
export function stackNames(sections: Section[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const s of sections)
    for (const i of s.items)
      if (i.kind === 'stack') for (const k of i.items ?? []) out.set(k.id, i.name)
  return out
}
