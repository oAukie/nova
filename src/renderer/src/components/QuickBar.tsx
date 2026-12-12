// The Quick bar's page (?view=quick, 2.3): a floating search box opened by its own shortcut from anywhere. Same
// search as the hub: pinned tiles, apps and games on the PC, math, conversions, commands, reminders, the web.
// The window lives in src/main/quick.ts; this page reports its height (quickFit) so the window hugs it.
//
// It opens things itself (launch, timer, to-do, reminders all go straight to main). Anything that needs the hub's
// screen (Settings, edit mode, screen time, the shortcut sheet) or its saved settings (a focus preset, Work Mode) is
// passed to the hub with hubCommand.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CornerDownLeft, FileText, History, Search, TriangleAlert } from 'lucide-react'
import type { FileEntry, LaunchItem, LibraryGame, NovaConfig, StartApp } from '@shared/types'
import { withDefaults } from '@shared/settings'
import { activeProfileOf, allItems } from '@shared/profiles'
import { isDistraction, workModeReason, workSections } from '@shared/workMode'
import { stackNames } from '@shared/stacks'
import { webTarget } from '@shared/search'
import { lookOf } from '@shared/theme'
import { pagesOf } from '@shared/layout'
import { filterSections, findOnPc, foundKey } from '../lib/search'
import { eventConfirmation, reminderNow, smartQuery, type SmartResult } from '../lib/smart'
import { clockFormat } from '../lib/time'
import { useTimerState } from '../state/timer'
import { useFileSearch } from '../state/fileSearch'
import { bookTargets } from '../lib/library'
import { useCheckins } from '../state/checkins'
import { useRecentSearches } from '../state/recentSearches'
import { todayNow } from '@shared/checkins'
import { ItemIcon } from './ItemIcon'
import { NovaLogo } from './TitleBar'
import { SmartRow } from './SearchExtras'

const MAX_ITEMS = 7
/** File search (3.0): a few files under the tiles and apps. */
const MAX_FILES = 4

type Row =
  | { type: 'item'; item: LaunchItem; where: string }
  | { type: 'smart'; result: SmartResult }
  | { type: 'file'; file: FileEntry }
  | { type: 'web' }
  /** 3.1: an empty bar lists your recent searches; Enter or a click puts one back in the box. */
  | { type: 'recent'; text: string }

type Status = { tone: 'ok' | 'error'; text: string } | null

export function QuickBar(): React.JSX.Element {
  const [config, setConfig] = useState<NovaConfig | null>(null)
  const { checkins } = useCheckins()
  const [query, setQuery] = useState('')
  const [queryAt, setQueryAt] = useState(0)
  const [sel, setSel] = useState(0)
  const [status, setStatus] = useState<Status>(null)
  const [pcApps, setPcApps] = useState<StartApp[] | null>(null)
  const [library, setLibrary] = useState<LibraryGame[] | null>(null)
  const [windows24h, setWindows24h] = useState<boolean | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    window.api
      .getConfig()
      .then(setConfig)
      .catch(() => {})
    window.api
      .getAppInfo()
      .then((info) => setWindows24h(info.windows24h))
      .catch(() => {})
    return window.api.onConfigChanged(setConfig)
  }, [])
  const settings = withDefaults(config?.settings ?? {})
  const recentSearches = useRecentSearches(settings.recentSearches)
  const addRecentSearch = recentSearches.add
  // The hub's adaptive accent (2.6) when it has one, else the look in use.
  const [adaptive, setAdaptive] = useState<[string, string] | null>(null)
  useEffect(() => window.api.onAdaptiveAccent(setAdaptive), [])
  const [accentA, accentB] = adaptive ?? lookOf(config).accent
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accentA)
    document.documentElement.style.setProperty('--accent-2', accentB)
  }, [accentA, accentB])

  // Each time it opens: start fresh, focus the box, and refresh the app / game lists (main keeps them cached).
  useEffect(() => {
    const lists = (): void => {
      window.api
        .scanApps()
        .then(setPcApps)
        .catch(() => setPcApps((cur) => cur ?? []))
      window.api
        .scanGames()
        .then(setLibrary)
        .catch(() => setLibrary((cur) => cur ?? []))
    }
    lists()
    return window.api.onQuickShown(() => {
      clearTimeout(hideTimer.current)
      setQuery('')
      setSel(0)
      setStatus(null)
      input.current?.focus()
      lists()
    })
  }, [])
  useEffect(() => {
    const onFocus = (): void => input.current?.focus()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])

  // The window follows the panel's height.
  useEffect(() => {
    const el = panel.current
    if (!el) return
    const ro = new ResizeObserver(() =>
      window.api.quickFit(Math.ceil(el.getBoundingClientRect().height) + 28)
    )
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const timer = useTimerState()
  const work = workModeReason(config, timer) !== null
  const clock = clockFormat(settings.clockHours, settings.clockSeconds, windows24h)
  const q = query.trim()
  const files = useFileSearch(q, !!config && settings.fileSearch)

  const rows = useMemo((): Row[] => {
    if (!config) return []
    if (!q) return recentSearches.list.map((text) => ({ type: 'recent', text }) as Row)
    const sections = work ? workSections(config.sections) : config.sections
    const inStack = stackNames(sections)
    const pinned = filterSections(sections, q).flatMap((s) =>
      s.items.map((item) => {
        const stack = inStack.get(item.id)
        return { item, where: stack ? `${s.title} · ${stack}` : s.title }
      })
    )
    const found = findOnPc(q, config.sections, pcApps ?? [], work ? [] : (library ?? []))
      .filter((i) => !work || !isDistraction(i))
      .map((item) => ({ item, where: item.kind === 'game' ? 'Game on this PC' : 'App on this PC' }))
    const items: Row[] = [...pinned, ...found]
      .slice(0, MAX_ITEMS)
      .map((r) => ({ type: 'item', item: r.item, where: r.where }))
    const smart = smartQuery(q, {
      profiles: config.profiles,
      activeProfile: config.activeProfile,
      workMode: !!activeProfileOf(config).workMode,
      clockSeconds: settings.clockSeconds,
      groups: allItems(config).filter((i) => i.kind === 'group'),
      hasDock: true,
      hasScreenTime: settings.showScreenTime,
      hasTimer: true,
      now: queryAt,
      hourCycle: clock.hourCycle,
      searchShortcuts: settings.searchShortcuts,
      books: bookTargets(config.sections, library ?? []),
      habits: checkins.habits,
      pages: pagesOf(config)
    })
    const out = smart?.top ? [{ type: 'smart', result: smart } as Row, ...items] : items
    if (smart && !smart.top) out.push({ type: 'smart', result: smart })
    for (const file of files.slice(0, MAX_FILES)) out.push({ type: 'file', file })
    if (webTarget(q, settings.searchEngine)) out.push({ type: 'web' })
    return out
  }, [
    q,
    config,
    work,
    pcApps,
    library,
    files,
    queryAt,
    settings.showScreenTime,
    settings.searchEngine,
    settings.searchShortcuts,
    checkins.habits,
    clock.hourCycle,
    recentSearches.list
  ])

  const selIdx = rows.length ? Math.min(sel, rows.length - 1) : 0
  const web = q ? webTarget(q, settings.searchEngine) : null

  /** Say what happened, then put the bar away (errors stay until the next key). */
  const finish = (text: string | null, ms = 900): void => {
    clearTimeout(hideTimer.current)
    if (text) setStatus({ tone: 'ok', text })
    hideTimer.current = setTimeout(
      () => {
        window.api.quickHide()
        setQuery('')
        setStatus(null)
      },
      text ? ms : 0
    )
  }
  const fail = (text: string): void => setStatus({ tone: 'error', text })

  const launch = (item: LaunchItem): void => {
    const found = foundKey(item.id)
    const run = found ? window.api.launchFound(found.kind, found.key) : window.api.launch(item.id)
    run
      .then((r) => {
        if (!r.ok) return fail(`Couldn’t open ${item.name}. ${r.error ?? ''}`)
        addRecentSearch(q)
        finish(null)
      })
      .catch(() => fail(`Couldn’t open ${item.name}.`))
  }

  const runSmart = (result: SmartResult): void => {
    addRecentSearch(q)
    if (result.kind !== 'action') {
      navigator.clipboard
        .writeText(result.copy)
        .then(() => finish(`Copied ${result.copy}`, 700))
        .catch(() => fail('Couldn’t copy that.'))
      return
    }
    const a = result.action
    switch (a.type) {
      case 'event': {
        const { event, at, now } = reminderNow(q, a)
        window.api
          .addEvent(event)
          .then((ok) =>
            ok
              ? finish(eventConfirmation(event, at, now, clock.hourCycle), 1400)
              : fail('Couldn’t add that (30 events at most).')
          )
          .catch(() => fail('Couldn’t add that.'))
        break
      }
      case 'dock':
        window.api.toggleDock()
        finish(null)
        break
      case 'panel':
        finish(null)
        window.api.togglePanel()
        break
      case 'page':
        window.api.hubCommand({ type: 'page', id: a.id, name: a.name })
        finish(null)
        break
      case 'profile':
        window.api
          .switchProfile(a.id)
          .then(() => finish(`Switched to ${a.name}`))
          .catch(() => fail('Couldn’t switch profiles.'))
        break
      case 'timer':
        window.api.timerControl(a.command)
        finish(
          {
            start: 'Focus timer started',
            pause: 'Focus timer paused',
            reset: 'Focus timer reset',
            skip: 'Skipped ahead'
          }[a.command]
        )
        break
      case 'todo':
        window.api
          .addTodo(a.text)
          .then(() => finish(`Added to your to-do list: ${a.text}`, 1200))
          .catch(() => fail('Couldn’t save that.'))
        break
      case 'note':
        window.api
          .appendNote(a.text)
          .then(() => finish('Added to your notes'))
          .catch(() => fail('Couldn’t save that.'))
        break
      case 'group': {
        const group = config && allItems(config).find((i) => i.id === a.id)
        if (group) launch(group)
        break
      }
      case 'focus':
        window.api.hubCommand(a)
        finish(`Focusing for ${a.preset.split('/')[0]} minutes`)
        break
      case 'work-mode':
        window.api.hubCommand(a)
        finish(a.on ? 'Work Mode on' : 'Work Mode off')
        break
      case 'side':
        window.api.hubCommand(a)
        finish(
          a.on === undefined ? 'Side screen switched' : a.on ? 'Side screen on' : 'Side screen off'
        )
        break
      case 'clock-seconds':
        window.api.hubCommand(a)
        finish(a.on ? 'The clock shows seconds' : 'Seconds hidden')
        break
      case 'web-shortcut':
        window.api
          .searchShortcut(a.query)
          .then((ok) => (ok ? finish(null) : fail('Couldn’t open that.')))
          .catch(() => fail('Couldn’t open that.'))
        break
      case 'habit':
        window.api
          .checkHabit(a.id, todayNow(), true)
          .then((ok) => (ok ? finish(`${a.name}: done for today`) : fail('Couldn’t mark that.')))
          .catch(() => fail('Couldn’t mark that.'))
        break
      case 'copy-shot':
        window.api
          .copyLastShot()
          .then((r) =>
            r.ok
              ? finish(`Screenshot copied${r.game ? ` · ${r.game}` : ''}`, 1200)
              : fail('No screenshot to copy yet.')
          )
          .catch(() => fail('Couldn’t copy that.'))
        break
      default:
        // Settings, edit mode, screen time, the shortcut sheet: open in the hub (main hides this bar).
        window.api.hubCommand(a)
        setQuery('')
    }
  }

  const runWeb = (): void => {
    window.api
      .webSearch(q)
      .then((ok) => {
        if (!ok) return fail('Couldn’t open that.')
        addRecentSearch(q)
        finish(null)
      })
      .catch(() => fail('Couldn’t open that.'))
  }

  /** Puts a recent search back in the box (its results show at once). */
  const fill = (text: string): void => {
    setQuery(text)
    setQueryAt(Date.now())
    setSel(0)
    setStatus(null)
    input.current?.focus()
  }

  const run = (row: Row | undefined): void => {
    if (!row) return
    if (row.type === 'recent') fill(row.text)
    else if (row.type === 'item') launch(row.item)
    else if (row.type === 'smart') runSmart(row.result)
    else if (row.type === 'file')
      window.api
        .openFile(row.file.id)
        .then((ok) => {
          if (!ok) return fail(`Couldn’t open ${row.file.name}.`)
          addRecentSearch(q)
          finish(null)
        })
        .catch(() => fail(`Couldn’t open ${row.file.name}.`))
    else runWeb()
  }

  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      finish(null)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (rows.length)
        setSel((selIdx + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(rows[selIdx])
    }
  }

  return (
    <div className="quick-wrap">
      <div ref={panel} className="quick-panel">
        <div className="quick-input-row">
          <span className="quick-logo">
            <NovaLogo size={20} glow />
          </span>
          <input
            ref={input}
            className="quick-input"
            value={query}
            placeholder="Search apps, games, sites… or try “remind me in 20 min”"
            spellCheck={false}
            autoFocus
            onChange={(e) => {
              setQuery(e.target.value)
              setQueryAt(Date.now())
              setSel(0)
              setStatus(null)
            }}
            onKeyDown={onKey}
          />
          {!q && <Search size={17} className="mr-1 shrink-0 text-ink-faint" />}
        </div>

        {status ? (
          <div className={`quick-status ${status.tone === 'error' ? 'quick-status-error' : ''}`}>
            {status.tone === 'error' ? <TriangleAlert size={15} /> : <Check size={15} />}
            <span className="min-w-0 flex-1 truncate">{status.text}</span>
          </div>
        ) : (
          rows.length > 0 && (
            <div className="quick-list">
              {rows.map((row, i) =>
                row.type === 'smart' ? (
                  <div
                    key="smart"
                    className="quick-smart"
                    onMouseMove={() => i !== selIdx && setSel(i)}
                  >
                    <SmartRow
                      result={row.result}
                      selected={i === selIdx}
                      onRun={() => runSmart(row.result)}
                    />
                  </div>
                ) : (
                  <button
                    key={
                      row.type === 'item'
                        ? row.item.id
                        : row.type === 'file'
                          ? `file:${row.file.id}`
                          : row.type === 'recent'
                            ? `recent:${row.text}`
                            : 'web'
                    }
                    className="quick-row"
                    data-match={i === selIdx}
                    draggable={row.type === 'file'}
                    onDragStart={(e) => {
                      if (row.type !== 'file') return
                      e.preventDefault()
                      window.api.dragFile(row.file.id)
                    }}
                    onMouseMove={() => i !== selIdx && setSel(i)}
                    onClick={() => run(row)}
                  >
                    {row.type === 'file' ? (
                      <>
                        <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-lg bg-white/[0.05]">
                          {row.file.icon ? (
                            <img src={row.file.icon} alt="" className="h-5 w-5" draggable={false} />
                          ) : (
                            <FileText size={15} className="text-ink-dim" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">
                          {row.file.name}
                        </span>
                        <span className="quick-where">{row.file.where ?? 'File'}</span>
                      </>
                    ) : row.type === 'recent' ? (
                      <>
                        <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-lg bg-white/[0.05] text-ink-faint">
                          <History size={15} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">
                          {row.text}
                        </span>
                        <span className="quick-where">Recent search</span>
                      </>
                    ) : row.type === 'item' ? (
                      <>
                        <ItemIcon item={row.item} size={30} />
                        <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">
                          {row.item.name}
                        </span>
                        <span className="quick-where">{row.where}</span>
                      </>
                    ) : (
                      <>
                        <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-lg bg-white/[0.06] text-ink-dim">
                          <Search size={15} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">
                          {web?.label}
                        </span>
                      </>
                    )}
                    <span
                      className={`kbd flex shrink-0 items-center gap-1 ${i === selIdx ? '' : 'opacity-0'}`}
                    >
                      <CornerDownLeft size={11} /> Enter
                    </span>
                  </button>
                )
              )}
            </div>
          )
        )}
      </div>
    </div>
  )
}
