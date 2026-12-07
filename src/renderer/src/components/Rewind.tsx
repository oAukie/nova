// The Rewind story (2.5, lazy: lib/dialogs loadRewind): a week, a month or a year of play as full-window cards, one
// at a time. Intro (total) → top game → top 5 → rhythm (best day, streak, a bar per day) → achievements → captures →
// apps & focus → summary (Save as picture). Cards with nothing to show are skipped. ←/→, Space or a click move,
// Esc closes. Numbers count up unless the system asks for reduced motion.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  ImageDown,
  Images,
  Info,
  Play,
  Sparkles,
  Timer,
  Trophy,
  X
} from 'lucide-react'
import type { PeriodRecap } from '@shared/types'
import { iconUrl } from '../lib/visuals'
import {
  bigTime,
  changeOf,
  hoursShort,
  longDate,
  periodLabel,
  periodTitleNow,
  pictureName,
  previousLabel,
  rhythmBars,
  shortDate,
  type RecapPeriod
} from '../lib/recap'

const periodKey = (p: RecapPeriod | null): string => (p ? JSON.stringify(p) : '')

/** A number that counts up from 0 (straight to the value with reduced motion). */
function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }): React.JSX.Element {
  const ref = useRef<HTMLSpanElement>(null)
  const reduce = useReducedMotion()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fmt = (v: number): string =>
      v.toLocaleString([], { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    if (reduce) {
      el.textContent = fmt(value)
      return
    }
    el.textContent = fmt(0)
    const c = animate(0, value, {
      duration: 1.1,
      ease: [0.2, 0.8, 0.2, 1],
      onUpdate: (v) => {
        el.textContent = fmt(v)
      }
    })
    return () => c.stop()
  }, [value, decimals, reduce])
  return <span ref={ref} className="tabular-nums" />
}

function Cover({ g, size = 40 }: { g: PeriodRecap['games'][number]; size?: number }): React.JSX.Element {
  const art = g.cover ?? g.icon
  return (
    <div className="rw-cover" style={{ width: size }}>
      {art ? (
        <img src={iconUrl(art)} alt="" draggable={false} className={g.cover ? '' : 'is-icon'} />
      ) : (
        <span>{g.name.slice(0, 1)}</span>
      )}
    </div>
  )
}

function Kicker({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="rw-kicker">{children}</div>
}

/** One bar per day (or month, for a year): one hue, 4px rounded tops, 2px gaps, a tooltip per bar. */
function Bars({ r }: { r: PeriodRecap }): React.JSX.Element {
  const bars = rhythmBars(r)
  const max = Math.max(1, ...bars.map((b) => b.sec))
  const every = bars.length > 14 ? 5 : 1
  return (
    <div className="rw-bars-wrap">
      <div className="rw-bars" role="img" aria-label="Time per day">
        {bars.map((b, i) => (
          <div key={i} className="rw-bar-slot" title={b.title}>
            <div
              className={`rw-bar ${b.sec > 0 ? '' : 'is-empty'}`}
              style={{ height: b.sec > 0 ? `${Math.max(4, (b.sec / max) * 100)}%` : undefined }}
            />
          </div>
        ))}
      </div>
      <div className="rw-bar-labels">
        {bars.map((b, i) => (
          <span key={i}>{i % every === 0 || bars.length <= 14 ? b.label : ''}</span>
        ))}
      </div>
    </div>
  )
}

interface Card {
  id: string
  art?: string
  body: React.ReactNode
}

function buildCards(r: PeriodRecap, onGame: (key: string) => void): Card[] {
  const cards: Card[] = []
  const top = r.games[0]
  const playTime = r.gameSec > 0 ? r.gameSec : r.trackedSec
  const big = bigTime(playTime)
  const change = r.gameSec > 0 ? changeOf(r.gameSec, r.prevGameSec) : null

  cards.push({
    id: 'intro',
    art: top?.hero ?? top?.cover,
    body: (
      <div className="rw-center">
        <Kicker>{periodLabel(r)}</Kicker>
        <h2 className="rw-title">{periodTitleNow(r)}</h2>
        <div className="rw-big">
          <CountUp value={big.value} decimals={big.decimals} />
          <span className="rw-unit">{big.unit}</span>
        </div>
        <p className="rw-sub">
          {r.gameSec > 0 ? 'of games' : 'with your apps'} across {r.activeDays}{' '}
          {r.activeDays === 1 ? 'day' : 'days'}
          {r.sessions > 0 ? ` · ${r.sessions} ${r.sessions === 1 ? 'session' : 'sessions'}` : ''}
        </p>
        {change && (
          <span className={`period-change mt-3 ${change.up ? 'is-up' : ''}`}>
            {change.text} {previousLabel(r)}
          </span>
        )}
      </div>
    )
  })

  if (top) {
    const t = bigTime(top.sec)
    cards.push({
      id: 'top',
      art: top.hero ?? top.cover,
      body: (
        <div className="rw-center">
          <Kicker>
            <Crown size={12} /> Your top game
          </Kicker>
          <Cover g={top} size={96} />
          <h2 className="rw-title mt-4">{top.name}</h2>
          <div className="rw-big !text-[44px]">
            <CountUp value={t.value} decimals={t.decimals} />
            <span className="rw-unit">{t.unit}</span>
          </div>
          <p className="rw-sub">
            {top.sessions > 0 && `${top.sessions} ${top.sessions === 1 ? 'session' : 'sessions'}`}
            {top.sessions > 0 && top.longest > 0 && ' · '}
            {top.longest > 0 && `longest ${hoursShort(top.longest)}`}
            {top.first && ' · new this time'}
          </p>
          {top.libraryKey && (
            <button
              className="btn mt-4 no-drag"
              onClick={(e) => {
                e.stopPropagation()
                onGame(top.libraryKey as string)
              }}
            >
              <Info size={14} /> Details
            </button>
          )}
        </div>
      )
    })
  }

  if (r.games.length >= 2) {
    const max = r.games[0].sec || 1
    cards.push({
      id: 'top5',
      body: (
        <div className="rw-list-card">
          <Kicker>Most played</Kicker>
          <div className="mt-3 flex flex-col gap-2.5">
            {r.games.slice(0, 5).map((g, i) => (
              <div key={g.key} className="rw-row">
                <span className="rw-rank">{i + 1}</span>
                <Cover g={g} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[14px] font-medium text-ink">{g.name}</span>
                    {g.first && <span className="new-chip">New</span>}
                  </div>
                  <div className="rw-meter">
                    <motion.div
                      className="rw-meter-fill"
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(3, (g.sec / max) * 100)}%` }}
                      transition={{ duration: 0.7, delay: 0.08 * i, ease: [0.2, 0.8, 0.2, 1] }}
                    />
                  </div>
                </div>
                <span className="shrink-0 text-[13px] tabular-nums text-ink-dim">{hoursShort(g.sec)}</span>
              </div>
            ))}
          </div>
        </div>
      )
    })
  }

  if (r.bestDay) {
    cards.push({
      id: 'rhythm',
      body: (
        <div className="rw-list-card">
          <Kicker>Your rhythm</Kicker>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rw-stat">
              <div className="rw-stat-label">Best day</div>
              <div className="rw-stat-value">{hoursShort(r.bestDay.sec)}</div>
              <div className="rw-stat-note">{longDate(r.bestDay.date)}</div>
            </div>
            <div className="rw-stat">
              <div className="rw-stat-label">
                <Flame size={12} className="text-[#ff9b5e]" /> Longest streak
              </div>
              <div className="rw-stat-value">
                {r.streak} {r.streak === 1 ? 'day' : 'days'}
              </div>
              <div className="rw-stat-note">in a row with a game</div>
            </div>
          </div>
          {r.longest && (
            <p className="rw-sub !mt-3 text-left">
              Longest session: {hoursShort(r.longest.sec)} of {r.longest.name} on {shortDate(r.longest.date)}
            </p>
          )}
          <Bars r={r} />
        </div>
      )
    })
  }

  if (r.achievements.count > 0) {
    cards.push({
      id: 'achievements',
      body: (
        <div className="rw-list-card">
          <Kicker>
            <Trophy size={12} className="text-[#f5c451]" /> Achievements
          </Kicker>
          <div className="rw-big !text-[48px]">
            <CountUp value={r.achievements.count} />
            <span className="rw-unit">unlocked</span>
          </div>
          <div className="mt-2 flex flex-col gap-1.5">
            {r.achievements.items.slice(0, 6).map((a) => (
              <div key={`${a.key}-${a.name}-${a.at}`} className="rw-ach">
                <Trophy size={13} className="shrink-0 text-[#f5c451]" />
                <span className="truncate text-ink">{a.name}</span>
                <span className="ml-auto shrink-0 truncate text-ink-faint">{a.game}</span>
              </div>
            ))}
          </div>
        </div>
      )
    })
  }

  if (r.captures.count > 0) {
    cards.push({
      id: 'captures',
      body: (
        <div className="rw-list-card">
          <Kicker>
            <Images size={12} /> Moments you kept
          </Kicker>
          <p className="rw-sub !mt-1 text-left">
            {r.captures.count} {r.captures.count === 1 ? 'screenshot or clip' : 'screenshots and clips'}
          </p>
          <div className="rw-shots">
            {r.captures.items.slice(0, 6).map((c) => (
              <button
                key={c.id}
                className="rw-shot no-drag"
                title={`${c.game ? `${c.game} · ` : ''}${c.name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  window.api.openCapture(c.id)
                }}
              >
                {c.thumb ? <img src={iconUrl(c.thumb)} alt="" draggable={false} /> : <Images size={18} />}
                {c.kind === 'video' && (
                  <span className="capture-video">
                    <Play size={9} fill="currentColor" />
                  </span>
                )}
                {c.fav && <span className="rw-fav">★</span>}
              </button>
            ))}
          </div>
        </div>
      )
    })
  }

  if (r.apps.length > 0 || r.focus.rounds > 0) {
    const max = r.apps[0]?.sec || 1
    cards.push({
      id: 'apps',
      body: (
        <div className="rw-list-card">
          {r.apps.length > 0 && (
            <>
              <Kicker>Apps you kept open</Kicker>
              <div className="mt-3 flex flex-col gap-2">
                {r.apps.slice(0, 5).map((a) => (
                  <div key={a.key} className="rw-row">
                    <div className="rw-app-icon">
                      {a.icon ? <img src={iconUrl(a.icon)} alt="" draggable={false} /> : a.name.slice(0, 1)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] text-ink">{a.name}</div>
                      <div className="rw-meter">
                        <div className="rw-meter-fill" style={{ width: `${Math.max(3, (a.sec / max) * 100)}%` }} />
                      </div>
                    </div>
                    <span className="shrink-0 text-[13px] tabular-nums text-ink-dim">{hoursShort(a.sec)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {r.focus.rounds > 0 && (
            <div className="rw-stat mt-4">
              <div className="rw-stat-label">
                <Timer size={12} /> Focus
              </div>
              <div className="rw-stat-value">{hoursShort(r.focus.minutes * 60)}</div>
              <div className="rw-stat-note">
                {r.focus.rounds} {r.focus.rounds === 1 ? 'round' : 'rounds'} finished
              </div>
            </div>
          )}
        </div>
      )
    })
  }

  return cards
}

/** The last card: everything at a glance, and the part that becomes the picture. */
function Summary({ r, cardRef }: { r: PeriodRecap; cardRef: React.RefObject<HTMLDivElement | null> }): React.JSX.Element {
  const top = r.games[0]
  const tiles = [
    { label: r.gameSec > 0 ? 'Game time' : 'Time with apps', value: hoursShort(r.gameSec > 0 ? r.gameSec : r.trackedSec) },
    r.sessions > 0 && { label: 'Sessions', value: String(r.sessions) },
    r.bestDay && { label: 'Best day', value: hoursShort(r.bestDay.sec), note: shortDate(r.bestDay.date) },
    r.streak > 1 && { label: 'Streak', value: `${r.streak} days` },
    r.achievements.count > 0 && { label: 'Unlocked', value: String(r.achievements.count) },
    r.captures.count > 0 && { label: 'Captures', value: String(r.captures.count) },
    r.focus.minutes > 0 && { label: 'Focus', value: hoursShort(r.focus.minutes * 60) }
  ].filter((t): t is { label: string; value: string; note?: string } => !!t)
  return (
    <div ref={cardRef} className="rw-summary">
      <div className="flex items-center justify-between">
        <Kicker>
          <Sparkles size={12} /> Nova {r.kind === 'week' ? 'week' : 'Rewind'}
        </Kicker>
        <span className="text-[12px] text-ink-faint">{periodLabel(r)}</span>
      </div>
      {top && (
        <div className="rw-summary-top">
          <Cover g={top} size={56} />
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-[0.14em] text-ink-faint">Top game</div>
            <div className="truncate font-display text-[20px] font-semibold text-ink">{top.name}</div>
            <div className="text-[12.5px] text-ink-dim">{hoursShort(top.sec)}</div>
          </div>
        </div>
      )}
      <div className="rw-summary-grid">
        {tiles.slice(0, 6).map((t) => (
          <div key={t.label} className="rw-stat">
            <div className="rw-stat-label">{t.label}</div>
            <div className="rw-stat-value !text-[20px]">{t.value}</div>
            {t.note && <div className="rw-stat-note">{t.note}</div>}
          </div>
        ))}
      </div>
      {r.games.length > 1 && (
        <div className="rw-summary-more">
          {r.games.slice(1, 5).map((g) => (
            <div key={g.key} className="flex min-w-0 items-center gap-2" title={g.name}>
              <Cover g={g} size={22} />
              <span className="truncate">{g.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function Rewind({
  period,
  onClose,
  onGame
}: {
  period: RecapPeriod | null
  onClose: () => void
  onGame: (libraryKey: string) => void
}): React.JSX.Element {
  const key = periodKey(period)
  const reduce = useReducedMotion()
  const [data, setData] = useState<{ key: string; recap: PeriodRecap | null } | null>(null)
  const [at, setAt] = useState({ key, i: 0, dir: 1 })
  if (at.key !== key) setAt({ key, i: 0, dir: 1 })
  const [saved, setSaved] = useState<{ key: string; state: 'saving' | 'saved' | 'failed' } | null>(null)
  const summaryRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!period) return
    let alive = true
    const p: Promise<PeriodRecap | null> =
      period.kind === 'week' ? window.api.weekRecap(period.back) : window.api.periodRecap(period)
    p.then((recap) => alive && setData({ key, recap })).catch(() => alive && setData({ key, recap: null }))
    return () => {
      alive = false
    }
  }, [period, key])

  const recap = data?.key === key ? data.recap : undefined
  const cards = useMemo(() => (recap ? buildCards(recap, onGame) : []), [recap, onGame])
  const total = recap ? cards.length + 1 : 1
  const index = Math.min(at.i, total - 1)
  const go = (d: number): void =>
    setAt((cur) => ({ ...cur, i: Math.max(0, Math.min(total - 1, Math.min(cur.i, total - 1) + d)), dir: d }))

  const open = !!period
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      const onButton = (e.target as HTMLElement | null)?.closest?.('button, input')
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !onButton))
        setAt((cur) => ({ ...cur, i: Math.min(total - 1, cur.i + 1), dir: 1 }))
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp')
        setAt((cur) => ({ ...cur, i: Math.max(0, Math.min(cur.i, total - 1) - 1), dir: -1 }))
      else if (e.key === 'Home') setAt((cur) => ({ ...cur, i: 0, dir: -1 }))
      else if (e.key === 'End') setAt((cur) => ({ ...cur, i: total - 1, dir: 1 }))
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose, total])

  const savePicture = (): void => {
    const el = summaryRef.current
    if (!recap || !el) return
    const b = el.getBoundingClientRect()
    setSaved({ key, state: 'saving' })
    window.api
      .saveRewindImage({ x: b.left, y: b.top, width: b.width, height: b.height }, pictureName(recap))
      .then((name) => setSaved(name ? { key, state: 'saved' } : null))
      .catch(() => setSaved({ key, state: 'failed' }))
  }
  const saveState = saved?.key === key ? saved.state : null

  const current = index < cards.length ? cards[index] : null
  const art = current?.art ?? recap?.games[0]?.hero ?? recap?.games[0]?.cover
  const label = recap ? `${periodTitleNow(recap)}, ${periodLabel(recap)}` : 'Rewind'

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="rewind"
          role="dialog"
          aria-label={label}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          {art && (
            <div key={art} className="rewind-art" style={{ backgroundImage: `url("${iconUrl(art)}")` }} />
          )}
          <motion.div
            className="rewind-card no-drag"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="rewind-progress">
              {Array.from({ length: total }, (_, i) => (
                <span key={i} className={i <= index ? 'is-done' : ''} />
              ))}
            </div>
            <button className="icon-btn rewind-close" onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>

            {recap === undefined ? (
              <div className="rw-center">
                <Sparkles size={22} className="animate-pulse text-[var(--accent-2)]" />
                <p className="rw-sub">Rewinding…</p>
              </div>
            ) : recap === null ? (
              <div className="rw-center">
                <Kicker>Nothing here yet</Kicker>
                <p className="rw-sub max-w-[320px]">
                  Nova hasn’t recorded any play or screen time for that period. It keeps a short summary of each day
                  for about a year, from when screen time or game sessions were on.
                </p>
              </div>
            ) : (
              <div
                className="rewind-stage"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return
                  const b = e.currentTarget.getBoundingClientRect()
                  go(e.clientX - b.left < b.width * 0.3 ? -1 : 1)
                }}
              >
                <AnimatePresence mode="wait" initial={false} custom={at.dir}>
                  <motion.div
                    key={current?.id ?? 'summary'}
                    className="rewind-slide"
                    initial={reduce ? { opacity: 0 } : { opacity: 0, x: 28 * at.dir }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, x: -28 * at.dir }}
                    transition={{ duration: reduce ? 0.12 : 0.24, ease: [0.2, 0.8, 0.2, 1] }}
                  >
                    {current ? (
                      current.body
                    ) : (
                      <div className="flex h-full flex-col">
                        <Summary r={recap} cardRef={summaryRef} />
                        <div className="mt-3 flex items-center justify-center gap-2">
                          <button
                            className="btn btn-primary"
                            disabled={saveState === 'saving'}
                            onClick={savePicture}
                          >
                            {saveState === 'saved' ? <Check size={14} /> : <ImageDown size={14} />}
                            {saveState === 'saved' ? 'Saved' : 'Save as picture'}
                          </button>
                          <button className="btn" onClick={() => setAt((cur) => ({ ...cur, i: 0, dir: -1 }))}>
                            Watch again
                          </button>
                        </div>
                        {saveState === 'failed' && (
                          <p className="rw-sub !mt-2 text-center text-[#ff8a94]">Couldn’t save the picture.</p>
                        )}
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            )}

            {recap && (
              <div className="rewind-nav">
                <button className="icon-btn" onClick={() => go(-1)} disabled={index === 0} aria-label="Back">
                  <ChevronLeft size={18} />
                </button>
                <span className="text-[11.5px] tabular-nums text-ink-faint">
                  {index + 1} / {total}
                </span>
                <button
                  className="icon-btn"
                  onClick={() => go(1)}
                  disabled={index === total - 1}
                  aria-label="Next"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
