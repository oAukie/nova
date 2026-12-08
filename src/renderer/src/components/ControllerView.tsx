// The controller view (3.0): a TV-style screen over the hub for the couch. Rows of big cards (lib/controller.ts), the
// focused game's art behind them, and what Nova knows about it (hours, last played, where you left off,
// achievements, dailies, updates). A opens, X the game page, Y searches with an on-screen keyboard, Menu has more,
// LB / RB jump between rows, B and View close it. A lazy chunk (lib/dialogs loadController).
//
// The keyboard works too (arrows, Enter, Esc; typing starts a search). Opened with a controller button, moving the
// mouse goes back to the hub. A dialog over it (the game page, a notebook) gets the controller instead: B closes it,
// the D-pad moves between its buttons, A presses one.
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Delete, Gamepad2, Menu as MenuIcon, Search, X } from 'lucide-react'
import type {
  BacklogStatus,
  GameMeta,
  LaunchItem,
  LibraryGame,
  Section,
  StartApp
} from '@shared/types'
import { downloadLabel, libraryKeyOf } from '@shared/games'
import { tileBookKey } from '@shared/gamebook'
import { isDistraction } from '@shared/workMode'
import {
  clampCol,
  controllerRows,
  type PadCard,
  type PadInput,
  type PadRow
} from '../lib/controller'
import { filterSections, findOnPc } from '../lib/search'
import { BACKLOG } from '../lib/library'
import { iconUrl } from '../lib/visuals'
import { usePad, type PadButton } from '../state/gamepad'
import { GameStatsContext, LibraryContext, statsLine } from '../state/board'
import { useDailyStatus } from '../state/gamebook'
import { CoverArt } from './CoverArt'
import { ItemIcon } from './ItemIcon'

export interface ControllerViewProps {
  open: boolean
  /** Opened with a controller button: moving the mouse then goes back to the hub. */
  viaPad: boolean
  /** NOVA_FAKE_PAD (dev): window.__novaPad instead of a real controller. */
  fake: boolean
  /** A dialog is open over the view (it gets the controller). */
  covered: boolean
  work: boolean
  sections: Section[]
  library: LibraryGame[]
  running: Set<string>
  meta: Record<string, GameMeta> | undefined
  habits?: PadInput['habits']
  onClose: () => void
  onLaunch: (item: LaunchItem) => void
  onGamePage: (key: string) => void
  onStatus: (key: string, status: BacklogStatus | null) => void
  onBook: (key: string, name: string) => void
}

/** The on-screen keyboard: 10 keys a row, then space and delete. */
const KEYS = [...'abcdefghijklmnopqrstuvwxyz0123456789', ' ', '⌫']
const KEY_COLS = 10
const SEARCH_MAX = 14
/** Moving the mouse this far (CSS px) after the last controller press leaves the view. */
const MOUSE_LEAVE_PX = 24
const MOUSE_GRACE_MS = 600

type Mode = 'rows' | 'search' | 'menu'
interface MenuEntry {
  label: string
  run: () => void
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** The controller drives a dialog that's open over the view: B = Esc, the D-pad moves focus, A presses. */
function dialogPress(b: PadButton): void {
  const active =
    document.activeElement instanceof HTMLElement ? document.activeElement : document.body
  if (b === 'b' || b === 'view') {
    active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    return
  }
  const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter(
    (d) => !d.closest('.pad-view') && d.getClientRects().length > 0
  )
  const top = dialogs.at(-1)
  if (!top) return
  const items = [...top.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.getClientRects().length > 0
  )
  if (!items.length) return
  const i = items.indexOf(active)
  if (b === 'a') {
    if (i >= 0) active.click()
    else items[0].focus()
    return
  }
  const step = b === 'down' || b === 'right' ? 1 : b === 'up' || b === 'left' ? -1 : 0
  if (step) items[i < 0 ? 0 : (i + step + items.length) % items.length].focus()
}

const PadCardView = memo(function PadCardView({
  card,
  focused,
  running,
  onPick
}: {
  card: PadCard
  focused: boolean
  running: boolean
  onPick: (id: string) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      tabIndex={-1}
      data-pad-card={card.id}
      className={`pad-card ${card.tall ? 'is-tall' : 'is-square'} ${focused ? 'is-focused' : ''}`}
      onClick={() => onPick(card.id)}
      aria-label={card.item.name}
    >
      {card.tall ? (
        <span className="pad-cover">
          <CoverArt item={card.item} />
        </span>
      ) : (
        <span className="pad-tile">
          <ItemIcon item={card.item} size={64} />
          <span className="pad-tile-name">{card.item.name}</span>
        </span>
      )}
      {running && <span className="pad-live" aria-label="Running" />}
    </button>
  )
})

const PadRowView = memo(function PadRowView({
  row,
  focusedId,
  running,
  onPick
}: {
  row: PadRow
  focusedId: string | null
  running: Set<string>
  onPick: (id: string) => void
}): React.JSX.Element {
  return (
    <section className={`pad-row ${focusedId ? 'is-current' : ''}`} data-pad-row={row.id}>
      <h2 className="pad-row-title">{row.title}</h2>
      <div className="pad-strip">
        {row.cards.map((c) => (
          <PadCardView
            key={c.id}
            card={c}
            focused={c.id === focusedId}
            running={running.has(c.item.id)}
            onPick={onPick}
          />
        ))}
      </div>
    </section>
  )
})

function Hint({
  b,
  label,
  onPress
}: {
  b: PadButton
  label: string
  onPress: (b: PadButton) => void
}): React.JSX.Element {
  const glyph =
    b === 'menu' ? (
      <MenuIcon size={12} strokeWidth={2.4} />
    ) : b === 'view' ? (
      <X size={12} strokeWidth={2.6} />
    ) : (
      b.toUpperCase()
    )
  return (
    <button type="button" tabIndex={-1} className="pad-hint" onClick={() => onPress(b)}>
      <span className={`pad-glyph is-${b}`}>{glyph}</span>
      {label}
    </button>
  )
}

export function ControllerView(props: ControllerViewProps): React.JSX.Element {
  const { open, viaPad, fake, covered, work, sections, library, running, meta, habits, onClose } =
    props
  const { onLaunch, onGamePage, onStatus, onBook } = props
  const reduce = useReducedMotion()
  const stats = useContext(GameStatsContext)
  const { downloads } = useContext(LibraryContext)

  const rows = useMemo(
    () => (open ? controllerRows({ sections, library, running, meta, habits }) : []),
    [open, sections, library, running, meta, habits]
  )

  // Where focus is: a row (by id, so rows that come and go don't move it) and the column in each row.
  const [row, setRow] = useState<string | null>(null)
  const [cols, setCols] = useState<Record<string, number>>({})
  const [mode, setMode] = useState<Mode>('rows')
  const [menuAt, setMenuAt] = useState(0)
  const [search, setSearch] = useState({
    q: '',
    zone: 'keys' as 'keys' | 'results',
    key: 0,
    result: 0
  })
  const [padActive, setPadActive] = useState(viaPad)
  const [pcApps, setPcApps] = useState<StartApp[] | null>(null)
  const [art, setArt] = useState<Record<string, { hero?: string; logo?: string } | null>>({})

  // Each open starts fresh (the component stays mounted for its exit animation).
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setRow(null)
      setCols({})
      setMode('rows')
      setSearch({ q: '', zone: 'keys', key: 0, result: 0 })
      setPadActive(viaPad)
    }
  }

  const rowIndex = Math.max(
    0,
    rows.findIndex((r) => r.id === row)
  )
  const current = rows[rowIndex]
  const col = clampCol(cols[current?.id ?? ''] ?? 0, current)
  const card = current?.cards[col] ?? null

  // Search: pinned tiles first (stacks opened up), then apps and games on this PC; Work Mode's rules apply.
  const results = useMemo((): PadCard[] => {
    const q = search.q.trim()
    if (mode !== 'search' || !q) return []
    const pinned = filterSections(sections, q).flatMap((s) => s.items)
    const found = findOnPc(q, sections, pcApps ?? [], work ? [] : library, 8).filter(
      (i) => !work || !isDistraction(i)
    )
    const seen = new Set<string>()
    const out: PadCard[] = []
    for (const item of [...pinned, ...found]) {
      if (item.kind === 'stack' || seen.has(item.id) || out.length >= SEARCH_MAX) continue
      seen.add(item.id)
      const key = libraryKeyOf(item.target, library)
      out.push({ id: `search:${item.id}`, item, key, tall: item.kind === 'game' || !!key })
    }
    return out
  }, [mode, search.q, sections, pcApps, work, library])
  const resultAt = Math.max(0, Math.min(search.result, results.length - 1))
  const focusedCard =
    mode === 'search' ? (search.zone === 'results' ? (results[resultAt] ?? null) : null) : card

  useEffect(() => {
    if (mode !== 'search' || pcApps) return
    let alive = true
    window.api
      .scanApps()
      .then((apps) => alive && setPcApps(apps))
      .catch(() => alive && setPcApps([]))
    return () => {
      alive = false
    }
  }, [mode, pcApps])

  // The focused game's wide art (fetched once per game, a moment after focus settles).
  const artKey = focusedCard?.key ?? null
  useEffect(() => {
    if (!open || !artKey || artKey in art) return
    let alive = true
    const t = setTimeout(() => {
      window.api
        .gameArt(artKey)
        .then((a) => alive && setArt((cur) => ({ ...cur, [artKey]: a })))
        .catch(() => alive && setArt((cur) => ({ ...cur, [artKey]: null })))
    }, 140)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [open, artKey, art])
  const wide = artKey ? art[artKey] : undefined
  const backdrop = wide?.hero
    ? { src: wide.hero, blur: false }
    : focusedCard?.item.hero
      ? { src: focusedCard.item.hero, blur: false }
      : focusedCard?.item.cover
        ? { src: focusedCard.item.cover, blur: true }
        : null

  // The focused card stays in view: its row near the top of the list, the card centred in its row.
  const listRef = useRef<HTMLDivElement>(null)
  const focusId = mode === 'search' ? null : (card?.id ?? null)
  useEffect(() => {
    if (!open || !focusId) return
    const list = listRef.current
    const el = list?.querySelector<HTMLElement>(`[data-pad-card="${CSS.escape(focusId)}"]`)
    const strip = el?.parentElement
    const rowEl = el?.closest<HTMLElement>('.pad-row')
    if (!list || !el || !strip || !rowEl) return
    const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth'
    strip.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - strip.clientWidth / 2, behavior })
    list.scrollTo({ top: rowEl.offsetTop - 6, behavior })
  }, [open, focusId, rowIndex, rows.length, reduce])
  const resultsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (mode !== 'search' || search.zone !== 'results') return
    const el = resultsRef.current?.children[resultAt] as HTMLElement | undefined
    el?.parentElement?.scrollTo({
      left: el.offsetLeft + el.offsetWidth / 2 - el.parentElement.clientWidth / 2,
      behavior: reduce ? 'auto' : 'smooth'
    })
  }, [mode, search.zone, resultAt, reduce])

  const libraryHas = useCallback(
    (key: string | null): key is string => !!key && library.some((g) => g.key === key),
    [library]
  )
  const menuFor = (c: PadCard | null): MenuEntry[] => {
    if (!c) return [{ label: 'Close the controller view', run: onClose }]
    const out: MenuEntry[] = [{ label: c.tall ? 'Play' : 'Open', run: () => onLaunch(c.item) }]
    if (libraryHas(c.key)) {
      const key = c.key
      const next = meta?.[key]?.status === 'next'
      out.push(
        { label: 'Game page', run: () => onGamePage(key) },
        {
          label: next ? 'Remove from Up next' : 'Add to Up next',
          run: () => onStatus(key, next ? null : 'next')
        },
        { label: 'Notebook & dailies', run: () => onBook(key, c.item.name) }
      )
    } else if (
      (c.item.kind === 'app' || c.item.kind === 'game') &&
      !c.item.id.startsWith('found:')
    ) {
      out.push({
        label: 'Notebook & dailies',
        run: () => onBook(tileBookKey(c.item.id), c.item.name)
      })
    }
    out.push({ label: 'Close the controller view', run: onClose })
    return out
  }
  const menu = mode === 'menu' ? menuFor(card) : []

  const setCol = (rowId: string, c: number): void => setCols((cur) => ({ ...cur, [rowId]: c }))
  const moveRow = (d: number): void => {
    if (!rows.length) return
    const next = rows[Math.max(0, Math.min(rows.length - 1, rowIndex + d))]
    setRow(next.id)
  }

  const typeKey = (ch: string): void =>
    setSearch((s) => ({ ...s, q: (s.q + ch).slice(0, 60), result: 0 }))
  const backspace = (): void => setSearch((s) => ({ ...s, q: s.q.slice(0, -1), result: 0 }))

  /** One press, from the controller, the keyboard or a hint button. */
  const press = (b: PadButton): void => {
    if (mode === 'menu') {
      if (b === 'up') setMenuAt((i) => Math.max(0, i - 1))
      else if (b === 'down') setMenuAt((i) => Math.min(menu.length - 1, i + 1))
      else if (b === 'a') {
        const entry = menu[Math.min(menuAt, menu.length - 1)]
        setMode('rows')
        entry?.run()
      } else if (b === 'b' || b === 'menu') setMode('rows')
      else if (b === 'view') onClose()
      return
    }
    if (mode === 'search') {
      const s = search
      if (b === 'b' || b === 'y') return setMode('rows')
      if (b === 'view') return onClose()
      if (b === 'x') return backspace()
      if (b === 'lb' || b === 'rb')
        return setSearch((cur) => ({
          ...cur,
          zone: cur.zone === 'keys' && results.length ? 'results' : 'keys'
        }))
      if (s.zone === 'keys') {
        const k = s.key
        if (b === 'a') {
          const ch = KEYS[k]
          if (ch === '⌫') backspace()
          else typeKey(ch)
        } else if (b === 'left')
          setSearch((cur) => ({ ...cur, key: k % KEY_COLS === 0 ? k : k - 1 }))
        else if (b === 'right')
          setSearch((cur) => ({
            ...cur,
            key: k % KEY_COLS === KEY_COLS - 1 || k === KEYS.length - 1 ? k : k + 1
          }))
        else if (b === 'up')
          setSearch((cur) => ({ ...cur, key: k - KEY_COLS >= 0 ? k - KEY_COLS : k }))
        else if (b === 'down') {
          if (k + KEY_COLS < KEYS.length) setSearch((cur) => ({ ...cur, key: k + KEY_COLS }))
          else if (results.length) setSearch((cur) => ({ ...cur, zone: 'results' }))
          else if (Math.floor(k / KEY_COLS) < Math.floor((KEYS.length - 1) / KEY_COLS))
            setSearch((cur) => ({ ...cur, key: KEYS.length - 1 }))
        }
      } else {
        if (b === 'a') {
          const c = results[resultAt]
          if (c) onLaunch(c.item)
        } else if (b === 'left') setSearch((cur) => ({ ...cur, result: Math.max(0, resultAt - 1) }))
        else if (b === 'right')
          setSearch((cur) => ({ ...cur, result: Math.min(results.length - 1, resultAt + 1) }))
        else if (b === 'up') setSearch((cur) => ({ ...cur, zone: 'keys' }))
        else if (b === 'menu' && results[resultAt]?.key && libraryHas(results[resultAt].key)) {
          onGamePage(results[resultAt].key as string)
        }
      }
      return
    }
    // The rows.
    switch (b) {
      case 'up':
        return moveRow(-1)
      case 'down':
        return moveRow(1)
      case 'lb':
        return moveRow(-1)
      case 'rb':
        return moveRow(1)
      case 'left':
        if (current) setCol(current.id, Math.max(0, col - 1))
        return
      case 'right':
        if (current) setCol(current.id, Math.min(current.cards.length - 1, col + 1))
        return
      case 'a':
        if (card) onLaunch(card.item)
        return
      case 'x':
        if (card && libraryHas(card.key)) onGamePage(card.key)
        return
      case 'y':
        setSearch({ q: '', zone: 'keys', key: 0, result: 0 })
        setMode('search')
        return
      case 'menu':
        setMenuAt(0)
        setMode('menu')
        return
      case 'b':
      case 'view':
        onClose()
    }
  }
  const pressRef = useRef(press)
  useEffect(() => {
    pressRef.current = press
  })

  // Controller presses: the view's own while it's in front, the dialog's while one is open over it.
  const lastPad = useRef(0)
  const onPad = useCallback(
    (b: PadButton) => {
      lastPad.current = performance.now()
      setPadActive(true)
      if (covered) dialogPress(b)
      else pressRef.current(b)
    },
    [covered]
  )
  usePad(open, fake, onPad)

  // The keyboard: arrows / Enter / Esc drive it; typing starts (or goes into) a search.
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    const map: Record<string, PadButton> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      Enter: 'a',
      Escape: 'b',
      PageUp: 'lb',
      PageDown: 'rb',
      ContextMenu: 'menu'
    }
    const b = map[e.key]
    if (b) pressRef.current(b)
    else if (e.key === 'Backspace' && mode === 'search') backspace()
    else if (e.key.length === 1 && /[\p{L}\p{N} .'-]/u.test(e.key) && mode !== 'menu') {
      if (mode !== 'search') {
        setSearch({ q: e.key.trimStart(), zone: 'keys', key: 0, result: 0 })
        setMode('search')
      } else typeKey(e.key)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const keyRef = useRef(onKeyDown)
  useEffect(() => {
    keyRef.current = onKeyDown
  })
  useEffect(() => {
    if (!open || covered) return
    const onKey = (e: KeyboardEvent): void => keyRef.current(e)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, covered])

  // Back to the hub when the mouse moves (only after the controller was used, and not right after a press).
  useEffect(() => {
    if (!open || covered || !padActive) return
    let origin: { x: number; y: number } | null = null
    const onMove = (e: MouseEvent): void => {
      if (performance.now() - lastPad.current < MOUSE_GRACE_MS) {
        origin = null
        return
      }
      if (!origin) origin = { x: e.screenX, y: e.screenY }
      else if (Math.hypot(e.screenX - origin.x, e.screenY - origin.y) > MOUSE_LEAVE_PX) onClose()
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [open, covered, padActive, onClose])

  // A click on a card focuses it; a click on the focused card opens it.
  const pick = useCallback(
    (id: string) => {
      const [rowId] = id.split(':', 1)
      const r = rows.find((x) => x.id === rowId)
      const i = r ? r.cards.findIndex((c) => c.id === id) : -1
      if (!r || i < 0) return
      if (r.id === current?.id && i === col) onLaunch(r.cards[i].item)
      else {
        setRow(r.id)
        setCol(r.id, i)
      }
    },
    [rows, current?.id, col, onLaunch]
  )

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="pad-view"
          role="dialog"
          aria-label="Controller view"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0.1 : 0.22 }}
        >
          <AnimatePresence initial={false}>
            {backdrop && (
              <motion.div
                key={backdrop.src}
                className={`pad-art ${backdrop.blur ? 'is-blurred' : ''}`}
                style={{ backgroundImage: `url("${iconUrl(backdrop.src)}")` }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduce ? 0.1 : 0.5 }}
              />
            )}
          </AnimatePresence>
          <div className="pad-shade" />

          <div className="pad-body no-drag">
            <header className="pad-top">
              <Gamepad2 size={16} strokeWidth={1.8} className="text-[var(--accent-2)]" />
              <span>Controller view{work ? ' · Work Mode' : ''}</span>
              <button
                type="button"
                className="icon-btn ml-auto"
                onClick={onClose}
                aria-label="Close the controller view"
              >
                <X size={16} />
              </button>
            </header>

            {mode === 'search' ? (
              <SearchPanel
                q={search.q}
                zone={search.zone}
                keyAt={search.key}
                results={results}
                resultAt={resultAt}
                loading={!pcApps}
                resultsRef={resultsRef}
                onKey={(i) => {
                  setSearch((s) => ({ ...s, zone: 'keys', key: i }))
                  const ch = KEYS[i]
                  if (ch === '⌫') backspace()
                  else typeKey(ch)
                }}
                onResult={(i) => {
                  if (search.zone === 'results' && i === resultAt) onLaunch(results[i].item)
                  else setSearch((s) => ({ ...s, zone: 'results', result: i }))
                }}
              />
            ) : (
              <>
                <Info
                  card={card}
                  rowTitle={current?.title ?? ''}
                  logo={wide?.logo}
                  meta={meta}
                  running={running}
                  stats={stats}
                  downloads={downloads}
                />
                <div className="pad-list" ref={listRef}>
                  {rows.length === 0 ? (
                    <p className="pad-empty">
                      Nothing to show yet. Pin some apps and games in Nova and they show up here.
                    </p>
                  ) : (
                    rows.map((r) => (
                      <PadRowView
                        key={r.id}
                        row={r}
                        focusedId={r.id === current?.id ? (card?.id ?? null) : null}
                        running={running}
                        onPick={pick}
                      />
                    ))
                  )}
                </div>
              </>
            )}

            <footer className="pad-hints">
              {mode === 'menu' ? (
                <>
                  <Hint b="a" label="Choose" onPress={press} />
                  <Hint b="b" label="Back" onPress={press} />
                </>
              ) : mode === 'search' ? (
                <>
                  <Hint b="a" label={search.zone === 'results' ? 'Open' : 'Type'} onPress={press} />
                  <Hint b="x" label="Delete" onPress={press} />
                  <Hint b="rb" label="Results" onPress={press} />
                  <Hint b="b" label="Done" onPress={press} />
                </>
              ) : (
                <>
                  {card && <Hint b="a" label={card.tall ? 'Play' : 'Open'} onPress={press} />}
                  {card && libraryHas(card.key) && <Hint b="x" label="Game page" onPress={press} />}
                  <Hint b="y" label="Search" onPress={press} />
                  <Hint b="menu" label="More" onPress={press} />
                  <Hint b="b" label="Close" onPress={press} />
                </>
              )}
            </footer>
          </div>

          <AnimatePresence>
            {mode === 'menu' && (
              <motion.div
                className="pad-menu no-drag"
                role="menu"
                initial={{ opacity: 0, x: reduce ? 0 : 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: reduce ? 0 : 24 }}
                transition={{ duration: reduce ? 0.1 : 0.18 }}
              >
                <div className="pad-menu-title">{card?.item.name ?? 'Controller view'}</div>
                {menu.map((m, i) => (
                  <button
                    key={m.label}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={`pad-menu-item ${i === Math.min(menuAt, menu.length - 1) ? 'is-focused' : ''}`}
                    onClick={() => {
                      setMode('rows')
                      m.run()
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** The focused card's name (or logo) and what Nova knows about it. */
function Info({
  card,
  rowTitle,
  logo,
  meta,
  running,
  stats,
  downloads
}: {
  card: PadCard | null
  rowTitle: string
  logo?: string
  meta: Record<string, GameMeta> | undefined
  running: Set<string>
  stats: React.ContextType<typeof GameStatsContext>
  downloads: React.ContextType<typeof LibraryContext>['downloads']
}): React.JSX.Element {
  const key = card?.key ?? null
  const bookKey =
    key ??
    (card &&
    (card.item.kind === 'app' || card.item.kind === 'game') &&
    !card.item.id.startsWith('found:')
      ? tileBookKey(card.item.id)
      : null)
  const dailies = useDailyStatus(bookKey)
  if (!card) return <div className="pad-info" />
  const m = key ? meta?.[key] : undefined
  const status = m?.status ? BACKLOG.find((s) => s.id === m.status)?.label : undefined
  const line = statsLine(card.item, stats)
  const ach = key ? stats.achievements[key] : undefined
  const dl = key ? downloads[key] : undefined
  return (
    <div className="pad-info">
      <div className="pad-kicker">{rowTitle}</div>
      {logo ? (
        <img className="pad-logo" src={iconUrl(logo)} alt={card.item.name} draggable={false} />
      ) : (
        <h1 className="pad-name">{card.item.name}</h1>
      )}
      <div className="pad-facts">
        {running.has(card.item.id) && <span className="pad-chip is-live">Running</span>}
        {status && <span className="pad-chip">{status}</span>}
        {dl && <span className="pad-chip is-dl">{downloadLabel(dl)}</span>}
        {line && <span>{line}</span>}
        {ach && ach.total > 0 && (
          <span>
            {ach.done}/{ach.total} achievements
          </span>
        )}
        {dailies.left > 0 && (
          <span className="pad-chip">
            {dailies.left} {dailies.left === 1 ? 'daily' : 'dailies'} left
          </span>
        )}
      </div>
      {m?.leftOff?.text && <p className="pad-leftoff">Last time: “{m.leftOff.text}”</p>}
    </div>
  )
}

function SearchPanel({
  q,
  zone,
  keyAt,
  results,
  resultAt,
  loading,
  resultsRef,
  onKey,
  onResult
}: {
  q: string
  zone: 'keys' | 'results'
  keyAt: number
  results: PadCard[]
  resultAt: number
  loading: boolean
  resultsRef: React.RefObject<HTMLDivElement | null>
  onKey: (i: number) => void
  onResult: (i: number) => void
}): React.JSX.Element {
  return (
    <div className="pad-search">
      <div className="pad-query">
        <Search size={18} strokeWidth={1.8} className="text-ink-faint" />
        <span className={q ? '' : 'text-ink-faint'}>{q || 'Search your apps and games'}</span>
        <span className="pad-caret" />
      </div>
      <div className="pad-keys" role="grid" aria-label="Letters">
        {KEYS.map((k, i) => (
          <button
            key={k}
            type="button"
            tabIndex={-1}
            className={`pad-key ${k === ' ' ? 'is-wide' : ''} ${zone === 'keys' && i === keyAt ? 'is-focused' : ''}`}
            onClick={() => onKey(i)}
            aria-label={k === ' ' ? 'Space' : k === '⌫' ? 'Delete' : k}
          >
            {k === ' ' ? 'space' : k === '⌫' ? <Delete size={16} /> : k}
          </button>
        ))}
      </div>
      <div className="pad-row-title">
        {q.trim()
          ? results.length
            ? 'Results'
            : loading
              ? 'Searching…'
              : 'Nothing matches'
          : 'Type to search'}
      </div>
      <div className="pad-strip pad-results" ref={resultsRef}>
        {results.map((c, i) => (
          <PadCardView
            key={c.id}
            card={c}
            focused={zone === 'results' && i === resultAt}
            running={false}
            onPick={() => onResult(i)}
          />
        ))}
      </div>
    </div>
  )
}
