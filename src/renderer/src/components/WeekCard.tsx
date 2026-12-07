// Weekly recap and Rewind cards (2.5), in the recap slot above the game spotlight. The week card shows last week
// (game time vs the week before, top 3, a few facts) during the week until ✕ (settings.weekSeen = this Monday); the
// Rewind card offers last month's story during the month until ✕ (settings.rewindSeen = this month), and in December
// the year's too. Both only show when there is something to show; "See it all" / "Play" open the story (Rewind.tsx).
import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Images, Play, Sparkles, Timer, Trophy, X } from 'lucide-react'
import type { PeriodRecap } from '@shared/types'
import { iconUrl } from '../lib/visuals'
import {
  changeOf,
  dueCardsNow,
  hoursShort,
  monthName,
  monthsWithData,
  periodLabel,
  previousLabel,
  type RecapPeriod
} from '../lib/recap'

interface CardSettings {
  showWeekly?: boolean
  showRewind?: boolean
  weekSeen?: string
  rewindSeen?: string
}

interface Loaded {
  week: { monday: string; recap: PeriodRecap } | null
  rewind: { monthKey: string; month: PeriodRecap | null; year: PeriodRecap | null } | null
}

/** Up to three covers (or a letter when a game has no art). */
function Covers({ games }: { games: PeriodRecap['games'] }): React.JSX.Element | null {
  if (!games.length) return null
  return (
    <div className="period-covers">
      {games.slice(0, 3).map((g) => {
        const art = g.cover ?? g.icon
        return (
          <div key={g.key} className="period-cover" title={`${g.name} · ${hoursShort(g.sec)}`}>
            {art ? (
              <img src={iconUrl(art)} alt="" draggable={false} className={g.cover ? '' : 'is-icon'} />
            ) : (
              <span>{g.name.slice(0, 1)}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}

const facts = (r: PeriodRecap): string[] =>
  [
    r.sessions > 0 && `${r.sessions} ${r.sessions === 1 ? 'session' : 'sessions'}`,
    r.focus.minutes > 0 && `${hoursShort(r.focus.minutes * 60)} focus`,
    r.achievements.count > 0 && `${r.achievements.count} ${r.achievements.count === 1 ? 'unlock' : 'unlocks'}`,
    r.captures.count > 0 && `${r.captures.count} ${r.captures.count === 1 ? 'capture' : 'captures'}`
  ].filter((x): x is string => !!x)

const cardMotion = {
  initial: { opacity: 0, y: -8, height: 0, marginBottom: 0 },
  animate: { opacity: 1, y: 0, height: 'auto', marginBottom: 16 },
  exit: { opacity: 0, y: -8, height: 0, marginBottom: 0 },
  transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] as const }
}

export function PeriodCards({
  settings,
  onOpen,
  onSeen
}: {
  settings: CardSettings
  onOpen: (p: RecapPeriod) => void
  onSeen: (patch: { weekSeen?: string; rewindSeen?: string }) => void
}): React.JSX.Element {
  const { showWeekly, showRewind, weekSeen, rewindSeen } = settings
  const [loaded, setLoaded] = useState<Loaded>({ week: null, rewind: null })

  useEffect(() => {
    let alive = true
    const load = (): void => {
      const due = dueCardsNow({ showWeekly, showRewind, weekSeen, rewindSeen })
      if (due.week)
        window.api
          .weekRecap(1)
          .then((recap) => {
            if (alive) setLoaded((l) => ({ ...l, week: recap ? { monday: due.monday, recap } : null }))
          })
          .catch(() => {})
      if (due.rewind) {
        const { year, month } = due.rewind
        Promise.all([
          window.api.periodRecap({ kind: 'month', year, month }).catch(() => null),
          due.year !== null ? window.api.periodRecap({ kind: 'year', year: due.year }).catch(() => null) : null
        ])
          .then(([m, y]) => {
            if (!alive) return
            const month = m && m.activeDays >= 3 ? m : null
            const yearRecap = y && monthsWithData(y) >= 2 ? y : null
            setLoaded((l) => ({
              ...l,
              rewind: month || yearRecap ? { monthKey: due.monthKey, month, year: yearRecap } : null
            }))
          })
          .catch(() => {})
      }
    }
    load()
    // The date may have moved on while Nova was hidden.
    const onVisible = (): void => {
      if (!document.hidden) load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [showWeekly, showRewind, weekSeen, rewindSeen])

  const week = showWeekly !== false && loaded.week && weekSeen !== loaded.week.monday ? loaded.week : null
  const rewind =
    showRewind !== false && loaded.rewind && rewindSeen !== loaded.rewind.monthKey ? loaded.rewind : null

  const r = week?.recap
  const games = r ? r.gameSec > 0 : false
  const change = r ? changeOf(r.gameSec, r.prevGameSec) : null
  const wArt = r?.games[0]?.hero ?? r?.games[0]?.cover

  const rm = rewind?.month
  const ry = rewind?.year
  const lead = rm ?? ry
  const rArt = lead?.games[0]?.hero ?? lead?.games[0]?.cover
  const monthWord = rm ? monthName(Number(rm.from.slice(5, 7))) : ''
  const rewindTitle =
    rm && ry ? `Your ${monthWord} and ${ry.from.slice(0, 4)} are ready` : rm ? `Your ${monthWord} is ready` : `Your ${ry?.from.slice(0, 4)} is ready`

  return (
    <AnimatePresence initial={false}>
      {rewind && lead && (
        <motion.div key={`rewind-${rewind.monthKey}`} className="recap spot period-card" {...cardMotion}>
          {rArt && <div className="recap-art" style={{ backgroundImage: `url("${iconUrl(rArt)}")` }} />}
          <div className="recap-body">
            <Covers games={lead.games} />
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                <Sparkles size={11} className="text-[var(--accent-2)]" /> Nova Rewind
              </div>
              <div className="truncate font-display text-[19px] font-semibold text-ink">{rewindTitle}</div>
              <div className="mt-0.5 truncate text-[12.5px] text-ink-dim">
                {lead.gameSec > 0
                  ? `${hoursShort(lead.gameSec)} of games${lead.games[0] ? ` · most of it in ${lead.games[0].name}` : ''}`
                  : `${hoursShort(lead.trackedSec)} with your apps`}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 self-center">
              {rm && (
                <button
                  className="btn btn-primary !h-[32px]"
                  onClick={() =>
                    onOpen({ kind: 'month', year: Number(rm.from.slice(0, 4)), month: Number(rm.from.slice(5, 7)) })
                  }
                >
                  <Play size={13} fill="currentColor" /> {monthWord}
                </button>
              )}
              {ry && (
                <button
                  className={`btn !h-[32px] ${rm ? '' : 'btn-primary'}`}
                  onClick={() => onOpen({ kind: 'year', year: Number(ry.from.slice(0, 4)) })}
                >
                  <Play size={13} fill="currentColor" /> {ry.from.slice(0, 4)}
                </button>
              )}
            </div>
            <button
              className="icon-btn shrink-0 self-start"
              title="Dismiss (“rewind” in search opens it again)"
              onClick={() => onSeen({ rewindSeen: rewind.monthKey })}
            >
              <X size={15} />
            </button>
          </div>
        </motion.div>
      )}
      {week && r && (
        <motion.div key={`week-${week.monday}`} className="recap spot period-card" {...cardMotion}>
          {wArt && <div className="recap-art" style={{ backgroundImage: `url("${iconUrl(wArt)}")` }} />}
          <div className="recap-body">
            <div className="min-w-0 flex-1">
              <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                Your week · {periodLabel(r)}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className="font-display text-[22px] font-semibold tabular-nums text-ink">
                  {hoursShort(games ? r.gameSec : r.trackedSec)}
                </span>
                <span className="text-[13px] text-ink-dim">{games ? 'of games' : 'with your apps'}</span>
                {games && change && (
                  <span className={`period-change ${change.up ? 'is-up' : ''}`}>
                    {change.text} {previousLabel(r)}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-2 truncate text-[12px] text-ink-faint">
                {r.achievements.count > 0 && <Trophy size={11} className="shrink-0 text-[#f5c451]" />}
                {r.captures.count > 0 && r.achievements.count === 0 && <Images size={11} className="shrink-0" />}
                {r.focus.minutes > 0 && r.achievements.count === 0 && r.captures.count === 0 && (
                  <Timer size={11} className="shrink-0" />
                )}
                <span className="truncate">{facts(r).join(' · ') || `${r.activeDays} days with Nova`}</span>
              </div>
            </div>
            {games && (
              <div className="period-top">
                {r.games.slice(0, 3).map((g, i) => (
                  <div key={g.key} className="period-top-row" title={g.name}>
                    <span className="period-rank">{i + 1}</span>
                    <span className="truncate">{g.name}</span>
                    <span className="ml-auto shrink-0 tabular-nums text-ink-faint">{hoursShort(g.sec)}</span>
                  </div>
                ))}
              </div>
            )}
            <button className="btn !h-[32px] shrink-0 self-center" onClick={() => onOpen({ kind: 'week', back: 1 })}>
              <Sparkles size={13} /> See it all
            </button>
            <button
              className="icon-btn shrink-0 self-start"
              title="Dismiss (“last week” in search opens it again)"
              onClick={() => onSeen({ weekSeen: week.monday })}
            >
              <X size={15} />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
