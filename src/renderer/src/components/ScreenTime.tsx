// Screen time widget: how long apps were open today / this week, and recent game sessions. The numbers come
// from main's activity tracker (src/main/activity.ts), which counts while Nova runs (open, hidden or in the tray).
import { memo, useEffect, useState } from 'react'
import { motion } from 'motion/react'
import type { ActivitySummary, ScreenTimeApp, WidgetSize } from '@shared/types'
import { Card } from './Widgets'
import { ItemIcon } from './ItemIcon'
import { duration, whenShort } from '../lib/time'
import { useClock } from '../state/clock'

type View = 'today' | 'week' | 'games'

const DAY_NAMES = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

function useActivity(): ActivitySummary | null {
  const [summary, setSummary] = useState<ActivitySummary | null>(null)
  useEffect(() => {
    window.api
      .getActivity()
      .then(setSummary)
      .catch(() => {})
    return window.api.onActivity(setSummary)
  }, [])
  return summary
}

function AppRows({ apps, max }: { apps: ScreenTimeApp[]; max: number }): React.JSX.Element {
  const top = apps[0]?.seconds || 1
  return (
    <div className="flex flex-col gap-2.5">
      {apps.slice(0, max).map((a, i) => (
        <div
          key={a.key}
          className="flex items-center gap-2.5"
          title={`${a.name} · ${duration(a.seconds)}`}
        >
          <ItemIcon
            item={{ name: a.name, icon: a.icon, cover: a.cover, kind: a.isGame ? 'game' : 'app' }}
            size={24}
          />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-baseline gap-2 text-[12.5px]">
              <span className="truncate text-ink-dim">{a.name}</span>
              <span className="ml-auto shrink-0 tabular-nums text-ink-faint">
                {duration(a.seconds)}
              </span>
            </div>
            <div className="meter h-1">
              <motion.span
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(3, (a.seconds / top) * 100)}%` }}
                transition={{ duration: 0.5, delay: i * 0.04, ease: [0.2, 0.8, 0.2, 1] }}
                className={a.isGame ? 'st-game' : ''}
              />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Rows per list by widget size (2.6): S = the total and the top 3, L = the top 10. */
const ROWS: Record<WidgetSize, { today: number; week: number; games: number }> = {
  s: { today: 3, week: 3, games: 3 },
  m: { today: 6, week: 5, games: 6 },
  l: { today: 10, week: 10, games: 10 }
}

function ScreenTimeWidgetView({ size = 'm' }: { size?: WidgetSize }): React.JSX.Element {
  const rows = ROWS[size]
  const { hourCycle } = useClock()
  const summary = useActivity()
  const [view, setView] = useState<View>('today')

  const tabs = (
    <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[11.5px]">
      {(['today', 'week', 'games'] as const).map((v) => (
        <button
          key={v}
          onClick={() => setView(v)}
          className={`rounded-md px-2 py-1 capitalize transition-colors ${view === v ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
        >
          {v === 'week' ? '7 days' : v}
        </button>
      ))}
    </div>
  )

  let body: React.ReactNode
  if (!summary) {
    body = <p className="text-[12.5px] text-ink-faint">Loading…</p>
  } else if (!summary.tracking) {
    body = (
      <p className="text-[12.5px] leading-relaxed text-ink-faint">
        Screen time is off (Settings → Widgets).
      </p>
    )
  } else if (view === 'today') {
    body = summary.today.apps.length ? (
      <>
        <div className="mb-3.5 flex items-baseline gap-2">
          <span className="font-display text-[26px] font-semibold leading-none tabular-nums">
            {duration(summary.today.tracked)}
          </span>
          <span className="text-[12px] text-ink-faint">with apps open today</span>
        </div>
        <AppRows apps={summary.today.apps} max={rows.today} />
      </>
    ) : (
      <Empty />
    )
  } else if (view === 'week') {
    const top = Math.max(...summary.week.days.map((d) => d.tracked), 1)
    const total = summary.week.days.reduce((n, d) => n + d.tracked, 0)
    body = total ? (
      <>
        <div className="mb-1 flex items-baseline gap-2">
          <span className="font-display text-[22px] font-semibold leading-none tabular-nums">
            {duration(total / 7)}
          </span>
          <span className="text-[12px] text-ink-faint">a day on average</span>
        </div>
        <div className="st-chart mb-4 mt-3">
          {summary.week.days.map((d, i) => (
            <div key={d.date} className="st-col" title={`${d.date} · ${duration(d.tracked)}`}>
              <motion.span
                className={`st-bar ${i === 6 ? 'today' : ''}`}
                initial={{ height: 0 }}
                animate={{ height: `${Math.max(d.tracked ? 4 : 0, (d.tracked / top) * 100)}%` }}
                transition={{ duration: 0.45, delay: i * 0.03, ease: [0.2, 0.8, 0.2, 1] }}
              />
              <span className="st-day">{DAY_NAMES[new Date(`${d.date}T12:00:00`).getDay()]}</span>
            </div>
          ))}
        </div>
        <AppRows apps={summary.week.apps} max={rows.week} />
      </>
    ) : (
      <Empty />
    )
  } else {
    const sessions = summary.sessions.slice(0, rows.games)
    body =
      sessions.length || summary.playing.length ? (
        <div className="flex flex-col gap-2.5">
          {summary.playing.map((p) => (
            <div key={p.key} className="flex items-center gap-2 text-[12.5px]">
              <span className="live-dot" />
              <span className="truncate text-ink">{p.name}</span>
              <span className="ml-auto shrink-0 text-ink-faint">playing now</span>
            </div>
          ))}
          {sessions.map((s) => (
            <div key={s.id} className="flex items-baseline gap-2 text-[12.5px]">
              <span className="truncate text-ink-dim">{s.name}</span>
              <span className="ml-auto shrink-0 tabular-nums text-ink-faint">
                {duration((s.end - s.start) / 1000)} ·{' '}
                {whenShort(s.start, summary.week.days[6]?.date ?? '', hourCycle)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[12.5px] leading-relaxed text-ink-faint">
          Games you play from your Steam or Epic library show up here, with how long each session
          lasted.
        </p>
      )
  }

  return (
    <div id="widget-screen-time">
      <Card title="Screen time" aside={tabs}>
        {body}
      </Card>
    </div>
  )
}

function Empty(): React.JSX.Element {
  return (
    <p className="text-[12.5px] leading-relaxed text-ink-faint">
      Nova counts how long your apps are open while it’s running, even in the tray. Check back in a
      bit.
    </p>
  )
}

/** Memoized: it keeps its own data, so hub re-renders skip it. */
export const ScreenTimeWidget = memo(ScreenTimeWidgetView)
