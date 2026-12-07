import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Clock3,
  Eye,
  EyeOff,
  FolderSearch,
  Info,
  Layers,
  ListMinus,
  LogOut,
  ListPlus,
  PanelBottom,
  PanelBottomClose,
  Pencil,
  Pin,
  Play,
  Plus,
  Settings2,
  Timer,
  Trash2
} from 'lucide-react'
import { CloseAskDialog } from './components/CloseAsk'
import { ShortcutSheet } from './components/ShortcutSheet'
import { WhatsNewCard } from './components/WhatsNew'
import { FolderPeekProvider } from './components/FolderPeek'
import { StackPopover } from './components/StackPopover'
import { ShelfEditor, WidgetColumn, type BoardPiece } from './components/WidgetBoard'
import { Card } from './components/Widgets'
import {
  addToStack,
  insertTile,
  locateTile,
  moveOutOfStack,
  removeTile,
  reorderStack,
  restoreStack,
  stackAlone,
  stackNames,
  unstack,
  withChildren
} from '@shared/stacks'
import { WHATS_NEW } from './lib/whatsNew'
import { ARROW_DIRECTIONS, moveFocus } from './lib/boardNav'
import { useRecentFiles } from './state/files'
import { reservedShortcuts } from './lib/shortcuts'
import { useDockOpen } from './state/dock'
import { Intro } from './components/Intro'
import { useSpotlight } from './state/useSpotlight'
import { clockFormat, greetingLine, markIntroPlayed, shouldPlayIntro } from './lib/time'
import { ClockContext } from './state/clock'
import type {
  AppInfo,
  FileEntry,
  GameEvent,
  LaunchItem,
  LibraryGame,
  Section,
  Settings,
  ShelfId,
  StartApp,
  WidgetId,
  WidgetSize,
  TimerState,
  UpdateStatus
} from '@shared/types'
import { UpdateNotice } from './components/UpdateNotice'
import { webTarget } from '@shared/search'
import { filterSections, findOnPc, foundKey, recentItems } from './lib/search'
import { RecentRow, SmartRow, WebSearchRow } from './components/SearchExtras'
import { eventConfirmation, reminderNow, smartQuery, type SmartAction } from './lib/smart'
import { libraryKeyOf } from '@shared/games'
import { TitleBar } from './components/TitleBar'
import { Header } from './components/Header'
import { Board } from './components/Tiles'
import { FocusWidget, NotesWidget, StatsWidget } from './components/Widgets'
import { ScreenTimeWidget } from './components/ScreenTime'
import { EventsWidget } from './components/Events'
import { CapturesWidget } from './components/Captures'
import { RecapCard } from './components/SessionRecap'
import { PeriodCards } from './components/WeekCard'
import { resolveAskNow, type RecapPeriod } from './lib/recap'
import { AlmostDone } from './components/AlmostDone'
import { GameSpotlight } from './components/GameSpotlight'
import {
  GameStatsContext,
  LibraryContext,
  RunningIds,
  StackNames,
  useDownloads,
  useGameStats,
  useLibraryInfo,
  useRunning
} from './state/board'
import { UpNextShelf } from './components/UpNext'
import { ConfirmDialog } from './components/Modal'
import { ContextMenu, type MenuEntry } from './components/ContextMenu'
import { Toast } from './components/Toast'
import { NewProfileDialog, ProfileChip } from './components/ProfileMenu'
import { activeProfileOf, allItems } from '@shared/profiles'
import { distractingByDefault, isDistraction, workModeReason, workSections } from '@shared/workMode'
import { useTimerState } from './state/timer'
import type { WelcomePicks } from './components/Welcome'
import {
  loadAdd,
  loadEdit,
  loadGame,
  loadGroup,
  loadRewind,
  loadSettings,
  loadWelcome,
  preloadDialogs
} from './lib/dialogs'
import { useLatch } from './state/latch'
import { useHabits } from './state/habits'
import { useToast } from './state/useToast'
import { newId, useNova } from './state/useNova'
import { TileIconSize } from './state/tileSize'
import { withDefaults } from '@shared/settings'
import { iconUrl, TILE_ICON_SIZE } from './lib/visuals'
import { lookOf } from '@shared/theme'
import { useArtPalette } from './state/palette'
import { NOT_A_GAME, pinnedByKey, spotlightGame } from './lib/library'

const isPathTarget = (t: string): boolean => /^([a-z]:\\|\\\\)/i.test(t)

const NO_STACKS: ReadonlyMap<string, string> = new Map()

// Widget edit mode (2.6): each widget's name and the show* switch that hides it.
const WIDGETS: Record<WidgetId, { name: string; on: keyof Settings }> = {
  stats: { name: 'System', on: 'showStats' },
  timer: { name: 'Focus timer', on: 'showTimer' },
  events: { name: 'Events & reminders', on: 'showEvents' },
  screenTime: { name: 'Screen time', on: 'showScreenTime' },
  captures: { name: 'Screenshots & clips', on: 'showCaptures' },
  notes: { name: 'To-do & notes', on: 'showNotes' }
}
const SHELVES: Record<ShelfId, { name: string; hint: string }> = {
  period: { name: 'Your week & Rewind', hint: 'Monday’s recap of last week, and each month’s Rewind' },
  recap: { name: 'Session recap', hint: 'After you play: time, unlocks, screenshots' },
  spotlight: { name: 'Game spotlight', hint: 'The game you played last, or Surprise me' },
  upNext: { name: 'Up next', hint: 'Games you tagged Playing or Up next' },
  almost: { name: 'Almost 100%', hint: 'Games close to every achievement' }
}

// Loaded on first use (lib/dialogs.ts). Each mounts the first time it opens and then stays mounted.
const SettingsDialog = lazy(() => loadSettings().then((m) => ({ default: m.SettingsDialog })))
const AddDialog = lazy(() => loadAdd().then((m) => ({ default: m.AddDialog })))
const EditDialog = lazy(() => loadEdit().then((m) => ({ default: m.EditDialog })))
const GroupDialog = lazy(() => loadGroup().then((m) => ({ default: m.GroupDialog })))
const Welcome = lazy(() => loadWelcome().then((m) => ({ default: m.Welcome })))
const GamePage = lazy(() => loadGame().then((m) => ({ default: m.GamePage })))
const Rewind = lazy(() => loadRewind().then((m) => ({ default: m.Rewind })))

function App(): React.JSX.Element {
  const { config, error, actions } = useNova()
  const { toast, show, hide } = useToast()
  const [query, setQuery] = useState('')
  const [selIndex, setSelIndex] = useState(0)
  const [editing, setEditing] = useState(false)
  const [addTo, setAddTo] = useState<Section | null>(null)
  const [editItem, setEditItem] = useState<LaunchItem | null>(null)
  const [menu, setMenu] = useState<{ item: LaunchItem; x: number; y: number } | null>(null)
  // 2.6 stacks: the open stack popover (its tile's place on screen) and the "Add to stack" picker.
  const [stackOpen, setStackOpen] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [stackPick, setStackPick] = useState<{ item: LaunchItem; x: number; y: number } | null>(
    null
  )
  const [deleteSection, setDeleteSection] = useState<Section | null>(null)
  const [launchingId, setLaunchingId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The lazy dialogs mount on first open (and stay, for their close animation).
  const settingsMounted = useLatch(settingsOpen)
  const addMounted = useLatch(!!addTo)
  const editMounted = useLatch(!!editItem && editItem.kind !== 'group')
  const groupMounted = useLatch(editItem?.kind === 'group')
  const [settingsFocus, setSettingsFocus] = useState<string | null>(null)
  const [newProfileOpen, setNewProfileOpen] = useState(false)
  // 2.3: when the search was typed (reminders count from there), the close question, the shortcut sheet, and the
  // right-click menu of a recent file.
  const [queryAt, setQueryAt] = useState(0)
  const [closeAsk, setCloseAsk] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [fileMenu, setFileMenu] = useState<{ file: FileEntry; x: number; y: number } | null>(null)
  const [clockMenu, setClockMenu] = useState<{ x: number; y: number } | null>(null)
  // 2.4: the game page (a library key) and its lazy chunk.
  const [gamePage, setGamePage] = useState<string | null>(null)
  const gameMounted = useLatch(!!gamePage)
  // 2.5: the Rewind story (a week, month or year) and its lazy chunk.
  const [story, setStory] = useState<RecapPeriod | null>(null)
  const storyMounted = useLatch(!!story)
  const closeStory = useCallback(() => setStory(null), [])
  const storyGame = useCallback((key: string) => {
    setStory(null)
    setGamePage(key)
  }, [])
  const searchRef = useRef<HTMLInputElement>(null)
  const logoRef = useRef<HTMLSpanElement>(null)

  // Settings with defaults filled in; the look (accent, glass, tile size) is applied as CSS variables.
  const settings = useMemo(() => withDefaults(config?.settings), [config?.settings])
  // Version, shortcut status, and Windows' own 12/24-hour format (the clock's "Auto"), read once from main. Read
  // again when the shortcut sheet opens, so "another app has it" is current.
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  useEffect(() => {
    window.api
      .getAppInfo()
      .then(setAppInfo)
      .catch(() => {})
  }, [shortcutsOpen])
  const windows24h = appInfo?.windows24h ?? null
  const clock = useMemo(
    () => clockFormat(settings.clockHours, settings.clockSeconds, windows24h),
    [settings.clockHours, settings.clockSeconds, windows24h]
  )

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
  // Startup timing marks (nova:config → nova:hub = the hub's first render + commit; nova:hub-frame = next frame).
  useLayoutEffect(() => {
    if (!contentVisible || performance.getEntriesByName('nova:hub').length) return
    performance.mark('nova:hub')
    requestAnimationFrame(() => {
      performance.mark('nova:hub-frame')
      requestAnimationFrame(() => performance.mark('nova:hub-frame2'))
    })
  }, [contentVisible])
  // A few seconds after startup, fetch the lazy dialogs while nothing else is happening.
  useEffect(() => {
    if (boot !== 'ready') return
    let idle = 0
    const timer = setTimeout(() => {
      idle = window.requestIdleCallback(preloadDialogs, { timeout: 10_000 })
    }, 3000)
    return () => {
      clearTimeout(timer)
      if (idle) window.cancelIdleCallback(idle)
    }
  }, [boot])
  // The Now playing card's art colors while it's up (2.6, the adaptive accent).
  const [mediaPalette, setMediaPalette] = useState<[string, string] | null>(null)
  const mediaPrefs = useMemo(
    () => ({
      enabled: settings.showMedia,
      style: settings.mediaStyle,
      hold: settings.mediaHold,
      glow: settings.mediaGlow,
      onPalette: setMediaPalette
    }),
    [settings.showMedia, settings.mediaStyle, settings.mediaHold, settings.mediaGlow]
  )
  const introGreeting = greetingLine(settings.userName.trim())
  const profile = config ? activeProfileOf(config) : null
  // The look in use (2.6): the active profile's theme, else Settings → Look.
  const look = lookOf(config)
  const { tint, surface, backgroundImage, backgroundBlur } = look
  const lookLoaded = !!config

  useSpotlight()

  useEffect(() => {
    if (error) show({ message: error, tone: 'error' }, 6000)
  }, [error, show])

  // A downloaded update: a notice that stays until the user picks Restart now or Later; after Later, a title-bar
  // button keeps it one click away. (It also installs by itself the next time Nova quits.) Asks for the current
  // status too, so a reload doesn't lose an update that finished before this page subscribed.
  const [update, setUpdate] = useState<{ version: string; later: boolean } | null>(null)
  useEffect(() => {
    const take = (s: UpdateStatus): void => {
      if (s.state === 'ready')
        setUpdate((u) => (u?.version === s.version ? u : { version: s.version, later: false }))
    }
    window.api
      .getUpdateStatus()
      .then(take)
      .catch(() => {})
    return window.api.onUpdateStatus(take)
  }, [])

  // Once the layout is loaded, read the Steam/Epic libraries and give pinned games their cover art.
  const [library, setLibrary] = useState<LibraryGame[]>([])
  const loaded = !!config
  const running = useRunning(loaded && settings.showRunning)
  const gameStats = useGameStats(loaded, settings.showAchievements)
  useEffect(() => {
    if (!loaded) return
    window.api
      .scanGames()
      .then((games) => {
        setLibrary(games)
        actions.attachGameArt(games)
      })
      .catch(() => {})
    // Main rescans in the background after starting from its disk cache; a new or removed game shows up here.
    return window.api.onGamesChanged((games) => {
      setLibrary(games)
      actions.attachGameArt(games)
    })
  }, [loaded, actions])
  const downloads = useDownloads(loaded && library.some((g) => g.source === 'steam'))
  const libraryInfo = useLibraryInfo(library, downloads, config?.games)
  const upNextKeys = useMemo(
    () => Object.keys(config?.games ?? {}).filter((k) => config?.games?.[k]?.status === 'next'),
    [config?.games]
  )

  const sections = useMemo(() => config?.sections ?? [], [config])
  const searching = !editing && query.trim().length > 0

  // Work Mode (the profile's own setting, or a focus round): games and other distractions step aside.
  // Edit mode still shows every tile (dimmed), so rearranging never drops the hidden ones.
  const timer = useTimerState()
  const workReason = workModeReason(config, timer)
  const work = workReason !== null
  const shownSections = useMemo(() => (work ? workSections(sections) : sections), [work, sections])

  // Adaptive accent (2.6, Settings → Look → Follow the art): the album art while the Now playing card is up, else
  // the cover of the game the spotlight would show (not in Work Mode), else the theme's accent.
  const follow = settings.accentFollow
  const featuredArt = useMemo(() => {
    if (!follow || work || !library.length) return undefined
    const pinned = pinnedByKey(sections, library)
    const game = spotlightGame(
      library.filter((g) => !NOT_A_GAME.test(g.name)),
      pinned,
      running,
      (key) =>
        Math.max(gameStats.stats[key]?.lastPlayed ?? 0, pinned.get(key)?.lastLaunchedAt ?? 0)
    )
    return game?.cover || game?.icon || undefined
  }, [follow, work, sections, library, running, gameStats.stats])
  const coverPalette = useArtPalette(featuredArt)
  const adaptive = follow ? (mediaPalette ?? coverPalette) : null
  const [accentA, accentB] = adaptive ?? look.accent
  // The dock and the Quick bar follow the hub's choice (main passes it on).
  const adaptiveKey = adaptive ? adaptive.join(',') : ''
  useEffect(() => {
    window.api.setAdaptiveAccent(adaptiveKey ? (adaptiveKey.split(',') as [string, string]) : null)
  }, [adaptiveKey])

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--accent', accentA)
    root.style.setProperty('--accent-2', accentB)
    root.style.setProperty('--tint', String(tint))
    root.dataset.tiles = settings.tileSize
    // Image without a picture yet looks like Solid (the window uses the solid material for both).
    const image = surface === 'image' && !!backgroundImage
    root.dataset.surface = image ? 'image' : surface === 'image' ? 'solid' : surface
    if (image) root.style.setProperty('--wallpaper', `url("${iconUrl(backgroundImage)}")`)
    else root.style.removeProperty('--wallpaper')
    root.style.setProperty('--wall-blur', `${backgroundBlur}px`)
    // From now on accent / darkness changes fade (main.css); not before the saved look is on.
    if (!lookLoaded || root.dataset.lookReady) return
    const t = setTimeout(() => (root.dataset.lookReady = '1'), 150)
    return () => clearTimeout(t)
  }, [lookLoaded, accentA, accentB, tint, settings.tileSize, surface, backgroundImage, backgroundBlur])

  // Search also covers apps and games on the PC that aren't pinned (the Start menu list is read once, on the
  // first search, from the main process's cache).
  const [pcApps, setPcApps] = useState<StartApp[] | null>(null)
  useEffect(() => {
    if (!searching || pcApps) return
    window.api
      .scanApps()
      .then(setPcApps)
      .catch(() => setPcApps([]))
  }, [searching, pcApps])

  // Search results from inside a stack say which one ("in Games").
  const inStack = useMemo(
    () => (searching ? stackNames(sections) : NO_STACKS),
    [searching, sections]
  )
  // The open stack, as it is now (null once it's gone).
  // As the board shows it: in Work Mode only the tiles it keeps (the stack editor still gets all of them).
  const openStack = useMemo(() => {
    const it = stackOpen ? locateTile(editing ? sections : shownSections, stackOpen.id)?.item : null
    return it?.kind === 'stack' ? it : null
  }, [stackOpen, editing, sections, shownSections])
  const closeStack = useCallback(() => setStackOpen(null), [])

  // Widget edit mode (2.6): the column's widgets and the games shelves, in their saved order.
  const widgetPieces = useMemo(
    (): BoardPiece<WidgetId>[] =>
      settings.widgetOrder.map((id) => ({
        id,
        name: WIDGETS[id].name,
        shown: settings[WIDGETS[id].on] === true
      })),
    [settings]
  )
  const shelfShown = (id: ShelfId): boolean =>
    id === 'period'
      ? settings.showWeekly || settings.showRewind
      : id === 'recap'
        ? settings.showRecap
        : id === 'spotlight'
          ? settings.showSpotlight
          : id === 'upNext'
            ? settings.showUpNext
            : settings.showAchievements
  const shelfPieces: BoardPiece<ShelfId>[] = settings.shelfOrder.map((id) => ({
    id,
    ...SHELVES[id],
    shown: shelfShown(id)
  }))
  const showShelf = (id: ShelfId, on: boolean): void =>
    actions.updateSettings(
      id === 'period'
        ? { showWeekly: on, showRewind: on }
        : id === 'recap'
          ? { showRecap: on }
          : id === 'spotlight'
            ? { showSpotlight: on }
            : id === 'upNext'
              ? { showUpNext: on }
              : { showAchievements: on }
    )
  const setWidgetSize = (id: WidgetId, size: WidgetSize): void => {
    const next = { ...settings.widgetSize, [id]: size }
    if (size === 'm') delete next[id]
    actions.updateSettings({ widgetSize: next })
  }
  const inStackNow = (id: string): boolean => !!config && !!locateTile(config.sections, id)?.stack
  // The stack being edited, live (its tiles change at once in the editor).
  const editStackTiles = useMemo(() => {
    if (editItem?.kind !== 'stack' || !config) return undefined
    const it = locateTile(config.sections, editItem.id)?.item
    return it?.kind === 'stack' ? (it.items ?? []) : []
  }, [editItem, config])
  const stackChoices = useMemo(
    () => sections.flatMap((s) => s.items.filter((i) => i.kind === 'stack')),
    [sections]
  )

  const visible = useMemo(() => {
    if (!searching) return editing ? sections : shownSections
    const pinned = filterSections(shownSections, query)
    const found = findOnPc(query, sections, pcApps ?? [], work ? [] : library).filter(
      (i) => !work || !isDistraction(i)
    )
    return found.length
      ? [...pinned, { id: '__found', title: 'On this PC', layout: 'tiles' as const, items: found }]
      : pinned
  }, [sections, shownSections, editing, work, query, searching, pcApps, library])
  const results = useMemo(
    () => (searching ? visible.flatMap((s) => s.items) : []),
    [visible, searching]
  )
  const web = searching ? webTarget(query, settings.searchEngine) : null

  // Smart search (math, conversions, commands): first in the results, or right after the tiles for bare commands.
  const smart = useMemo(
    () =>
      searching && config
        ? smartQuery(query, {
            profiles: config.profiles,
            activeProfile: config.activeProfile,
            workMode: !!activeProfileOf(config).workMode,
            clockSeconds: settings.clockSeconds,
            groups: allItems(config).filter((i) => i.kind === 'group'),
            hasDock: true,
            hasScreenTime: settings.showScreenTime,
            hasTimer: true,
            now: queryAt,
            hourCycle: clock.hourCycle
          })
        : null,
    [
      searching,
      query,
      config,
      settings.showScreenTime,
      settings.clockSeconds,
      queryAt,
      clock.hourCycle
    ]
  )
  const smartAt = smart ? (smart.top ? 0 : results.length) : -1
  const resultCount = results.length + (smart ? 1 : 0) + (web ? 1 : 0)
  const selIdx = resultCount ? Math.min(selIndex, resultCount - 1) : 0
  const smartSelected = !!smart && selIdx === smartAt
  const itemIdx = smart?.top ? selIdx - 1 : selIdx
  const selected =
    !smartSelected && itemIdx >= 0 && itemIdx < results.length ? results[itemIdx] : undefined
  const webSelected = !!web && selIdx === resultCount - 1

  const habits = useHabits(loaded && settings.showRecent)
  const recent = useMemo(
    () => (settings.showRecent ? recentItems(shownSections, 8, habits) : []),
    [shownSections, settings.showRecent, habits]
  )
  const recentFiles = useRecentFiles(loaded && settings.showRecent && settings.showRecentFiles)

  const runWebSearch = (): void => {
    if (!web) return
    window.api
      .webSearch(query)
      .then((ok) => {
        if (!ok) return
        show(
          {
            message: web.isSite
              ? `${web.label}…`
              : `Searching ${web.short.replace(/^Search /, '')}…`,
            tone: 'success'
          },
          1600
        )
        setQuery('')
      })
      .catch(() => {})
  }

  const runSmart = (): void => {
    if (!smart) return
    if (smart.kind !== 'action') {
      if (!smart.copy) return
      navigator.clipboard
        .writeText(smart.copy)
        .then(() => show({ message: `Copied ${smart.copy}`, tone: 'success' }, 1600))
        .catch(() => show({ message: 'Couldn’t copy that.', tone: 'error' }, 3000))
      return
    }
    runAction(smart.action)
  }

  /** A smart search command, or one from the Quick bar / a jump list entry (every HubCommand is a SmartAction). */
  const runAction = (a: SmartAction): void => {
    const done = (message: string): void => {
      show({ message, tone: 'success' }, 1800)
      setQuery('')
    }
    switch (a.type) {
      case 'shortcuts':
        setQuery('')
        setShortcutsOpen(true)
        break
      case 'event': {
        const r = reminderNow(query, a)
        const event: GameEvent = { ...r.event, id: newId() }
        actions.saveEvent(event)
        show(
          {
            message: eventConfirmation(event, r.at, r.now, clock.hourCycle),
            tone: 'success',
            action: { label: 'Undo', run: () => void actions.removeEvent(event.id) }
          },
          4500
        )
        setQuery('')
        break
      }
      case 'settings':
        setQuery('')
        openSettings()
        break
      case 'storage':
        setQuery('')
        openSettings('storage')
        break
      case 'edit':
        setQuery('')
        setEditing(true)
        break
      case 'dock':
        setQuery('')
        window.api.toggleDock()
        break
      case 'screen-time':
        setQuery('')
        setTimeout(
          () =>
            document.getElementById('widget-screen-time')?.scrollIntoView({ behavior: 'smooth' }),
          60
        )
        break
      case 'profile':
        setQuery('')
        switchProfile(a.id)
        break
      case 'work-mode':
        setQuery('')
        setProfileWork(a.on)
        break
      case 'clock-seconds':
        actions.updateSettings({ clockSeconds: a.on })
        done(a.on ? 'The clock shows seconds' : 'Seconds hidden')
        break
      case 'timer':
        window.api.timerControl(a.command)
        done(
          {
            start: 'Focus timer started',
            pause: 'Focus timer paused',
            reset: 'Focus timer reset',
            skip: 'Skipped ahead'
          }[a.command]
        )
        break
      case 'focus':
        // Reset first so the new lengths apply, then start (IPC keeps this order).
        window.api.timerControl('reset')
        actions.updateSettings({ timerPreset: a.preset, showTimer: true })
        window.api.timerControl('start')
        done(`Focusing for ${a.preset.split('/')[0]} minutes`)
        break
      case 'todo':
        window.api
          .addTodo(a.text)
          .then(() => done(`Added to your to-do list: ${a.text}`))
          .catch(() => show({ message: 'Couldn’t save that.', tone: 'error' }, 3000))
        break
      case 'note':
        window.api
          .appendNote(a.text)
          .then(() => done('Added to your notes'))
          .catch(() => show({ message: 'Couldn’t save that.', tone: 'error' }, 3000))
        break
      case 'group': {
        const group = config && allItems(config).find((i) => i.id === a.id)
        if (group) void launch(group)
        break
      }
      case 'recap':
        setQuery('')
        setStory(resolveAskNow(a.period))
        break
      case 'copy-shot':
        setQuery('')
        window.api
          .copyLastShot()
          .then((r) =>
            r.ok
              ? show(
                  { message: `Screenshot copied${r.game ? ` · ${r.game}` : ''}`, tone: 'success' },
                  2200
                )
              : show({ message: 'No screenshot to copy yet.', tone: 'error' }, 3000)
          )
          .catch(() => show({ message: 'Couldn’t copy that.', tone: 'error' }, 3000))
        break
    }
  }

  const changeQuery = (q: string): void => {
    setQuery(q)
    setQueryAt(Date.now())
    setSelIndex(0)
  }

  // Keep the dialog's section in sync with live edits (e.g. "Added" markers after adding).
  const addSection = addTo ? (sections.find((s) => s.id === addTo.id) ?? addTo) : null
  // Game events can point at a pinned game in any profile.
  const pinnedGames = useMemo(
    () =>
      config
        ? allItems(config).filter((i) => i.kind === 'game' || !!libraryInfo.keyOf(i.target))
        : [],
    [config, libraryInfo]
  )

  const launch = useCallback(
    async (item: LaunchItem) => {
      // A stack opens its popover (or closes it when it's already open).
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
      const r = found
        ? await window.api.launchFound(found.kind, found.key)
        : await window.api.launch(item.id)
      if (r.ok) {
        if (!found) actions.recordLaunch(item.id, r.newTarget)
        if (item.kind === 'group') groupNames.current.set(item.id, item.name)
        const count = item.kind === 'group' ? ` (${item.steps?.length ?? 0})` : ''
        if (r.note) show({ message: `Opening ${item.name}. ${r.note}` }, 5000)
        else show({ message: `Opening ${item.name}${count}…`, tone: 'success' }, 1600)
        setQuery('')
      } else {
        show({ message: `Couldn’t open ${item.name}. ${r.error}`, tone: 'error' }, 5000)
      }
    },
    [actions, show]
  )
  // Stable, so the memoized board tiles don't re-render for it.
  const openMenu = useCallback(
    (item: LaunchItem, x: number, y: number) => setMenu({ item, x, y }),
    []
  )

  // A launch group reports when it's done: say what opened (and what couldn't be).
  const groupNames = useRef(new Map<string, string>())
  useEffect(
    () =>
      window.api.onGroupProgress((p) => {
        if (!p.finished) return
        const name = groupNames.current.get(p.id) ?? 'Group'
        const failed = p.failed ?? []
        if (failed.length)
          show(
            {
              message: `${name}: opened ${p.total - failed.length} of ${p.total}. Couldn’t open ${failed.join(', ')}.`,
              tone: 'error'
            },
            6000
          )
        else show({ message: `${name}: opened all ${p.total}`, tone: 'success' }, 2200)
      }),
    [show]
  )

  // The Quick bar or a jump list entry asks the hub for something (main has already brought Nova forward).
  const runActionRef = useRef<(a: SmartAction) => void>(() => {})
  useEffect(() => {
    runActionRef.current = runAction
  })
  useEffect(() => window.api.onHubCommand((c) => runActionRef.current(c)), [])
  // A tile opened from the dock, the Quick bar, its own shortcut or the jump list counts for Jump back in too.
  useEffect(
    () => window.api.onItemLaunched((l) => actions.recordLaunch(l.id, l.newTarget)),
    [actions]
  )
  // A Steam game unlocked achievements while Nova is on screen (2.5): one toast, never a Windows notification.
  useEffect(
    () =>
      window.api.onUnlocked((n) => {
        const what =
          n.names.length === 1
            ? `Unlocked ${n.names[0]}`
            : `Unlocked ${n.names.length} in ${n.game}: ${n.names.slice(-2).join(', ')}${n.names.length > 2 ? '…' : ''}`
        show(
          {
            message: `${what} · ${n.done}/${n.total}`,
            tone: 'success',
            action: { label: 'Details', run: () => setGamePage(n.key) }
          },
          7000
        )
      }),
    [show]
  )
  // The close button while Nova has background work to do: ask once (src/main/behavior.ts).
  useEffect(() => window.api.onCloseAsk(() => setCloseAsk(true)), [])
  const answerClose = (choice: 'tray' | 'quit'): void => {
    setCloseAsk(false)
    // Saved first (IPC keeps the order), so main already knows the answer when it hides or closes.
    actions.updateSettings({ closeAsked: true, closeToTray: choice === 'tray' })
    window.api.closeChoice(choice)
    if (choice === 'tray')
      show({ message: 'Nova is in the tray now: reminders keep working', tone: 'success' }, 3000)
  }

  // What's new, once per update. A fresh install (still on the welcome) and versions without notes are marked
  // as seen quietly.
  const version = appInfo?.version ?? ''
  const whatsNew = version && settings.seenVersion !== version ? WHATS_NEW[version] : undefined
  const freshInstall =
    !settings.welcomed && sections.every((s) => s.items.every((i) => i.kind === 'path'))
  const quietlySeen = !!version && settings.seenVersion !== version && (!whatsNew || freshInstall)
  useEffect(() => {
    if (quietlySeen && config) actions.updateSettings({ seenVersion: version })
  }, [quietlySeen, version, config, actions])

  const tiles = useMemo(() => (config ? allItems(config) : []), [config])
  const shortcutScope = useMemo(
    () => ({ tiles, reserved: reservedShortcuts(settings) }),
    [tiles, settings]
  )
  const dockOpen = useDockOpen()
  const inDock = (id: string): boolean => settings.dockItems.includes(id)
  const toggleInDock = (item: LaunchItem): void => {
    const ids = inDock(item.id)
      ? settings.dockItems.filter((x) => x !== item.id)
      : [...settings.dockItems, item.id].slice(0, 12)
    actions.updateSettings({ dockItems: ids })
    show(
      {
        message: inDock(item.id)
          ? `Removed ${item.name} from the dock`
          : `${item.name} is in the dock now`,
        tone: 'success'
      },
      1800
    )
  }

  // Work Mode controls: the current profile's switch, and a tile's own choice (cleared when it matches the default).
  const setProfileWork = (on: boolean): void => {
    if (!profile) return
    actions.updateProfile(profile.id, { workMode: on || undefined })
    show(
      {
        message: on
          ? `Work Mode on for ${profile.name}: games and distractions are hidden`
          : `Work Mode off for ${profile.name}`,
        tone: 'success'
      },
      2400
    )
  }
  const setTileWork = (item: LaunchItem, hide: boolean): void => {
    actions.updateItem(item.id, {
      workMode: hide === distractingByDefault(item) ? undefined : hide ? 'hide' : 'show'
    })
    show(
      {
        message: hide
          ? `${item.name} is hidden in Work Mode`
          : `${item.name} stays visible in Work Mode`,
        tone: 'success'
      },
      2000
    )
  }

  // A focus round that turns Work Mode on says so when it starts (not when the profile already has it on).
  const focusWork = useRef({ on: settings.workDuringFocus, profileWork: !!profile?.workMode })
  useEffect(() => {
    focusWork.current = { on: settings.workDuringFocus, profileWork: !!profile?.workMode }
  })
  useEffect(() => {
    let last: TimerState['phase'] | null = null
    window.api
      .getTimer()
      .then((t) => {
        if (last === null) last = t.phase
      })
      .catch(() => {})
    return window.api.onTimer((t) => {
      const was = last
      last = t.phase
      const { on, profileWork } = focusWork.current
      if (t.phase === 'focus' && was !== null && was !== 'focus' && on && !profileWork)
        show(
          {
            message: 'Work Mode is on until your break: games and distractions are hidden',
            tone: 'success'
          },
          3200
        )
    })
  }, [show])

  const removeEventWithUndo = useCallback(
    (ev: GameEvent) => {
      const removed = actions.removeEvent(ev.id)
      if (!removed) return
      show({
        message: `Removed ${ev.name}`,
        action: { label: 'Undo', run: () => actions.restoreEvent(removed.index, removed.event) }
      })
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
          run: () => actions.restoreItem(removed.place, removed.item)
        }
      })
    },
    [actions, show]
  )

  // Stacks (2.6): every change says what happened and can be undone.
  const unstackWithUndo = useCallback(
    (stack: LaunchItem) => {
      const at = config ? locateTile(config.sections, stack.id) : null
      if (!at || at.item.kind !== 'stack') return
      const place = { sectionId: at.sectionId, index: at.index }
      actions.changeSections((s) => unstack(s, stack.id))
      show({
        message: `Unstacked ${stack.name}`,
        action: {
          label: 'Undo',
          run: () => actions.changeSections((s) => restoreStack(s, place, at.item))
        }
      })
    },
    [actions, config, show]
  )
  const moveOutWithUndo = (tile: LaunchItem): void => {
    const at = config ? locateTile(config.sections, tile.id) : null
    if (!at?.stack) return
    const stack = at.stack
    actions.changeSections((s) => moveOutOfStack(s, tile.id))
    show({
      message: `Moved ${tile.name} out of ${stack.name}`,
      action: {
        label: 'Undo',
        run: () =>
          actions.changeSections((s) =>
            restoreStack(s, { sectionId: at.sectionId, index: at.index }, stack)
          )
      }
    })
  }
  const putInStack = (tile: LaunchItem, stackId: string | null): void => {
    const at = config ? locateTile(config.sections, tile.id) : null
    if (!at || !config) return
    const before = at.stack
    const id = stackId ?? newId()
    const target = stackId ? locateTile(config.sections, stackId)?.item : null
    if (stackId && (!target || target.kind !== 'stack')) return
    const next = stackId
      ? addToStack(config.sections, tile.id, stackId)
      : stackAlone(config.sections, tile.id, id)
    if (next === config.sections) {
      show({ message: `${target?.name ?? 'That stack'} is full`, tone: 'error' }, 2400)
      return
    }
    actions.changeSections(() => next)
    const name = target?.name ?? locateTile(next, id)?.item.name ?? 'a new stack'
    show(
      {
        message: stackId
          ? `Added ${tile.name} to ${name}`
          : `Made a stack with ${tile.name}: drag more tiles onto it in edit mode`,
        action: {
          label: 'Undo',
          run: () =>
            actions.changeSections((s) => {
              // Back where it was: into its old stack, or into the section.
              const r = removeTile(s, tile.id)?.sections ?? s
              return before
                ? restoreStack(r, { sectionId: at.sectionId, index: at.index }, before)
                : insertTile(r, { sectionId: at.sectionId, index: at.index }, tile)
            })
        }
      },
      5000
    )
  }
  const stackTileOp = (op: 'up' | 'down' | 'out' | 'remove', tile: LaunchItem): void => {
    if (op === 'out') return moveOutWithUndo(tile)
    if (op === 'remove') return removeWithUndo(tile)
    const at = config ? locateTile(config.sections, tile.id) : null
    if (!at?.stack || at.stackIndex === undefined) return
    const ids = (at.stack.items ?? []).map((k) => k.id)
    const to = at.stackIndex + (op === 'up' ? -1 : 1)
    if (to < 0 || to >= ids.length) return
    ;[ids[at.stackIndex], ids[to]] = [ids[to], ids[at.stackIndex]]
    actions.changeSections((s) => reorderStack(s, at.stack!.id, ids))
  }
  const removeOrUnstack = useCallback(
    (item: LaunchItem) => (item.kind === 'stack' ? unstackWithUndo(item) : removeWithUndo(item)),
    [removeWithUndo, unstackWithUndo]
  )
  // In Work Mode's edit view, "show" on a dimmed stack shows the tiles that made it hidden.
  const showInWork = (item: LaunchItem): void => {
    if (item.kind !== 'stack') return setTileWork(item, false)
    const patches: Record<string, Partial<LaunchItem>> = {}
    for (const k of item.items ?? [])
      if (isDistraction(k))
        patches[k.id] = { workMode: distractingByDefault(k) ? 'show' : undefined }
    actions.patchItems(patches)
    show({ message: `${item.name} stays visible in Work Mode`, tone: 'success' }, 2000)
  }

  // The side column's widgets and the games shelves, by id (WidgetColumn / the games banner put them in order).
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
            onSettings={actions.updateSettings}
          />
        )
      case 'events':
        return (
          <EventsWidget
            size={size}
            events={config?.events ?? []}
            work={work}
            games={pinnedGames}
            onSave={actions.saveEvent}
            onRemove={removeEventWithUndo}
            onPlay={launch}
          />
        )
      case 'screenTime':
        return <ScreenTimeWidget size={size} />
      case 'captures':
        if (!work) return <CapturesWidget size={size} />
        return editing ? (
          <Card title="Screenshots & clips">
            <p className="text-[12.5px] text-ink-faint">Hidden while Work Mode is on.</p>
          </Card>
        ) : null
      case 'notes':
        return <NotesWidget size={size} />
    }
  }
  const renderShelf = (id: ShelfId): React.ReactNode => {
    if (!shelfShown(id)) return null
    if (id === 'period')
      return <PeriodCards settings={settings} onOpen={setStory} onSeen={actions.updateSettings} />
    if (id === 'recap') return <RecapCard onLeftOff={actions.setLeftOff} />
    if (!library.length) return null
    if (id === 'spotlight')
      return (
        <GameSpotlight
          library={library}
          sections={sections}
          launchingId={launchingId}
          onLaunch={launch}
          upNext={upNextKeys}
          onDetails={setGamePage}
        />
      )
    if (id === 'upNext')
      return (
        <UpNextShelf
          library={library}
          sections={sections}
          games={config?.games}
          onLaunch={launch}
          onDetails={setGamePage}
        />
      )
    return <AlmostDone library={library} sections={sections} onLaunch={launch} />
  }

  const openSettings = (focus: string | null = null): void => {
    setSettingsFocus(focus)
    setSettingsOpen(true)
  }

  const switchProfile = (id: string): void => {
    const target = config?.profiles.find((p) => p.id === id)
    if (!target || id === config?.activeProfile) return
    setEditing(false)
    setQuery('')
    actions.switchProfile(id)
    show({ message: `Switched to ${target.name}`, tone: 'success' }, 1600)
  }

  // First run: a board with nothing but the default folder tiles gets the welcome setup.
  const needsWelcome =
    !!config && !settings.welcomed && sections.every((s) => s.items.every((i) => i.kind === 'path'))
  const showWelcome = needsWelcome && boot === 'ready' && previewKey === 0

  const anyDialogOpen =
    !!addTo ||
    !!editItem ||
    !!deleteSection ||
    settingsOpen ||
    newProfileOpen ||
    showWelcome ||
    boot !== 'ready' ||
    previewKey > 0

  // Keyboard: type anywhere to search, Ctrl+K focuses the search box, arrows move across the tiles, Ctrl+E edit
  // mode, Ctrl+, Settings, ? the shortcut sheet.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (anyDialogOpen || shortcutsOpen || closeAsk || stackOpen) return
      const target = e.target as HTMLElement
      const typing =
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
      const ctrl = e.ctrlKey || e.metaKey
      // (Not while typing a note: only from the board or the search box.)
      if (
        ctrl &&
        !e.altKey &&
        e.key.toLowerCase() === 'e' &&
        (!typing || target === searchRef.current)
      ) {
        e.preventDefault()
        setEditing((on) => !on)
        setQuery('')
        return
      }
      if (ctrl && !e.altKey && e.key === ',') {
        e.preventDefault()
        setSettingsFocus(null)
        setSettingsOpen(true)
        return
      }
      if (editing) return
      if (ctrl && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      if (typing || ctrl || e.altKey) return
      if (e.key === '?') {
        e.preventDefault()
        setShortcutsOpen(true)
        return
      }
      const dir = ARROW_DIRECTIONS[e.key]
      if (dir) {
        e.preventDefault()
        // Up from the top row goes back to the search box.
        if (!moveFocus(dir) && dir === 'up') searchRef.current?.focus()
        return
      }
      if (e.key.length === 1 && e.key !== ' ') searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [anyDialogOpen, editing, shortcutsOpen, closeAsk, stackOpen])

  const totalItems = sections.reduce((n, s) => n + s.items.length, 0)

  /** Pin an "On this PC" search result: games go to a covers section first, apps to a tiles section. */
  // A library game's extra menu entries: its page, and the Up next tag (2.4).
  const gameMenu = (item: LaunchItem): MenuEntry[] => {
    const key = libraryInfo.keyOf(item.target)
    if (!key || !library.some((g) => g.key === key)) return []
    const next = config?.games?.[key]?.status === 'next'
    return [
      { label: 'Details…', icon: Info, onSelect: () => setGamePage(key) },
      {
        label: next ? 'Remove from Up next' : 'Add to Up next',
        icon: next ? ListMinus : ListPlus,
        onSelect: () => {
          actions.setGameStatus(key, next ? null : 'next')
          show(
            {
              message: next ? `${item.name} left Up next` : `${item.name} is up next`,
              tone: 'success'
            },
            2200
          )
        }
      }
    ]
  }

  const pinTargets = (item: LaunchItem): Section[] => {
    const wantCovers = item.kind === 'game'
    return [...sections]
      .sort(
        (a, b) =>
          Number((b.layout === 'covers') === wantCovers) -
          Number((a.layout === 'covers') === wantCovers)
      )
      .slice(0, 4)
  }
  const pinFound = (item: LaunchItem, section: Section): void => {
    actions.addItems(section.id, [{ ...item, id: newId() }])
    show({ message: `Pinned ${item.name} to ${section.title}`, tone: 'success' })
  }

  const finishWelcome = ({ apps, games, sites }: WelcomePicks): void => {
    // Put picks into the matching section by name, creating it if the user already deleted it.
    const find = (re: RegExp, title: string, layout: Section['layout']): string =>
      sections.find((s) => s.layout === layout && re.test(s.title))?.id ??
      actions.addSection(title, layout)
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
    if (n)
      show(
        { message: `Pinned ${n} ${n === 1 ? 'item' : 'items'}. Welcome to Nova!`, tone: 'success' },
        3500
      )
  }

  return (
    <RunningIds.Provider value={running}>
      <LibraryContext.Provider value={libraryInfo}>
        <GameStatsContext.Provider value={gameStats}>
          <ClockContext.Provider value={clock}>
            <div className="app-shell flex h-full flex-col">
              <TitleBar
                editing={editing}
                onToggleEdit={() => {
                  setEditing((e) => !e)
                  setQuery('')
                }}
                onSettings={() => openSettings()}
                logoRef={logoRef}
                logoHidden={
                  boot === 'pending' || boot === 'intro' || boot === 'revealing' || previewKey > 0
                }
                updateReady={update?.later ? update.version : undefined}
                onShowUpdate={() => setUpdate((u) => u && { ...u, later: false })}
                extra={
                  <button
                    className={`icon-btn ${dockOpen ? 'icon-btn-on' : ''}`}
                    title={
                      dockOpen
                        ? 'Hide the mini dock'
                        : 'Show the mini dock (a small bar that floats over other windows)'
                    }
                    onClick={() => window.api.toggleDock()}
                  >
                    {dockOpen ? (
                      <PanelBottomClose size={16} strokeWidth={1.8} />
                    ) : (
                      <PanelBottom size={16} strokeWidth={1.8} />
                    )}
                  </button>
                }
                profile={
                  config && (
                    <ProfileChip
                      profiles={config.profiles}
                      active={config.activeProfile}
                      workReason={workReason}
                      onToggleWork={() => setProfileWork(!profile?.workMode)}
                      onSwitch={switchProfile}
                      onNew={() => setNewProfileOpen(true)}
                      onManage={() => openSettings('profiles')}
                    />
                  )
                }
              />

              {contentVisible && (
                <motion.div
                  className="flex min-h-0 flex-1 flex-col"
                  initial={
                    playedIntro
                      ? { opacity: 0, scale: 0.965, filter: 'blur(12px)' }
                      : { opacity: 0 }
                  }
                  animate={{
                    opacity: 1,
                    scale: 1,
                    filter: 'blur(0px)',
                    transitionEnd: { filter: 'none' }
                  }}
                  transition={{ duration: playedIntro ? 0.85 : 0.35, ease: [0.2, 0.8, 0.2, 1] }}
                >
                  <Header
                    name={settings.userName.trim()}
                    onClockMenu={(x, y) => setClockMenu({ x, y })}
                    media={mediaPrefs}
                    query={query}
                    onQuery={changeQuery}
                    onSubmit={() =>
                      smartSelected
                        ? runSmart()
                        : selected
                          ? launch(selected)
                          : webSelected && runWebSearch()
                    }
                    onMove={(d) => {
                      // ↓ in an empty search box steps down into the board.
                      if (!searching) {
                        if (d > 0) moveFocus('down')
                        return
                      }
                      setSelIndex(() =>
                        resultCount ? (selIdx + d + resultCount) % resultCount : 0
                      )
                    }}
                    topMatch={
                      smartSelected
                        ? smart?.title
                        : (selected?.name ?? (webSelected ? web?.short : undefined))
                    }
                    inputRef={searchRef}
                  />

                  <div className="flex min-h-0 flex-1 gap-7 pb-6 pl-10 pr-8">
                    <main className="scroll-area min-w-0 flex-1 pr-3">
                      <AnimatePresence initial={false}>
                        {config && !editing && !searching && whatsNew && !freshInstall && (
                          <WhatsNewCard
                            key="whats-new"
                            notes={whatsNew}
                            onTry={(q) => {
                              actions.updateSettings({ seenVersion: version })
                              changeQuery(q)
                              searchRef.current?.focus()
                            }}
                            onDismiss={() => actions.updateSettings({ seenVersion: version })}
                          />
                        )}
                        {config &&
                          !editing &&
                          !searching &&
                          (recent.length > 0 || recentFiles.length > 0) && (
                            <RecentRow
                              key="recent"
                              items={recent}
                              habits={habits}
                              files={recentFiles}
                              launchingId={launchingId}
                              onLaunch={launch}
                              onContext={openMenu}
                              onFileContext={(file, x, y) => setFileMenu({ file, x, y })}
                            />
                          )}
                      </AnimatePresence>
                      {smart?.top && (
                        <SmartRow result={smart} selected={smartSelected} onRun={runSmart} />
                      )}
                      {config && (
                        <TileIconSize.Provider value={TILE_ICON_SIZE[settings.tileSize]}>
                          <FolderPeekProvider onOpenFolder={launch}>
                            {editing && !searching && (
                              <ShelfEditor
                                pieces={shelfPieces}
                                order={settings.shelfOrder}
                                onOrder={(shelfOrder) => actions.updateSettings({ shelfOrder })}
                                onShow={showShelf}
                              />
                            )}
                            <StackNames.Provider value={inStack}>
                              <Board
                                sections={visible}
                                editing={editing}
                                searching={searching}
                                selectedId={selected?.id}
                                launchingId={launchingId}
                                onLaunch={launch}
                                onContext={openMenu}
                                onAdd={setAddTo}
                                onSectionsChange={actions.setSections}
                                onRemoveItem={removeOrUnstack}
                                onEditItem={setEditItem}
                                onNewSection={() => actions.addSection('New section', 'tiles')}
                                onRename={(id, title) => actions.updateSection(id, { title })}
                                onLayout={(id, layout) => actions.updateSection(id, { layout })}
                                onMove={actions.moveSection}
                                onDelete={(s) =>
                                  s.items.length ? setDeleteSection(s) : actions.removeSection(s.id)
                                }
                                work={
                                  work && editing
                                    ? { hidden: isDistraction, onShow: showInWork }
                                    : undefined
                                }
                                gamesBanner={
                                  !work &&
                                  (settings.showRecap ||
                                    settings.showWeekly ||
                                    settings.showRewind ||
                                    library.length > 0) && (
                                    <>
                                      {settings.shelfOrder.map((id) => (
                                        <Fragment key={id}>{renderShelf(id)}</Fragment>
                                      ))}
                                    </>
                                  )
                                }
                              />
                            </StackNames.Provider>
                          </FolderPeekProvider>
                        </TileIconSize.Provider>
                      )}
                      {smart && !smart.top && (
                        <SmartRow result={smart} selected={smartSelected} onRun={runSmart} />
                      )}
                      {web && (
                        <WebSearchRow
                          target={web}
                          selected={webSelected}
                          nothingElse={results.length === 0 && !smart}
                          onRun={runWebSearch}
                        />
                      )}
                      {config && !editing && !searching && totalItems <= 3 && (
                        <p className="-mt-2 mb-8 text-[12.5px] text-ink-faint">
                          Tip: press <span className="kbd">+ Add</span> on a section to pin apps,
                          games, websites, and folders. Right-click any tile to edit it, or use the
                          grid button at the top to rearrange.
                        </p>
                      )}
                    </main>

                    {(editing || widgetPieces.some((w) => w.shown)) && (
                      <aside className="scroll-area flex w-[300px] shrink-0 flex-col gap-4">
                        <WidgetColumn
                          pieces={widgetPieces}
                          order={settings.widgetOrder}
                          sizes={settings.widgetSize}
                          editing={editing}
                          render={renderWidget}
                          onOrder={(widgetOrder) => actions.updateSettings({ widgetOrder })}
                          onSize={setWidgetSize}
                          onShow={(id, on) => actions.updateSettings({ [WIDGETS[id].on]: on })}
                        />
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

              <AnimatePresence>
                {openStack && stackOpen && (
                  <StackPopover
                    key={openStack.id}
                    stack={openStack}
                    anchor={stackOpen.rect}
                    onLaunch={launch}
                    onContext={openMenu}
                    onEdit={setEditItem}
                    onClose={closeStack}
                  />
                )}
              </AnimatePresence>

              {stackPick && (
                <ContextMenu
                  x={stackPick.x}
                  y={stackPick.y}
                  onClose={() => setStackPick(null)}
                  entries={[
                    ...stackChoices
                      .filter(
                        (s) =>
                          s.id !== stackPick.item.id &&
                          !s.items?.some((k) => k.id === stackPick.item.id)
                      )
                      .map((s) => ({
                        label: `${s.name} (${s.items?.length ?? 0})`,
                        icon: Layers,
                        onSelect: () => putInStack(stackPick.item, s.id)
                      })),
                    {
                      label: 'New stack with this tile',
                      icon: Plus,
                      onSelect: () => putInStack(stackPick.item, null)
                    }
                  ]}
                />
              )}

              {menu && (
                <ContextMenu
                  x={menu.x}
                  y={menu.y}
                  onClose={() => setMenu(null)}
                  entries={
                    foundKey(menu.item.id)
                      ? [
                          { label: 'Open', icon: Play, onSelect: () => launch(menu.item) },
                          ...gameMenu(menu.item),
                          ...pinTargets(menu.item).map((s) => ({
                            label: `Pin to ${s.title}`,
                            icon: Pin,
                            onSelect: () => pinFound(menu.item, s)
                          }))
                        ]
                      : menu.item.kind === 'stack'
                        ? [
                            { label: 'Open', icon: Play, onSelect: () => launch(menu.item) },
                            {
                              label: 'Edit stack…',
                              icon: Pencil,
                              onSelect: () => setEditItem(menu.item)
                            },
                            {
                              label: 'Unstack',
                              icon: Layers,
                              onSelect: () => unstackWithUndo(menu.item)
                            },
                            {
                              label: 'Remove stack and its tiles',
                              icon: Trash2,
                              danger: true,
                              onSelect: () => removeWithUndo(menu.item)
                            }
                          ]
                        : [
                            { label: 'Open', icon: Play, onSelect: () => launch(menu.item) },
                            ...gameMenu(menu.item),
                            {
                              label: 'Edit…',
                              icon: Pencil,
                              onSelect: () => setEditItem(menu.item)
                            },
                            ...(inStackNow(menu.item.id)
                              ? [
                                  {
                                    label: 'Move out of stack',
                                    icon: LogOut,
                                    onSelect: () => moveOutWithUndo(menu.item)
                                  }
                                ]
                              : [
                                  {
                                    label: 'Add to stack…',
                                    icon: Layers,
                                    onSelect: () => {
                                      const { item, x, y } = menu
                                      setTimeout(() => setStackPick({ item, x, y }), 0)
                                    }
                                  }
                                ]),
                            {
                              label: inDock(menu.item.id)
                                ? 'Remove from the dock'
                                : 'Keep in the dock',
                              icon: inDock(menu.item.id) ? PanelBottomClose : PanelBottom,
                              onSelect: () => toggleInDock(menu.item)
                            },
                            {
                              label: isDistraction(menu.item)
                                ? 'Show in Work Mode'
                                : 'Hide in Work Mode',
                              icon: isDistraction(menu.item) ? Eye : EyeOff,
                              onSelect: () => setTileWork(menu.item, !isDistraction(menu.item))
                            },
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
                          ]
                  }
                />
              )}

              {clockMenu && (
                <ContextMenu
                  x={clockMenu.x}
                  y={clockMenu.y}
                  onClose={() => setClockMenu(null)}
                  entries={[
                    {
                      label: settings.clockSeconds ? 'Hide seconds' : 'Show seconds',
                      icon: Timer,
                      onSelect: () =>
                        actions.updateSettings({ clockSeconds: !settings.clockSeconds })
                    },
                    {
                      label: clock.hourCycle === 'h23' ? 'Use 12-hour time' : 'Use 24-hour time',
                      icon: Clock3,
                      onSelect: () =>
                        actions.updateSettings({
                          clockHours: clock.hourCycle === 'h23' ? '12' : '24'
                        })
                    },
                    {
                      label: 'Clock settings…',
                      icon: Settings2,
                      onSelect: () => openSettings('clock')
                    }
                  ]}
                />
              )}

              {fileMenu && (
                <ContextMenu
                  x={fileMenu.x}
                  y={fileMenu.y}
                  onClose={() => setFileMenu(null)}
                  entries={[
                    {
                      label: 'Open',
                      icon: Play,
                      onSelect: () => void window.api.openFile(fileMenu.file.id)
                    },
                    {
                      label: 'Show in folder',
                      icon: FolderSearch,
                      onSelect: () => window.api.revealFile(fileMenu.file.id)
                    }
                  ]}
                />
              )}

              <CloseAskDialog
                open={closeAsk}
                onChoose={answerClose}
                onCancel={() => setCloseAsk(false)}
              />
              <ShortcutSheet
                open={shortcutsOpen}
                onClose={() => setShortcutsOpen(false)}
                settings={settings}
                info={appInfo}
                tiles={tiles}
              />

              {addMounted && (
                <Suspense fallback={null}>
                  <AddDialog
                    section={addSection}
                    tiles={tiles}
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
                </Suspense>
              )}

              {groupMounted && (
                <Suspense fallback={null}>
                  <GroupDialog
                    item={editItem?.kind === 'group' ? editItem : null}
                    tiles={tiles}
                    shortcuts={shortcutScope}
                    onSave={(id, d) =>
                      actions.updateItem(id, {
                        name: d.name,
                        glyph: d.glyph,
                        colors: d.colors,
                        steps: d.steps,
                        hotkey: d.hotkey
                      })
                    }
                    onClose={() => setEditItem(null)}
                  />
                </Suspense>
              )}

              {editMounted && (
                <Suspense fallback={null}>
                  <EditDialog
                    item={editItem?.kind === 'group' ? null : editItem}
                    showCover={
                      !!editItem &&
                      (editItem.kind === 'game' ||
                        (editItem.kind !== 'stack' &&
                          sections.some(
                            (s) =>
                              s.layout === 'covers' &&
                              withChildren(s.items).some((i) => i.id === editItem.id)
                          )))
                    }
                    libraryGame={
                      editItem
                        ? library.find((g) => g.key === libraryKeyOf(editItem.target, library))
                        : undefined
                    }
                    shortcuts={shortcutScope}
                    onSave={actions.updateItem}
                    onRemove={removeOrUnstack}
                    onClose={() => setEditItem(null)}
                    stackTiles={editStackTiles}
                    onStackTile={stackTileOp}
                    defaultBrowser={settings.browser}
                  />
                </Suspense>
              )}

              {gameMounted && (
                <Suspense fallback={null}>
                  <GamePage
                    gameKey={gamePage}
                    library={library}
                    sections={sections}
                    events={config?.events ?? []}
                    meta={config?.games}
                    launchingId={launchingId}
                    onLaunch={launch}
                    onStatus={actions.setGameStatus}
                    onLeftOff={actions.setLeftOff}
                    onClose={() => setGamePage(null)}
                  />
                </Suspense>
              )}

              {storyMounted && (
                <Suspense fallback={null}>
                  <Rewind period={story} onClose={closeStory} onGame={storyGame} />
                </Suspense>
              )}

              <ConfirmDialog
                open={!!deleteSection}
                title={`Delete “${deleteSection?.title ?? ''}”?`}
                message={`This removes the section and its ${deleteSection?.items.length ?? 0} tiles from Nova. Your apps and files aren’t touched.`}
                confirmLabel="Delete section"
                onConfirm={() => deleteSection && actions.removeSection(deleteSection.id)}
                onClose={() => setDeleteSection(null)}
              />

              {settingsMounted && (
                <Suspense fallback={null}>
                  <SettingsDialog
                    open={settingsOpen}
                    focus={settingsFocus}
                    settings={settings}
                    onChange={actions.updateSettings}
                    onClose={() => setSettingsOpen(false)}
                    onPreviewIntro={() => {
                      setSettingsOpen(false)
                      // Let the dialog fade first, then play the show.
                      setTimeout(() => setPreviewKey(Date.now()), 250)
                    }}
                    profiles={{
                      profiles: config?.profiles ?? [],
                      active: config?.activeProfile ?? '',
                      onSwitch: switchProfile,
                      onNew: () => setNewProfileOpen(true),
                      onUpdate: actions.updateProfile,
                      onRemove: actions.removeProfile
                    }}
                  />
                </Suspense>
              )}

              <NewProfileDialog
                open={newProfileOpen}
                currentName={profile?.name ?? 'Main'}
                onCreate={(name, copy) => {
                  // The save reaches main before the switch (IPC keeps order), so main knows the new profile.
                  const id = actions.addProfile(name, copy)
                  setEditing(false)
                  setQuery('')
                  actions.switchProfile(id)
                  show({ message: `Switched to ${name}`, tone: 'success' }, 1600)
                }}
                onClose={() => setNewProfileOpen(false)}
              />

              <Suspense fallback={null}>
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
              </Suspense>

              <UpdateNotice
                version={update?.version ?? ''}
                open={
                  !!update && !update.later && boot === 'ready' && previewKey === 0 && !showWelcome
                }
                onRestart={() => window.api.installUpdate()}
                onLater={() => setUpdate((u) => u && { ...u, later: true })}
              />

              <Toast toast={toast} onHide={hide} />
            </div>
          </ClockContext.Provider>
        </GameStatsContext.Provider>
      </LibraryContext.Provider>
    </RunningIds.Provider>
  )
}

export default App
