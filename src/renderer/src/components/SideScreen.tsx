// The side screen's page (3.0, ?view=side; src/main/side.ts): one page of the active profile, full size on another
// monitor. The same blocks as the hub (sections, widgets, game shelves, Jump back in) and launching, but no search, no
// edit mode and no menus: the hub stays the one place the layout changes. Web panels stay in the hub (only its window
// may embed sites). The little it can change (the focus timer's settings, events) goes through main.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { Globe } from 'lucide-react'
import type {
  AppInfo,
  Block,
  Column,
  GameEvent,
  LaunchItem,
  LibraryGame,
  NovaConfig,
  Section,
  ShelfId,
  WidgetId,
  WidgetSize
} from '@shared/types'
import { withDefaults } from '@shared/settings'
import { lookOf } from '@shared/theme'
import { allItems, sectionTiles } from '@shared/profiles'
import { locateTile } from '@shared/stacks'
import { blockKey, pagesOf, SHELF_SWITCHES, WIDGET_SWITCH } from '@shared/layout'
import { tileBookKey } from '@shared/gamebook'
import { workModeReason, workSections } from '@shared/workMode'
import { foundKey, recentItems } from '../lib/search'
import { iconUrl, TILE_ICON_SIZE } from '../lib/visuals'
import { clockFormat } from '../lib/time'
import { NOT_A_GAME } from '../lib/library'
import {
  GameStatsContext,
  LibraryContext,
  RunningIds,
  useDownloads,
  useGameStats,
  useLibraryInfo,
  useRunning
} from '../state/board'
import { ClockContext } from '../state/clock'
import { GamebookContext, useGamebookState } from '../state/gamebook'
import { useHabits } from '../state/habits'
import { useRecentFiles } from '../state/files'
import { useTimerState } from '../state/timer'
import { useToast } from '../state/useToast'
import { TileIconSize } from '../state/tileSize'
import { Board } from './Tiles'
import { Clock } from './Header'
import { NowPlaying } from './NowPlaying'
import { FocusWidget, NotesWidget, StatsWidget } from './Widgets'
import { ScreenTimeWidget } from './ScreenTime'
import { TimelineWidget } from './Timeline'
import { HabitsWidget } from './Habits'
import { DailiesWidget, type DailyGame } from './Dailies'
import { EventsWidget } from './Events'
import { CapturesWidget } from './Captures'
import { GameSpotlight } from './GameSpotlight'
import { UpNextShelf } from './UpNext'
import { AlmostDone } from './AlmostDone'
import { RecentRow } from './SearchExtras'
import { StackPopover } from './StackPopover'
import { FolderPeekProvider } from './FolderPeek'
import { Card } from './Widgets'
import { Toast } from './Toast'

const noop = (): void => {}
const NO_LIBRARY: LibraryGame[] = []

export function SideScreen(): React.JSX.Element {
  const [config, setConfig] = useState<NovaConfig | null>(null)
  useEffect(() => {
    window.api
      .getConfig()
      .then(setConfig)
      .catch(() => {})
    return window.api.onConfigChanged(setConfig)
  }, [])
  const settings = useMemo(() => withDefaults(config?.settings), [config?.settings])
  const loaded = !!config
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  useEffect(() => {
    window.api
      .getAppInfo()
      .then(setAppInfo)
      .catch(() => {})
  }, [])
  const clock = useMemo(
    () => clockFormat(settings.clockHours, settings.clockSeconds, appInfo?.windows24h ?? null),
    [settings.clockHours, settings.clockSeconds, appInfo?.windows24h]
  )

  // The look: the hub's adaptive accent when it has one (2.6), else the theme in use.
  const look = lookOf(config)
  const [adaptive, setAdaptive] = useState<[string, string] | null>(null)
  useEffect(() => window.api.onAdaptiveAccent(setAdaptive), [])
  const [accentA, accentB] = adaptive ?? look.accent
  const { tint, surface, backgroundImage, backgroundBlur } = look
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--accent', accentA)
    root.style.setProperty('--accent-2', accentB)
    root.style.setProperty('--tint', String(tint))
    root.dataset.tiles = settings.tileSize
    const image = surface === 'image' && !!backgroundImage
    // The side screen is always the solid material (glass only shows on the active window anyway).
    root.dataset.surface = image ? 'image' : 'solid'
    if (image) root.style.setProperty('--wallpaper', `url("${iconUrl(backgroundImage)}")`)
    else root.style.removeProperty('--wallpaper')
    root.style.setProperty('--wall-blur', `${backgroundBlur}px`)
  }, [accentA, accentB, tint, settings.tileSize, surface, backgroundImage, backgroundBlur])

  // Libraries, running apps, playtime, downloads: the same feeds the hub uses.
  const [library, setLibrary] = useState<LibraryGame[]>([])
  useEffect(() => {
    if (!loaded) return
    window.api
      .scanGames()
      .then(setLibrary)
      .catch(() => {})
    return window.api.onGamesChanged(setLibrary)
  }, [loaded])
  const running = useRunning(loaded && settings.showRunning)
  const gameStats = useGameStats(loaded, settings.showAchievements)
  const downloads = useDownloads(loaded && library.some((g) => g.source === 'steam'))
  const libraryInfo = useLibraryInfo(library, downloads, config?.games)
  const gamebook = useGamebookState()
  const habits = useHabits(loaded && settings.showRecent)

  const timer = useTimerState()
  const work = workModeReason(config, timer) !== null
  const sections = useMemo(() => config?.sections ?? [], [config])
  const shown = useMemo(() => (work ? workSections(sections) : sections), [work, sections])
  const shownById = useMemo(() => new Map(shown.map((s) => [s.id, s])), [shown])
  const recent = useMemo(
    () => (settings.showRecent ? recentItems(shown, 8, habits) : []),
    [shown, settings.showRecent, habits]
  )
  const recentFiles = useRecentFiles(loaded && settings.showRecent && settings.showRecentFiles)
  const upNextKeys = useMemo(
    () => Object.keys(config?.games ?? {}).filter((k) => config?.games?.[k]?.status === 'next'),
    [config?.games]
  )
  const dailyGames = useMemo(() => {
    const m = new Map<string, DailyGame>()
    for (const g of library)
      m.set(g.key, { key: g.key, name: g.name, icon: g.icon, cover: g.cover })
    for (const s of sections)
      for (const i of sectionTiles(s)) {
        const k = tileBookKey(i.id)
        if (!m.has(k)) m.set(k, { key: k, name: i.name, icon: i.icon, cover: i.cover })
      }
    return m
  }, [library, sections])
  const pinnedGames = useMemo(
    () =>
      config
        ? allItems(config).filter((i) => i.kind === 'game' || !!libraryInfo.keyOf(i.target))
        : [],
    [config, libraryInfo]
  )

  // The chosen page of the active profile (its first one when that page is gone or another profile is active).
  const pages = useMemo(() => (config ? pagesOf(config) : []), [config])
  const page = pages.find((p) => p.id === settings.sidePage) ?? pages[0]

  const { toast, show, hide } = useToast()
  const [launchingId, setLaunchingId] = useState<string | null>(null)
  const [stackOpen, setStackOpen] = useState<{ id: string; rect: DOMRect } | null>(null)
  const launch = useCallback(
    async (item: LaunchItem) => {
      if (item.kind === 'stack') {
        const el = document.querySelector(`[data-tile="${CSS.escape(item.id)}"]`)
        if (el)
          setStackOpen((cur) =>
            cur?.id === item.id ? null : { id: item.id, rect: el.getBoundingClientRect() }
          )
        return
      }
      setLaunchingId(item.id)
      setTimeout(() => setLaunchingId((id) => (id === item.id ? null : id)), 700)
      const found = foundKey(item.id)
      // Main tells the hub about launches from here, so Jump back in counts them.
      const r = found
        ? await window.api.launchFound(found.kind, found.key)
        : await window.api.launch(item.id)
      if (r.ok) show({ message: `Opening ${item.name}…`, tone: 'success' }, 1600)
      else
        show(
          { message: `Couldn’t open ${item.name}. ${r.error ?? ''}`.trim(), tone: 'error' },
          5000
        )
    },
    [show]
  )
  const openStack = useMemo(() => {
    const it = stackOpen ? locateTile(shown, stackOpen.id)?.item : null
    return it?.kind === 'stack' ? it : null
  }, [stackOpen, shown])
  const closeStack = useCallback(() => setStackOpen(null), [])
  // Details open in the hub (the game page, a notebook): main brings it forward.
  const details = useCallback((key: string) => window.api.hubCommand({ type: 'game', key }), [])
  const openDailies = useCallback(
    (key: string, name: string) =>
      window.api.hubCommand({ type: 'notebook', key, name, part: 'dailies' }),
    []
  )
  const saveEvent = useCallback(
    (ev: GameEvent) => {
      window.api
        .saveEventMain(ev)
        .then((ok) => !ok && show({ message: 'Couldn’t save that event.', tone: 'error' }, 3000))
        .catch(() => {})
    },
    [show]
  )
  const removeEvent = useCallback(
    (ev: GameEvent) => {
      window.api
        .removeEventMain(ev.id)
        .then((ok) =>
          ok
            ? show({
                message: `Removed ${ev.name}`,
                action: { label: 'Undo', run: () => void window.api.saveEventMain(ev) }
              })
            : undefined
        )
        .catch(() => {})
    },
    [show]
  )
  const patchSettings = useCallback(
    (patch: Parameters<typeof window.api.patchSettings>[0]) => void window.api.patchSettings(patch),
    []
  )
  const mediaPrefs = useMemo(
    () => ({
      enabled: settings.showMedia,
      style: settings.mediaStyle,
      hold: settings.mediaHold,
      glow: settings.mediaGlow
    }),
    [settings.showMedia, settings.mediaStyle, settings.mediaHold, settings.mediaGlow]
  )

  const renderWidget = (id: WidgetId, size: WidgetSize): React.ReactNode => {
    switch (id) {
      case 'stats':
        return <StatsWidget size={size} />
      case 'timer':
        return (
          <FocusWidget
            size={size}
            preset={settings.timerPreset}
            sound={settings.timerSound}
            workDuringFocus={settings.workDuringFocus}
            onSettings={patchSettings}
          />
        )
      case 'events':
        return (
          <EventsWidget
            size={size}
            events={config?.events ?? []}
            work={work}
            games={pinnedGames}
            onSave={saveEvent}
            onRemove={removeEvent}
            onPlay={launch}
          />
        )
      case 'screenTime':
        return <ScreenTimeWidget size={size} />
      case 'captures':
        return work ? null : <CapturesWidget size={size} />
      case 'notes':
        return <NotesWidget size={size} />
      case 'timeline':
        return <TimelineWidget size={size} />
      case 'habits':
        return <HabitsWidget size={size} />
      case 'dailies':
        return work ? null : <DailiesWidget size={size} games={dailyGames} onOpen={openDailies} />
    }
  }
  const games = work ? NO_LIBRARY : library.filter((g) => !NOT_A_GAME.test(g.name))
  const renderShelf = (id: ShelfId): React.ReactNode => {
    // The weekly recap / Rewind cards and the session recap stay in the hub (they ask for something back).
    if (id === 'period' || id === 'recap' || !games.length) return null
    if (!SHELF_SWITCHES[id].some((k) => settings[k] === true)) return null
    if (id === 'spotlight')
      return (
        <GameSpotlight
          library={library}
          sections={sections}
          launchingId={launchingId}
          onLaunch={launch}
          upNext={upNextKeys}
          onDetails={details}
        />
      )
    if (id === 'upNext')
      return (
        <UpNextShelf
          library={library}
          sections={sections}
          games={config?.games}
          onLaunch={launch}
          onDetails={details}
        />
      )
    return <AlmostDone library={library} sections={sections} onLaunch={launch} />
  }
  const renderBlock = (b: Block): React.ReactNode => {
    switch (b.type) {
      case 'widget':
        return settings[WIDGET_SWITCH[b.id]] === true ? (
          <div className="block-gap">{renderWidget(b.id, b.size ?? 'm')}</div>
        ) : null
      case 'shelf':
        return work ? null : renderShelf(b.id)
      case 'recent':
        return settings.showRecent && (recent.length > 0 || recentFiles.length > 0) ? (
          <RecentRow
            items={recent}
            habits={habits}
            files={recentFiles}
            launchingId={launchingId}
            onLaunch={launch}
            onContext={noop}
            onFileContext={noop}
          />
        ) : null
      case 'web':
        if (work) return null
        return (
          <div className="block-gap">
            <Card title={b.name}>
              <p className="flex items-center gap-2 text-[12.5px] text-ink-faint">
                <Globe size={14} /> Web panels show in Nova’s main window.
              </p>
            </Card>
          </div>
        )
      default:
        return null
    }
  }
  const renderColumn = (col: Column): React.ReactNode[] => {
    const nodes: React.ReactNode[] = []
    let run: Section[] = []
    const flush = (): void => {
      if (!run.length) return
      nodes.push(
        <Board
          key={`run:${run[0].id}`}
          sections={run}
          editing={false}
          // No "+ Add" here: adding tiles happens in the hub.
          searching
          launchingId={launchingId}
          onLaunch={launch}
          onContext={noop}
          onAdd={noop}
          onSectionsChange={noop}
          onRemoveItem={noop}
          onEditItem={noop}
          onNewSection={noop}
          onRename={noop}
          onLayout={noop}
          onMove={noop}
          onDelete={noop}
        />
      )
      run = []
    }
    for (const b of col.blocks) {
      if (b.type === 'section') {
        const s = shownById.get(b.id)
        if (s?.items.length) run.push(s) // an empty section is only an "add something" slot
        continue
      }
      flush()
      nodes.push(<Fragment key={blockKey(b)}>{renderBlock(b)}</Fragment>)
    }
    flush()
    return nodes
  }

  return (
    <RunningIds.Provider value={running}>
      <LibraryContext.Provider value={libraryInfo}>
        <GameStatsContext.Provider value={gameStats}>
          <GamebookContext.Provider value={gamebook}>
            <ClockContext.Provider value={clock}>
              <div className="app-shell side-shell flex h-full flex-col">
                <header className="flex shrink-0 items-end justify-between gap-8 px-10 pb-6 pt-8">
                  <Clock name={settings.userName.trim()} />
                  <div className="flex w-[440px] max-w-full flex-col items-end gap-3">
                    <NowPlaying prefs={mediaPrefs} />
                    {page && pages.length > 1 && (
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                        {page.name}
                      </span>
                    )}
                  </div>
                </header>
                <div className="page-area min-h-0 flex-1 pb-6 pl-10 pr-8">
                  {page && (
                    <TileIconSize.Provider value={TILE_ICON_SIZE[settings.tileSize]}>
                      <FolderPeekProvider onOpenFolder={launch}>
                        <div className="page-cols">
                          {/* Empty columns (drop targets in the hub's edit mode) give their room away. */}
                          {page.columns
                            .filter((col) => col.blocks.length > 0)
                            .map((col) => (
                              <div
                                key={col.id}
                                className={`page-col page-col-${col.width} scroll-area`}
                              >
                                {renderColumn(col)}
                              </div>
                            ))}
                        </div>
                      </FolderPeekProvider>
                    </TileIconSize.Provider>
                  )}
                </div>
                <AnimatePresence>
                  {openStack && stackOpen && (
                    <StackPopover
                      key={openStack.id}
                      stack={openStack}
                      anchor={stackOpen.rect}
                      onLaunch={launch}
                      onContext={noop}
                      onClose={closeStack}
                    />
                  )}
                </AnimatePresence>
                <Toast toast={toast} onHide={hide} />
              </div>
            </ClockContext.Provider>
          </GamebookContext.Provider>
        </GameStatsContext.Provider>
      </LibraryContext.Provider>
    </RunningIds.Provider>
  )
}
