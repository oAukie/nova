import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { FolderSearch, Pencil, Play, SearchX, Trash2 } from 'lucide-react'
import { Intro } from './components/Intro'
import { useSpotlight } from './state/useSpotlight'
import { greetingLine, markIntroPlayed, shouldPlayIntro } from './lib/time'
import type { LaunchItem, LibraryGame, Section } from '@shared/types'
import { gameKey } from '@shared/games'
import { TitleBar } from './components/TitleBar'
import { Header } from './components/Header'
import { Board } from './components/Tiles'
import { NotesWidget, StatsWidget } from './components/Widgets'
import { AddDialog } from './components/AddDialog'
import { EditDialog } from './components/EditDialog'
import { ConfirmDialog } from './components/Modal'
import { ContextMenu } from './components/ContextMenu'
import { Toast } from './components/Toast'
import { SettingsDialog } from './components/SettingsDialog'
import { Welcome, type WelcomePicks } from './components/Welcome'
import { useToast } from './state/useToast'
import { useNova } from './state/useNova'
import { TileIconSize } from './state/tileSize'
import { withDefaults } from '@shared/settings'
import { ACCENTS, TILE_ICON_SIZE } from './lib/visuals'

/** Keep sections that have matches; within them, keep matching items (name starts-with ranks first). */
function filterSections(sections: Section[], query: string): Section[] {
  const q = query.trim().toLowerCase()
  if (!q) return sections
  return sections
    .map((s) => ({
      ...s,
      items: s.items
        .filter((i) => i.name.toLowerCase().includes(q))
        .sort(
          (a, b) =>
            Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q))
        )
    }))
    .filter((s) => s.items.length > 0)
}

const isPathTarget = (t: string): boolean => /^([a-z]:\\|\\\\)/i.test(t)

function App(): React.JSX.Element {
  const { config, error, actions } = useNova()
  const { toast, show, hide } = useToast()
  const [query, setQuery] = useState('')
  const [selIndex, setSelIndex] = useState(0)
  const [editing, setEditing] = useState(false)
  const [addTo, setAddTo] = useState<Section | null>(null)
  const [editItem, setEditItem] = useState<LaunchItem | null>(null)
  const [menu, setMenu] = useState<{ item: LaunchItem; x: number; y: number } | null>(null)
  const [deleteSection, setDeleteSection] = useState<Section | null>(null)
  const [launchingId, setLaunchingId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const logoRef = useRef<HTMLSpanElement>(null)

  // Settings with defaults filled in; the look (accent, glass, tile size) is applied as CSS variables.
  const settings = useMemo(() => withDefaults(config?.settings), [config?.settings])

  // Startup: 'pending' (dark boot screen until the layout loads) → 'intro' (opening animation) →
  // 'revealing' (hub blooms in under the opening darkness) → 'ready'. Skipped straight to 'ready'
  // when the animation shouldn't play (Settings → Opening animation).
  const [boot, setBoot] = useState<'pending' | 'intro' | 'revealing' | 'ready'>('pending')
  const [playedIntro, setPlayedIntro] = useState(false)
  const [previewKey, setPreviewKey] = useState(0) // > 0 while a Settings preview is playing
  if (config && boot === 'pending') {
    const play = shouldPlayIntro(settings.intro)
    setBoot(play ? 'intro' : 'ready')
    setPlayedIntro(play)
  }
  const contentVisible = boot === 'revealing' || boot === 'ready'
  const introGreeting = greetingLine(settings.userName.trim())

  useSpotlight()
  useEffect(() => {
    const root = document.documentElement
    const [a, b] = (ACCENTS[settings.accent] ?? ACCENTS.nova).colors
    root.style.setProperty('--accent', a)
    root.style.setProperty('--accent-2', b)
    root.style.setProperty('--tint', String(settings.tint))
    root.dataset.tiles = settings.tileSize
  }, [settings.accent, settings.tint, settings.tileSize])

  useEffect(() => {
    if (error) show({ message: error, tone: 'error' }, 6000)
  }, [error, show])

  // A downloaded update: offer to restart now (it also installs by itself the next time Nova quits).
  useEffect(() => {
    let offered = ''
    return window.api.onUpdateStatus((s) => {
      if (s.state !== 'ready' || s.version === offered) return
      offered = s.version
      show(
        {
          message: `Nova ${s.version} is ready to install.`,
          tone: 'success',
          action: { label: 'Restart', run: () => window.api.installUpdate() }
        },
        20000
      )
    })
  }, [show])

  // Once the layout is loaded, read the Steam/Epic libraries and give pinned games their cover art.
  const [library, setLibrary] = useState<LibraryGame[]>([])
  const loaded = !!config
  useEffect(() => {
    if (!loaded) return
    window.api
      .scanGames()
      .then((games) => {
        setLibrary(games)
        actions.attachGameArt(games)
      })
      .catch(() => {})
  }, [loaded, actions])

  const sections = useMemo(() => config?.sections ?? [], [config])
  const searching = !editing && query.trim().length > 0
  const visible = useMemo(
    () => (searching ? filterSections(sections, query) : sections),
    [sections, query, searching]
  )
  const results = useMemo(
    () => (searching ? visible.flatMap((s) => s.items) : []),
    [visible, searching]
  )
  const selected = results.length ? results[Math.min(selIndex, results.length - 1)] : undefined

  const changeQuery = (q: string): void => {
    setQuery(q)
    setSelIndex(0)
  }

  // Keep the dialog's section in sync with live edits (e.g. "Added" markers after adding).
  const addSection = addTo ? (sections.find((s) => s.id === addTo.id) ?? addTo) : null

  const launch = useCallback(
    async (item: LaunchItem) => {
      setLaunchingId(item.id)
      setTimeout(() => setLaunchingId((id) => (id === item.id ? null : id)), 700)
      const r = await window.api.launch(item.id)
      if (r.ok) {
        actions.updateItem(item.id, {
          launchCount: (item.launchCount ?? 0) + 1,
          lastLaunchedAt: Date.now(),
          ...(r.newTarget ? { target: r.newTarget } : {})
        })
        show({ message: `Opening ${item.name}…`, tone: 'success' }, 1600)
        setQuery('')
      } else {
        show({ message: `Couldn’t open ${item.name}. ${r.error}`, tone: 'error' }, 5000)
      }
    },
    [actions, show]
  )

  const removeWithUndo = useCallback(
    (item: LaunchItem) => {
      const removed = actions.removeItem(item.id)
      if (!removed) return
      show({
        message: `Removed ${item.name}`,
        action: {
          label: 'Undo',
          run: () => actions.restoreItem(removed.sectionId, removed.index, removed.item)
        }
      })
    },
    [actions, show]
  )

  // First run: a board with nothing but the default folder tiles gets the welcome setup.
  const needsWelcome =
    !!config && !settings.welcomed && sections.every((s) => s.items.every((i) => i.kind === 'path'))
  const showWelcome = needsWelcome && boot === 'ready' && previewKey === 0

  const anyDialogOpen =
    !!addTo ||
    !!editItem ||
    !!deleteSection ||
    settingsOpen ||
    showWelcome ||
    boot !== 'ready' ||
    previewKey > 0

  // Type anywhere to search; Ctrl+K focuses the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (anyDialogOpen || editing) return
      const target = e.target as HTMLElement
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && e.key !== ' ') {
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [anyDialogOpen, editing])

  const totalItems = sections.reduce((n, s) => n + s.items.length, 0)

  const finishWelcome = ({ apps, games, sites }: WelcomePicks): void => {
    // Put picks into the matching section by name, creating it if the user already deleted it.
    const find = (re: RegExp, title: string, layout: Section['layout']): string =>
      sections.find((s) => s.layout === layout && re.test(s.title))?.id ?? actions.addSection(title, layout)
    if (apps.length) actions.addItems(find(/daily|apps/i, 'Daily', 'tiles'), apps)
    if (games.length) actions.addItems(find(/games/i, 'Games', 'covers'), games)
    if (sites.length) {
      actions.addItems(find(/web|sites/i, 'Web', 'tiles'), sites)
      for (const s of sites) {
        window.api
          .fetchFavicon(s.target)
          .then((icon) => icon && actions.updateItem(s.id, { icon }))
          .catch(() => {})
      }
    }
    actions.updateSettings({ welcomed: true })
    const n = apps.length + games.length + sites.length
    if (n) show({ message: `Pinned ${n} ${n === 1 ? 'item' : 'items'}. Welcome to Nova!`, tone: 'success' }, 3500)
  }

  return (
    <div className="app-shell flex h-full flex-col">
      <TitleBar
        editing={editing}
        onToggleEdit={() => {
          setEditing((e) => !e)
          setQuery('')
        }}
        onSettings={() => setSettingsOpen(true)}
        logoRef={logoRef}
        logoHidden={
          boot === 'pending' || boot === 'intro' || boot === 'revealing' || previewKey > 0
        }
      />

      {contentVisible && (
        <motion.div
          className="flex min-h-0 flex-1 flex-col"
          initial={
            playedIntro ? { opacity: 0, scale: 0.965, filter: 'blur(12px)' } : { opacity: 0 }
          }
          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
          transition={{ duration: playedIntro ? 0.85 : 0.35, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <Header
            name={settings.userName.trim()}
            showMedia={settings.showMedia}
            query={query}
            onQuery={changeQuery}
            onSubmit={() => selected && launch(selected)}
            onMove={(d) =>
              setSelIndex((i) => (results.length ? (i + d + results.length) % results.length : 0))
            }
            topMatch={selected?.name}
            inputRef={searchRef}
          />

          <div className="flex min-h-0 flex-1 gap-7 pb-6 pl-10 pr-8">
            <main className="scroll-area min-w-0 flex-1 pr-3">
              {config && (
                <TileIconSize.Provider value={TILE_ICON_SIZE[settings.tileSize]}>
                  <Board
                    sections={visible}
                    editing={editing}
                    searching={searching}
                    selectedId={selected?.id}
                    launchingId={launchingId}
                    onLaunch={launch}
                    onContext={(item, x, y) => setMenu({ item, x, y })}
                    onAdd={(s) => setAddTo(s)}
                    onSectionsChange={actions.setSections}
                    onRemoveItem={removeWithUndo}
                    onEditItem={setEditItem}
                    onNewSection={() => actions.addSection('New section', 'tiles')}
                    onRename={(id, title) => actions.updateSection(id, { title })}
                    onLayout={(id, layout) => actions.updateSection(id, { layout })}
                    onMove={actions.moveSection}
                    onDelete={(s) =>
                      s.items.length ? setDeleteSection(s) : actions.removeSection(s.id)
                    }
                  />
                </TileIconSize.Provider>
              )}
              {searching && visible.length === 0 && (
                <div className="mt-16 flex flex-col items-center gap-3 text-ink-faint">
                  <SearchX size={28} strokeWidth={1.5} />
                  <span className="text-sm">Nothing matches “{query}”</span>
                </div>
              )}
              {config && !editing && !searching && totalItems <= 3 && (
                <p className="-mt-2 mb-8 text-[12.5px] text-ink-faint">
                  Tip: press <span className="kbd">+ Add</span> on a section to pin apps, games,
                  websites, and folders. Right-click any tile to edit it, or use the grid button at
                  the top to rearrange.
                </p>
              )}
            </main>

            {(settings.showStats || settings.showNotes) && (
              <aside className="scroll-area flex w-[300px] shrink-0 flex-col gap-4">
                {settings.showStats && <StatsWidget />}
                {settings.showNotes && <NotesWidget />}
              </aside>
            )}
          </div>
        </motion.div>
      )}

      {/* Dark boot screen while the layout loads (matches the opening animation's first frame). */}
      <AnimatePresence>
        {boot === 'pending' && (
          <motion.div
            key="boot"
            className="intro-backdrop fixed inset-0 z-[80]"
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          />
        )}
      </AnimatePresence>

      {(boot === 'intro' || boot === 'revealing') && (
        <Intro
          greeting={introGreeting}
          targetRef={logoRef}
          onReveal={() => {
            markIntroPlayed()
            setBoot('revealing')
          }}
          onDone={() => setBoot('ready')}
        />
      )}
      {previewKey > 0 && (
        <Intro
          key={previewKey}
          greeting={introGreeting}
          targetRef={logoRef}
          onReveal={() => {}}
          onDone={() => setPreviewKey(0)}
        />
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={[
            { label: 'Open', icon: Play, onSelect: () => launch(menu.item) },
            { label: 'Edit…', icon: Pencil, onSelect: () => setEditItem(menu.item) },
            {
              label: 'Show in folder',
              icon: FolderSearch,
              onSelect: () => window.api.reveal(menu.item.id),
              hidden: !isPathTarget(menu.item.target)
            },
            {
              label: 'Remove from Nova',
              icon: Trash2,
              danger: true,
              onSelect: () => removeWithUndo(menu.item)
            }
          ]}
        />
      )}

      <AddDialog
        section={addSection}
        onAdd={(items) => {
          if (!addSection || items.length === 0) return
          actions.addItems(addSection.id, items)
          // Games picked from the Start menu list get their Steam/Epic cover art right away.
          if (items.some((i) => i.kind === 'game' && !i.cover)) {
            window.api
              .scanGames()
              .then((library) => actions.attachGameArt(library))
              .catch(() => {})
          }
          show({
            message: `Added ${items.length === 1 ? items[0].name : `${items.length} items`} to ${addSection.title}`,
            tone: 'success'
          })
        }}
        onUpdateItem={actions.updateItem}
        onError={(message) => show({ message, tone: 'error' }, 5000)}
        onClose={() => setAddTo(null)}
      />

      <EditDialog
        item={editItem}
        showCover={
          !!editItem &&
          (editItem.kind === 'game' ||
            sections.some(
              (s) => s.layout === 'covers' && s.items.some((i) => i.id === editItem.id)
            ))
        }
        libraryGame={editItem ? library.find((g) => g.key === gameKey(editItem.target)) : undefined}
        onSave={actions.updateItem}
        onRemove={removeWithUndo}
        onClose={() => setEditItem(null)}
      />

      <ConfirmDialog
        open={!!deleteSection}
        title={`Delete “${deleteSection?.title ?? ''}”?`}
        message={`This removes the section and its ${deleteSection?.items.length ?? 0} tiles from Nova. Your apps and files aren’t touched.`}
        confirmLabel="Delete section"
        onConfirm={() => deleteSection && actions.removeSection(deleteSection.id)}
        onClose={() => setDeleteSection(null)}
      />

      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onChange={actions.updateSettings}
        onClose={() => setSettingsOpen(false)}
        onPreviewIntro={() => {
          setSettingsOpen(false)
          // Let the dialog fade first, then play the show.
          setTimeout(() => setPreviewKey(Date.now()), 250)
        }}
      />

      <AnimatePresence>
        {showWelcome && (
          <Welcome
            key="welcome"
            settings={settings}
            onSettings={actions.updateSettings}
            onFinish={finishWelcome}
            onSkip={() => actions.updateSettings({ welcomed: true })}
          />
        )}
      </AnimatePresence>

      <Toast toast={toast} onHide={hide} />
    </div>
  )
}

export default App
