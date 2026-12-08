// Pages and columns (3.0). Each profile has 1–PAGES_MAX pages; a page has 1–COLUMNS_MAX columns, wide or narrow; a
// column is a list of blocks (a section, a widget, a games shelf, "Jump back in", a web panel). Pure: shared by main
// (store.ts cleans every saved config with it) and the renderer (the board renders what pagesOf returns).
//
// Rules cleanPages keeps:
// - every section of the profile is placed exactly once (one that's missing goes to the end of page 1's first
//   wide column, so nothing is ever lost);
// - a widget, shelf or "Jump back in" appears at most once per profile; shelves live in wide columns;
// - unknown or broken blocks are dropped; ≤ WEB_PANELS_MAX web panels with http(s) addresses only.
import type {
  Block,
  Column,
  ColumnWidth,
  NovaConfig,
  Page,
  ProfileMeta,
  Section,
  Settings,
  ShelfId,
  WidgetId,
  WidgetSize
} from './types'
import { SHELF_IDS, WIDGET_IDS, withDefaults } from './settings'

export const PAGES_MAX = 8
export const COLUMNS_MAX = 3
export const WEB_PANELS_MAX = 4
export const PAGE_NAME_MAX = 24
export const WEB_NAME_MAX = 40
const ID_MAX = 64

/** One key per block, unique within a profile ("s:<section id>", "w:stats", "h:spotlight", "recent", "web:<id>"). */
export function blockKey(b: Block): string {
  switch (b.type) {
    case 'section':
      return `s:${b.id}`
    case 'widget':
      return `w:${b.id}`
    case 'shelf':
      return `h:${b.id}`
    case 'recent':
      return 'recent'
    case 'web':
      return `web:${b.id}`
  }
}

/** Shelves are wide banners: they only go into wide columns. */
export const fitsColumn = (b: Block, width: ColumnWidth): boolean => b.type !== 'shelf' || width === 'wide'

/** A web panel's address: http(s) only, ≤ 2048 characters. Returns the cleaned URL or null. */
export function cleanWebUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text || text.length > 2048) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}

const isSize = (v: unknown): v is WidgetSize => v === 's' || v === 'm' || v === 'l'
const cleanId = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= ID_MAX ? v : null

/**
 * The layout every profile had before 3.0: a wide column (Jump back in, the sections with the games shelves just
 * before the first covers section) and a narrow one (the widgets in the 2.6 order and sizes).
 */
export function defaultPages(settings: Settings | undefined, sections: Section[]): Page[] {
  const s = withDefaults(settings ?? {})
  const shelves: Block[] = s.shelfOrder.map((id) => ({ type: 'shelf', id }))
  const firstCovers = sections.findIndex((x) => x.layout === 'covers')
  const wide: Block[] = [{ type: 'recent' }]
  sections.forEach((sec, i) => {
    if (i === firstCovers) wide.push(...shelves)
    wide.push({ type: 'section', id: sec.id })
  })
  if (firstCovers < 0) wide.push(...shelves)
  const narrow: Block[] = s.widgetOrder.map((id) => {
    const size = s.widgetSize[id]
    return size && size !== 'm' ? { type: 'widget', id, size } : { type: 'widget', id }
  })
  return [
    {
      id: 'home',
      name: 'Home',
      columns: [
        { id: 'main', width: 'wide', blocks: wide },
        { id: 'side', width: 'narrow', blocks: narrow }
      ]
    }
  ]
}

function cleanBlock(raw: unknown, sectionIds: Set<string>): Block | null {
  if (!raw || typeof raw !== 'object') return null
  const b = raw as Record<string, unknown>
  switch (b.type) {
    case 'section':
      return typeof b.id === 'string' && sectionIds.has(b.id) ? { type: 'section', id: b.id } : null
    case 'widget':
      if (!WIDGET_IDS.includes(b.id as WidgetId)) return null
      return isSize(b.size) && b.size !== 'm'
        ? { type: 'widget', id: b.id as WidgetId, size: b.size }
        : { type: 'widget', id: b.id as WidgetId }
    case 'shelf':
      return SHELF_IDS.includes(b.id as ShelfId) ? { type: 'shelf', id: b.id as ShelfId } : null
    case 'recent':
      return { type: 'recent' }
    case 'web': {
      const id = cleanId(b.id)
      const url = cleanWebUrl(b.url)
      if (!id || !url) return null
      const name =
        (typeof b.name === 'string' ? b.name.trim().slice(0, WEB_NAME_MAX) : '') || new URL(url).hostname
      return isSize(b.size) && b.size !== 'm'
        ? { type: 'web', id, url, name, size: b.size }
        : { type: 'web', id, url, name }
    }
    default:
      return null
  }
}

/** A saved layout made valid against the profile's sections (see the rules at the top). */
export function cleanPages(raw: unknown, sections: Section[], settings?: Settings): Page[] {
  if (!Array.isArray(raw) || raw.length === 0) return defaultPages(settings, sections)
  const sectionIds = new Set(sections.map((s) => s.id))
  const seenBlocks = new Set<string>()
  const pageIds = new Set<string>()
  let webCount = 0
  const pages: Page[] = []
  for (const rawPage of raw.slice(0, PAGES_MAX)) {
    if (!rawPage || typeof rawPage !== 'object') continue
    const p = rawPage as Record<string, unknown>
    let id = cleanId(p.id) ?? `page-${pages.length + 1}`
    while (pageIds.has(id)) id = `${id}-${pages.length + 1}`
    pageIds.add(id)
    const name =
      (typeof p.name === 'string' ? p.name.trim().slice(0, PAGE_NAME_MAX) : '') || `Page ${pages.length + 1}`
    const columns: Column[] = []
    const colIds = new Set<string>()
    const rawCols = Array.isArray(p.columns) ? p.columns.slice(0, COLUMNS_MAX) : []
    for (const rawCol of rawCols) {
      if (!rawCol || typeof rawCol !== 'object') continue
      const c = rawCol as Record<string, unknown>
      let cid = cleanId(c.id) ?? `col-${columns.length + 1}`
      while (colIds.has(cid)) cid = `${cid}-${columns.length + 1}`
      colIds.add(cid)
      const width: ColumnWidth = c.width === 'narrow' ? 'narrow' : 'wide'
      const blocks: Block[] = []
      for (const rawBlock of Array.isArray(c.blocks) ? c.blocks : []) {
        const b = cleanBlock(rawBlock, sectionIds)
        if (!b) continue
        const key = blockKey(b)
        if (seenBlocks.has(key)) continue
        if (b.type === 'web' && webCount >= WEB_PANELS_MAX) continue
        seenBlocks.add(key)
        if (b.type === 'web') webCount++
        blocks.push(b)
      }
      columns.push({ id: cid, width, blocks })
    }
    if (!columns.length) columns.push({ id: 'main', width: 'wide', blocks: [] })
    // A shelf that ended up in a narrow column moves to the page's first wide one (or stays if there is none).
    const wide = columns.find((c) => c.width === 'wide')
    if (wide)
      for (const col of columns) {
        if (col.width === 'wide') continue
        const out = col.blocks.filter((b) => !fitsColumn(b, 'narrow'))
        if (!out.length) continue
        col.blocks = col.blocks.filter((b) => fitsColumn(b, 'narrow'))
        wide.blocks.push(...out)
      }
    pages.push({ id, name, columns })
  }
  if (!pages.length) return defaultPages(settings, sections)
  // Sections nobody placed (new ones, or a hand-edited file) go to the end of page 1's first wide column.
  const missing = sections.filter((s) => !seenBlocks.has(`s:${s.id}`))
  if (missing.length) {
    const first = pages[0]
    const target = first.columns.find((c) => c.width === 'wide') ?? first.columns[0]
    target.blocks.push(...missing.map((s): Block => ({ type: 'section', id: s.id })))
  }
  return pages
}

/** The sections a profile owns (the active one's are the top-level list). */
export function sectionsOfProfile(config: NovaConfig, profile: ProfileMeta): Section[] {
  return profile.id === config.activeProfile ? config.sections : (profile.sections ?? [])
}

/** A profile's pages, cleaned (the active profile when no id is given). */
export function pagesOf(config: NovaConfig, profileId = config.activeProfile): Page[] {
  const profile = config.profiles.find((p) => p.id === profileId)
  if (!profile) return defaultPages(config.settings, config.sections)
  return cleanPages(profile.pages, sectionsOfProfile(config, profile), config.settings)
}

/** The config with the active profile's pages replaced (sections re-ordered to match, for search and lists). */
export function withPages(config: NovaConfig, pages: Page[]): NovaConfig {
  const clean = cleanPages(pages, config.sections, config.settings)
  return {
    ...config,
    sections: inLayoutOrder(config.sections, clean),
    profiles: config.profiles.map((p) => (p.id === config.activeProfile ? { ...p, pages: clean } : p))
  }
}

/** Sections sorted by where they sit in the layout (page, column, block). Returns the same array when unchanged. */
export function inLayoutOrder(sections: Section[], pages: Page[]): Section[] {
  const rank = new Map<string, number>()
  let n = 0
  for (const p of pages)
    for (const c of p.columns) for (const b of c.blocks) if (b.type === 'section') rank.set(b.id, n++)
  const sorted = [...sections].sort((a, b) => (rank.get(a.id) ?? n) - (rank.get(b.id) ?? n))
  return sorted.every((s, i) => s === sections[i]) ? sections : sorted
}

/** Every block key placed in these pages. */
export function placedKeys(pages: Page[]): Set<string> {
  const keys = new Set<string>()
  for (const p of pages) for (const c of p.columns) for (const b of c.blocks) keys.add(blockKey(b))
  return keys
}

/** Where a block is: page, column and index. */
export function locateBlock(
  pages: Page[],
  key: string
): { page: number; column: number; index: number } | null {
  for (let pi = 0; pi < pages.length; pi++)
    for (let ci = 0; ci < pages[pi].columns.length; ci++) {
      const index = pages[pi].columns[ci].blocks.findIndex((b) => blockKey(b) === key)
      if (index >= 0) return { page: pi, column: ci, index }
    }
  return null
}

/** The page a section is on (its id), or null. */
export function pageOfSection(pages: Page[], sectionId: string): string | null {
  const at = locateBlock(pages, `s:${sectionId}`)
  return at ? pages[at.page].id : null
}

const mapColumns = (pages: Page[], fn: (c: Column, page: Page) => Column): Page[] =>
  pages.map((p) => ({ ...p, columns: p.columns.map((c) => fn(c, p)) }))

/** Takes a block out (it goes back to the "Add a widget" tray; a section can't be taken out, only moved). */
export function removeBlock(pages: Page[], key: string): Page[] {
  return mapColumns(pages, (c) => ({ ...c, blocks: c.blocks.filter((b) => blockKey(b) !== key) }))
}

/**
 * Moves (or inserts) a block to a column at an index (clamped). A shelf asked into a narrow column goes to the end
 * of that page's first wide column instead, if it has one.
 */
export function placeBlock(
  pages: Page[],
  block: Block,
  pageId: string,
  columnId?: string,
  index?: number
): Page[] {
  const key = blockKey(block)
  const without = removeBlock(pages, key)
  const page = without.find((p) => p.id === pageId) ?? without[0]
  if (!page) return pages
  let col = page.columns.find((c) => c.id === columnId)
  if (!col)
    col =
      block.type === 'widget' || block.type === 'web'
        ? ([...page.columns].reverse().find((c) => c.width === 'narrow') ?? page.columns[page.columns.length - 1])
        : (page.columns.find((c) => c.width === 'wide') ?? page.columns[0])
  if (!fitsColumn(block, col.width)) {
    const wide = page.columns.find((c) => c.width === 'wide')
    if (!wide) return pages
    col = wide
    index = undefined
  }
  const target = col
  const at = Math.max(0, Math.min(index ?? target.blocks.length, target.blocks.length))
  return without.map((p) =>
    p.id !== page.id
      ? p
      : {
          ...p,
          columns: p.columns.map((c) =>
            c.id !== target.id ? c : { ...c, blocks: [...c.blocks.slice(0, at), block, ...c.blocks.slice(at)] }
          )
        }
  )
}

/** Moves a block one place up or down inside its column. */
export function nudgeBlock(pages: Page[], key: string, delta: -1 | 1): Page[] {
  const at = locateBlock(pages, key)
  if (!at) return pages
  const blocks = pages[at.page].columns[at.column].blocks
  const to = at.index + delta
  if (to < 0 || to >= blocks.length) return pages
  const next = [...blocks]
  ;[next[at.index], next[to]] = [next[to], next[at.index]]
  return pages.map((p, pi) =>
    pi !== at.page ? p : { ...p, columns: p.columns.map((c, ci) => (ci !== at.column ? c : { ...c, blocks: next })) }
  )
}

/** Updates one block in place (a widget's size, a web panel's name). */
export function updateBlock(pages: Page[], key: string, fn: (b: Block) => Block): Page[] {
  return mapColumns(pages, (c) => ({
    ...c,
    blocks: c.blocks.map((b) => (blockKey(b) === key ? fn(b) : b))
  }))
}

/** A new page (a wide and a narrow column, both empty) after the others. */
export function addPage(pages: Page[], id: string, name: string): Page[] {
  if (pages.length >= PAGES_MAX) return pages
  const title = name.trim().slice(0, PAGE_NAME_MAX) || `Page ${pages.length + 1}`
  return [
    ...pages,
    {
      id,
      name: title,
      columns: [
        { id: `${id}-main`, width: 'wide', blocks: [] },
        { id: `${id}-side`, width: 'narrow', blocks: [] }
      ]
    }
  ]
}

export function renamePage(pages: Page[], id: string, name: string): Page[] {
  const title = name.trim().slice(0, PAGE_NAME_MAX)
  return title ? pages.map((p) => (p.id === id ? { ...p, name: title } : p)) : pages
}

export function movePage(pages: Page[], id: string, delta: -1 | 1): Page[] {
  const i = pages.findIndex((p) => p.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= pages.length) return pages
  const next = [...pages]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

/** Deletes a page; its blocks move to the page before it (the next one for the first page). The last page stays. */
export function removePage(pages: Page[], id: string): Page[] {
  const i = pages.findIndex((p) => p.id === id)
  if (i < 0 || pages.length < 2) return pages
  const gone = pages[i]
  const rest = pages.filter((p) => p.id !== id)
  const heir = rest[Math.max(0, i - 1)]
  let out = rest
  // Widgets and web panels go to its last narrow column, everything else to its first wide one (placeBlock).
  for (const col of gone.columns) for (const b of col.blocks) out = placeBlock(out, b, heir.id)
  return out
}

/** Adds a column (≤ COLUMNS_MAX) at the end of a page. */
export function addColumn(pages: Page[], pageId: string, id: string, width: ColumnWidth): Page[] {
  return pages.map((p) =>
    p.id !== pageId || p.columns.length >= COLUMNS_MAX
      ? p
      : { ...p, columns: [...p.columns, { id, width, blocks: [] }] }
  )
}

/** Removes a column; its blocks join the column before it (or after it, for the first). A page keeps one column. */
export function removeColumn(pages: Page[], pageId: string, columnId: string): Page[] {
  const page = pages.find((p) => p.id === pageId)
  if (!page || page.columns.length < 2) return pages
  const i = page.columns.findIndex((c) => c.id === columnId)
  if (i < 0) return pages
  const gone = page.columns[i]
  const columns = page.columns.filter((c) => c.id !== columnId)
  const heir = columns[Math.max(0, i - 1)]
  let out = pages.map((p) => (p.id === pageId ? { ...p, columns } : p))
  for (const b of gone.blocks) out = placeBlock(out, b, pageId, heir.id)
  return out
}

/** Switches a column between wide and narrow (shelves in it move to a wide column when it turns narrow). */
export function setColumnWidth(pages: Page[], pageId: string, columnId: string, width: ColumnWidth): Page[] {
  let out = pages.map((p) =>
    p.id !== pageId ? p : { ...p, columns: p.columns.map((c) => (c.id === columnId ? { ...c, width } : c)) }
  )
  if (width === 'narrow') {
    const col = out.find((p) => p.id === pageId)?.columns.find((c) => c.id === columnId)
    for (const b of col?.blocks.filter((x) => !fitsColumn(x, 'narrow')) ?? [])
      out = placeBlock(out, b, pageId)
  }
  return out
}

/** Each widget's feature switch (Settings → Widgets). A widget is drawn when it's placed AND its switch is on. */
export const WIDGET_SWITCH: Record<WidgetId, keyof Settings> = {
  stats: 'showStats',
  timer: 'showTimer',
  events: 'showEvents',
  screenTime: 'showScreenTime',
  captures: 'showCaptures',
  notes: 'showNotes',
  timeline: 'showTimeline',
  habits: 'showHabits',
  dailies: 'showDailies'
}
/** The switches behind each games shelf (the week / Rewind shelf has two). */
export const SHELF_SWITCHES: Record<ShelfId, (keyof Settings)[]> = {
  period: ['showWeekly', 'showRewind'],
  recap: ['showRecap'],
  spotlight: ['showSpotlight'],
  upNext: ['showUpNext'],
  almost: ['showAchievements']
}

/**
 * After a settings change: anything just switched on (a widget, a shelf, Jump back in) that isn't on any of the
 * profile's pages comes back, on the first page. Returns the same array when nothing had to move.
 */
export function placeSwitchedOn(pages: Page[], patch: Partial<Settings>): Page[] {
  let out = pages
  for (const id of WIDGET_IDS) if (patch[WIDGET_SWITCH[id]] === true) out = ensureWidget(out, id)
  for (const id of SHELF_IDS)
    if (SHELF_SWITCHES[id].some((k) => patch[k] === true)) out = ensureShelf(out, id)
  if (patch.showRecent === true && !placedKeys(out).has('recent')) {
    const page = out[0]
    const wide = page?.columns.find((c) => c.width === 'wide') ?? page?.columns[0]
    if (page && wide) out = placeBlock(out, { type: 'recent' }, page.id, wide.id, 0)
  }
  return out
}

/** Puts a widget on the given page (its last narrow column) if the profile doesn't show it anywhere yet. */
export function ensureWidget(pages: Page[], id: WidgetId, pageId?: string): Page[] {
  if (placedKeys(pages).has(`w:${id}`)) return pages
  return placeBlock(pages, { type: 'widget', id }, pageId ?? pages[0]?.id ?? '')
}

/** Same for a games shelf (the first wide column of the page, at the top). */
export function ensureShelf(pages: Page[], id: ShelfId, pageId?: string): Page[] {
  if (placedKeys(pages).has(`h:${id}`)) return pages
  const page = pages.find((p) => p.id === pageId) ?? pages[0]
  if (!page) return pages
  const wide = page.columns.find((c) => c.width === 'wide')
  return wide ? placeBlock(pages, { type: 'shelf', id }, page.id, wide.id, 0) : pages
}
