// The game page (2.4): everything Nova knows about one installed game. Hero art, Play, backlog tag, time played
// (Steam's hours, else Nova's own sessions) with the last 14 days as bars, achievements (locked ones with Steam's
// descriptions), screenshots & clips, events for it, size on disk and its folder. "Uninstall…" only opens Steam's
// own uninstall window or Windows' Installed apps; Nova never deletes game files.
import { useContext, useEffect, useMemo, useState } from 'react'
import { CalendarClock, FolderOpen, Lock, Play, Trash2, Trophy, X } from 'lucide-react'
import {
  LEFT_OFF_MAX,
  type BacklogStatus,
  type GameDetail,
  type GameEvent,
  type GameMeta,
  type LaunchItem,
  type LibraryGame,
  type Section
} from '@shared/types'
import { formatBytes, libraryKeyOf, SOURCE_NAMES } from '@shared/games'
import { sectionTiles } from '@shared/profiles'
import { countdownLabel, nextStart } from '@shared/events'
import { ConfirmDialog, Modal } from './Modal'
import { CoverArt } from './CoverArt'
import { formatAgo, formatPlaytime, GameStatsContext } from '../state/board'
import { BACKLOG, minutesPerDay, pinnedByKey } from '../lib/library'
import { libraryItem } from '../lib/search'
import { iconUrl } from '../lib/visuals'
import { useClock } from '../state/clock'
import { todayKey, whenShort } from '../lib/time'

interface Props {
  /** The game (library key) to show; null closes the page. */
  gameKey: string | null
  library: LibraryGame[]
  sections: Section[]
  events: GameEvent[]
  meta: Record<string, GameMeta> | undefined
  launchingId?: string | null
  onLaunch: (item: LaunchItem) => void
  onStatus: (key: string, status: BacklogStatus | null) => void
  onLeftOff: (key: string, text: string | null) => void
  onClose: () => void
}

/** Achievements unlocked within this long get a "New" chip. */
const NEW_MS = 86_400_000

/** "Where you left off": one line, saved on Enter / blur, Esc puts the old text back, ✕ clears it. */
function LeftOffField({
  gameKey,
  leftOff,
  at,
  onSave
}: {
  gameKey: string
  leftOff: GameMeta['leftOff']
  at: number
  onSave: (key: string, text: string | null) => void
}): React.JSX.Element {
  const [text, setText] = useState(leftOff?.text ?? '')
  const [was, setWas] = useState(leftOff?.text)
  // The saved line changed elsewhere (the recap card): follow it.
  if (leftOff?.text !== was) {
    setWas(leftOff?.text)
    setText(leftOff?.text ?? '')
  }
  const save = (): void => {
    const t = text.trim()
    if (t !== (leftOff?.text ?? '')) onSave(gameKey, t || null)
  }
  return (
    <section className="mt-4">
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="gp-h">Where you left off</h3>
        {leftOff && at > 0 && (
          <span className="text-[11.5px] text-ink-faint">{formatAgo(leftOff.at, at)}</span>
        )}
      </div>
      <div className="recap-leftoff !mt-0 !max-w-none">
        <input
          value={text}
          maxLength={LEFT_OFF_MAX}
          placeholder="A note for next time, e.g. at the castle, need 3 more keys"
          spellCheck={false}
          aria-label="Where you left off"
          data-keycapture={text !== (leftOff?.text ?? '') ? 'true' : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === 'Escape' && text !== (leftOff?.text ?? '')) {
              // First Esc puts the saved line back; a second one closes the page as usual.
              e.preventDefault()
              e.stopPropagation()
              setText(leftOff?.text ?? '')
            }
          }}
        />
        {leftOff && (
          <button
            className="icon-btn absolute right-1 !h-6 !w-6"
            title="Clear"
            aria-label="Clear where you left off"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setText('')
              onSave(gameKey, null)
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
    </section>
  )
}

interface Loaded {
  key: string
  /** When it was read (epoch ms): "3 days ago" and the chart's days count from here, so render stays pure. */
  at: number
  detail: GameDetail | null
}

const ACH_SHOWN = 8

export function GamePage({
  gameKey: openKey,
  library,
  sections,
  events,
  meta,
  launchingId,
  onLaunch,
  onStatus,
  onLeftOff,
  onClose
}: Props): React.JSX.Element {
  // Keep showing the last game while the dialog fades out.
  const [lastKey, setLastKey] = useState(openKey)
  if (openKey && openKey !== lastKey) setLastKey(openKey)
  const key = openKey ?? lastKey
  const game = library.find((g) => g.key === key)

  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [size, setSize] = useState<{ key: string; bytes: number | null } | null>(null)
  // Wide art (Steam keeps it in its cache; main copies it on demand, as for the spotlight).
  const [art, setArt] = useState<{ key: string; hero?: string } | null>(null)
  const [allAchFor, setAllAchFor] = useState<string | null>(null)
  const [confirmUninstall, setConfirmUninstall] = useState(false)
  useEffect(() => {
    if (!openKey) return
    let live = true
    window.api
      .gameDetail(openKey)
      .then((detail) => live && setLoaded({ key: openKey, at: Date.now(), detail }))
      .catch(() => live && setLoaded({ key: openKey, at: Date.now(), detail: null }))
    // Size can take a few seconds when Nova has to measure the folder (Xbox, Riot).
    window.api
      .gameSize(openKey)
      .then((bytes) => live && setSize({ key: openKey, bytes }))
      .catch(() => live && setSize({ key: openKey, bytes: null }))
    window.api
      .gameArt(openKey)
      .then((a) => live && setArt({ key: openKey, hero: a?.hero }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [openKey])

  const { stats, achievements } = useContext(GameStatsContext)
  const clock = useClock()
  const pinned = useMemo(() => pinnedByKey(sections, library), [sections, library])
  const tile = key ? pinned.get(key) : undefined

  const ready = loaded && loaded.key === key ? loaded : null
  const detail = ready?.detail ?? null
  const at = ready?.at ?? 0
  const sessions = useMemo(() => detail?.sessions ?? [], [detail])
  const days = useMemo(() => (at ? minutesPerDay(sessions, 14, at) : []), [sessions, at])

  // This game's events: the ones tied to any of its tiles.
  const gameEvents = useMemo(() => {
    if (!key || !at) return []
    const tileIds = new Set<string>()
    for (const s of sections)
      for (const i of sectionTiles(s))
        if (libraryKeyOf(i.target, library) === key) tileIds.add(i.id)
    return events
      .filter((e) => e.itemId && tileIds.has(e.itemId))
      .map((e) => ({ e, next: nextStart(e, at) }))
      .filter((x): x is { e: GameEvent; next: number } => x.next !== null)
      .sort((a, b) => a.next - b.next)
  }, [key, at, sections, library, events])

  if (!game || !key)
    return (
      <Modal open={false} title="" onClose={onClose}>
        {null}
      </Modal>
    )

  const s = stats[key]
  const novaMin = Math.round(sessions.reduce((sum, x) => sum + (x.end - x.start), 0) / 60_000)
  const played =
    s && s.playtimeMin > 0
      ? formatPlaytime(s.playtimeMin)
      : novaMin > 0
        ? formatPlaytime(novaMin)
        : '—'
  const playedHint =
    s && s.playtimeMin > 0 ? 'from Steam' : novaMin > 0 ? 'while Nova was open' : ''
  const last = Math.max(s?.lastPlayed ?? 0, tile?.lastLaunchedAt ?? 0, sessions[0]?.end ?? 0)
  const ach = detail?.achievements
  const allAch = allAchFor === key
  const achSummary = ach ?? achievements[key]
  const status = meta?.[key]?.status
  const sizeBytes = size?.key === key ? size.bytes : undefined
  const item = tile ?? libraryItem(game)
  const hero = (art?.key === key ? art.hero : undefined) ?? game.hero
  const recent14 = days.reduce((sum, d) => sum + d.minutes, 0)

  const unlocked = (ach?.list ?? []).filter((a) => a.at > 0).sort((a, b) => b.at - a.at)
  const locked = (ach?.list ?? []).filter((a) => a.at === 0)
  const achRows = [...unlocked, ...locked]

  return (
    <>
      <Modal open={!!openKey} title={game.name} onClose={onClose} width={760}>
        <div className="scroll-area -mr-3 max-h-[calc(100vh-150px)] pr-3">
          {/* Hero: wide art, else the cover blown up and blurred. */}
          <div className="gp-hero">
            {hero ? (
              <img
                src={iconUrl(hero)}
                alt=""
                className={`h-full w-full ${'object-cover object-[50%_30%]'}`}
                draggable={false}
              />
            ) : game.cover ? (
              <img
                src={iconUrl(game.cover)}
                alt=""
                className="h-full w-full scale-125 object-cover opacity-70 blur-2xl"
                draggable={false}
              />
            ) : (
              <div className="relative h-full w-full opacity-60 blur-xl">
                <CoverArt item={libraryItem(game)} />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#07090f]/90 via-[#07090f]/45 to-transparent" />
            <div className="absolute inset-0 flex items-end gap-4 p-5">
              <div className="gp-cover">
                <CoverArt item={libraryItem(game)} compact />
              </div>
              <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5">
                <span className="cover-chip">{SOURCE_NAMES[game.source]}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    className={`btn btn-primary !h-[34px] !px-4 ${launchingId === item.id ? 'launching' : ''}`}
                    onClick={() => onLaunch(item)}
                  >
                    <Play size={14} fill="currentColor" /> Play
                  </button>
                  <div
                    className="flex rounded-lg bg-black/45 p-0.5 text-[12px] backdrop-blur-sm"
                    role="group"
                    aria-label="Backlog"
                  >
                    {BACKLOG.map((b) => (
                      <button
                        key={b.id}
                        title={status === b.id ? `${b.hint}. Click to clear.` : b.hint}
                        aria-pressed={status === b.id}
                        onClick={() => onStatus(key, status === b.id ? null : b.id)}
                        className={`rounded-md px-2.5 py-1.5 transition-colors ${status === b.id ? 'bg-white/[0.16] text-ink' : 'text-white/60 hover:text-white/90'}`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Facts */}
          <div className="mt-4 grid grid-cols-4 gap-2">
            <Fact label="Played" value={played} hint={playedHint} />
            <Fact label="Last played" value={last && at ? formatAgo(last, at) : '—'} />
            <Fact
              label="Size on disk"
              value={
                sizeBytes
                  ? formatBytes(sizeBytes)
                  : sizeBytes === undefined && openKey
                    ? 'Measuring…'
                    : '—'
              }
            />
            <Fact
              label="Achievements"
              value={achSummary ? `${achSummary.done} / ${achSummary.total}` : '—'}
              hint={achSummary && achSummary.done >= achSummary.total ? 'all done!' : ''}
            />
          </div>

          {/* Where I left off (2.5) */}
          <LeftOffField
            key={key}
            gameKey={key}
            leftOff={meta?.[key]?.leftOff}
            at={at}
            onSave={onLeftOff}
          />

          {/* Last 14 days */}
          <section className="mt-5">
            <div className="mb-2 flex items-baseline gap-2">
              <h3 className="gp-h">Last 14 days</h3>
              <span className="text-[11.5px] text-ink-faint">
                {recent14 > 0
                  ? `${formatPlaytime(recent14)} played`
                  : 'Nova times your sessions while it’s open'}
              </span>
            </div>
            {ready ? <DayBars days={days} /> : <div className="h-[92px]" />}
          </section>

          {gameEvents.length > 0 && (
            <section className="mt-5">
              <h3 className="gp-h mb-2">Events</h3>
              <div className="flex flex-col gap-1">
                {gameEvents.map(({ e, next }) => (
                  <div key={e.id} className="flex items-center gap-2.5 text-[12.5px] text-ink-dim">
                    <CalendarClock size={14} className="text-ink-faint" />
                    <span className="min-w-0 flex-1 truncate text-ink">{e.name}</span>
                    <span className="tabular-nums text-ink-faint">
                      {next <= at ? 'Now' : `in ${countdownLabel(next - at)}`}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {ach && ach.total > 0 && (
            <section className="mt-5">
              <div className="mb-2 flex items-baseline gap-2">
                <h3 className="gp-h">Achievements</h3>
                <span className="text-[11.5px] text-ink-faint">
                  {ach.done} of {ach.total} unlocked
                </span>
              </div>
              <div
                className="gp-progress mb-2.5"
                style={{ ['--p' as string]: ach.done / ach.total }}
              />
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                {(allAch ? achRows : achRows.slice(0, ACH_SHOWN)).map((a, i) => (
                  <div key={`${a.name}-${i}`} className="flex min-w-0 items-start gap-2 py-0.5">
                    {a.at > 0 ? (
                      <Trophy size={13} className="mt-0.5 shrink-0 text-[#f5c451]" />
                    ) : (
                      <Lock size={13} className="mt-0.5 shrink-0 text-ink-faint" />
                    )}
                    <span className="flex min-w-0 flex-col">
                      <span
                        className={`flex min-w-0 items-center gap-1.5 text-[12.5px] ${a.at > 0 ? 'text-ink' : 'text-ink-dim'}`}
                      >
                        <span className="truncate">{a.name}</span>
                        {a.at > 1 && at - a.at < NEW_MS && <span className="new-chip">New</span>}
                      </span>
                      <span className="line-clamp-2 text-[11px] leading-snug text-ink-faint">
                        {a.at > 1
                          ? `Unlocked ${formatAgo(a.at, at)}`
                          : a.at === 1
                            ? 'Unlocked'
                            : (a.desc ?? '')}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
              {achRows.length > ACH_SHOWN && (
                <button className="chip mt-2" onClick={() => setAllAchFor(allAch ? null : key)}>
                  {allAch ? 'Show fewer' : `Show all ${achRows.length}`}
                </button>
              )}
            </section>
          )}

          {detail && detail.captureCount > 0 && (
            <section className="mt-5">
              <div className="mb-2 flex items-baseline gap-2">
                <h3 className="gp-h">Screenshots & clips</h3>
                <span className="text-[11.5px] text-ink-faint">{detail.captureCount}</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {detail.captures.slice(0, 8).map((c) => (
                  <button
                    key={c.id}
                    className="gp-shot spot"
                    title={`${c.name} · ${whenShort(c.takenAt, todayKey(new Date(at)), clock.hourCycle)}`}
                    onClick={() => window.api.openCapture(c.id)}
                  >
                    {c.thumb ? <img src={iconUrl(c.thumb)} alt="" draggable={false} /> : <span />}
                    {c.kind === 'video' && <span className="gp-shot-badge">Clip</span>}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Where it lives */}
          <section className="mt-5 flex items-center gap-2 border-t border-white/[0.07] pt-4">
            <span
              className="min-w-0 flex-1 truncate text-[12px] text-ink-faint"
              title={detail?.installDir}
            >
              {detail?.installDir ?? ''}
            </span>
            {detail?.installDir && (
              <button className="btn" onClick={() => void window.api.openGameFolder(key)}>
                <FolderOpen size={14} /> Open folder
              </button>
            )}
            {detail?.uninstall && (
              <button className="btn" onClick={() => setConfirmUninstall(true)}>
                <Trash2 size={14} /> Uninstall…
              </button>
            )}
          </section>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmUninstall}
        title={`Uninstall ${game.name}?`}
        message={
          detail?.uninstall === 'launcher'
            ? 'Nova opens Steam’s own uninstall window. Nothing is removed until you confirm it there.'
            : 'Nova opens Windows’ Installed apps page, where you can uninstall it. Nova never deletes game files itself.'
        }
        confirmLabel={detail?.uninstall === 'launcher' ? 'Open Steam' : 'Open Installed apps'}
        onConfirm={() => void window.api.uninstallGame(key)}
        onClose={() => setConfirmUninstall(false)}
      />
    </>
  )
}

function Fact({
  label,
  value,
  hint
}: {
  label: string
  value: string
  hint?: string
}): React.JSX.Element {
  return (
    <div className="gp-fact">
      <span className="text-[11px] text-ink-faint">{label}</span>
      <span className="font-display text-[17px] font-semibold tabular-nums text-ink">{value}</span>
      <span className="h-3.5 text-[10.5px] text-ink-faint">{hint}</span>
    </div>
  )
}

/** Minutes played per day, one thin bar each; hover (or focus) a day for its exact time. */
function DayBars({ days }: { days: { day: number; minutes: number }[] }): React.JSX.Element {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(30, ...days.map((d) => d.minutes))
  const label = (d: { day: number; minutes: number }): string =>
    `${new Date(d.day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${
      d.minutes > 0 ? formatPlaytime(d.minutes) : 'not played'
    }`
  const shown = hover !== null ? days[hover] : null
  return (
    <div className="gp-bars-wrap">
      <div className="h-4 text-[11.5px] text-ink-dim">{shown ? label(shown) : ''}</div>
      <div className="gp-bars" role="list" aria-label="Minutes played per day, last 14 days">
        {days.map((d, i) => (
          <div
            key={d.day}
            role="listitem"
            tabIndex={0}
            aria-label={label(d)}
            className={`gp-bar-slot ${hover === i ? 'is-hover' : ''}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
          >
            <span
              className="gp-bar"
              style={{ height: d.minutes > 0 ? `${Math.max(4, (d.minutes / max) * 100)}%` : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10.5px] text-ink-faint">
        <span>
          {new Date(days[0]?.day ?? 0).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric'
          })}
        </span>
        <span>Today</span>
      </div>
    </div>
  )
}
