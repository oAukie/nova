// Day timeline widget (3.0): what was in front, hour by hour. Each hour is a stacked bar (a full bar = the whole
// hour), colored by the 4 most used programs of today and yesterday, the rest folded into Other. S = the bars,
// M = + a legend, L = + yesterday. Hovering an hour (or focusing it with the keyboard) spells it out below.
import { memo, useState } from 'react'
import type { ActivityTimeline, WidgetSize } from '@shared/types'
import {
  NOVA_KEY,
  OTHER_KEY,
  dayTotals,
  hourName,
  hourSegments,
  spanLabel,
  timelineTop
} from '@shared/timeline'
import { Card } from './Widgets'
import { useActivity } from '../state/activity'
import { useClock } from '../state/clock'

/** Fixed slot order (color follows the program's rank in the legend, Other is always the neutral). */
const SLOT_VARS = ['var(--tl-1)', 'var(--tl-2)', 'var(--tl-3)', 'var(--tl-4)']
const colorOf = (key: string, top: string[]): string =>
  key === OTHER_KEY ? 'var(--tl-other)' : (SLOT_VARS[top.indexOf(key)] ?? 'var(--tl-other)')

function nameOf(key: string, t: ActivityTimeline): string {
  if (key === OTHER_KEY) return 'Other'
  if (key === NOVA_KEY) return 'Nova'
  return t.names[key]?.name ?? 'Something else'
}

function Bars({
  day,
  top,
  height,
  nowHour,
  hover,
  onHover,
  label
}: {
  day: Record<string, number>[]
  top: string[]
  height: number
  nowHour: number | null
  hover: number | null
  onHover: (h: number | null) => void
  label: string
}): React.JSX.Element {
  return (
    <div
      className="tl-bars"
      style={{ height }}
      role="group"
      aria-label={label}
      onMouseLeave={() => onHover(null)}
    >
      {day.map((hour, h) => {
        const segs = hourSegments(hour, top)
        return (
          <button
            key={h}
            className={`tl-col ${hover === h ? 'is-hover' : ''} ${nowHour === h ? 'is-now' : ''}`}
            onMouseEnter={() => onHover(h)}
            onFocus={() => onHover(h)}
            onBlur={() => onHover(null)}
            aria-label={`${h}:00, ${segs.length ? segs.map((s) => spanLabel(s.sec)).join(', ') : 'nothing'}`}
          >
            <span className="tl-stack">
              {segs.map((s) => (
                <span
                  key={s.key}
                  className="tl-seg"
                  style={{
                    height: `${Math.max(1.5, (Math.min(s.sec, 3600) / 3600) * 100)}%`,
                    background: colorOf(s.key, top)
                  }}
                />
              ))}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function Axis({ hourCycle }: { hourCycle: 'h12' | 'h23' }): React.JSX.Element {
  return (
    <div className="tl-axis" aria-hidden>
      {[0, 6, 12, 18].map((h) => (
        <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
          {hourName(h, hourCycle)}
        </span>
      ))}
    </div>
  )
}

function TimelineWidgetView({ size = 'm' }: { size?: WidgetSize }): React.JSX.Element {
  const summary = useActivity()
  const hourCycle = useClock().hourCycle ?? 'h12'
  const [hover, setHover] = useState<{ day: 'today' | 'yesterday'; hour: number } | null>(null)
  const t = summary?.timeline

  let body: React.ReactNode
  if (!summary) body = <p className="text-[12.5px] text-ink-faint">Loading…</p>
  else if (!t)
    body = (
      <p className="text-[12.5px] leading-relaxed text-ink-faint">
        Starting… the timeline fills in within a minute.
      </p>
    )
  else {
    const days = size === 'l' ? [t.today, t.yesterday] : [t.today]
    const top = timelineTop(days)
    const totals = dayTotals(t.today)
    const total = Object.values(totals).reduce((a, b) => a + b, 0)
    const yesterdayTotal = Object.values(dayTotals(t.yesterday)).reduce((a, b) => a + b, 0)
    const shown = hover ? (hover.day === 'today' ? t.today : t.yesterday)[hover.hour] : null
    const legendKeys = [
      ...top.filter((k) => totals[k]),
      ...(Object.keys(totals).some((k) => !top.includes(k)) ? [OTHER_KEY] : [])
    ]
    const otherTotal = Object.entries(totals)
      .filter(([k]) => !top.includes(k))
      .reduce((a, [, v]) => a + v, 0)
    body = (
      <>
        <div className="mb-2 flex items-baseline gap-2">
          <span className="font-display text-[22px] font-semibold leading-none tabular-nums">
            {total ? spanLabel(total).replace('under a minute', '< 1 min') : '0 min'}
          </span>
          <span className="text-[12px] text-ink-faint">in front of you today</span>
        </div>
        <Bars
          day={t.today}
          top={top}
          height={size === 's' ? 56 : 72}
          nowHour={t.hour}
          hover={hover?.day === 'today' ? hover.hour : null}
          onHover={(h) => setHover(h === null ? null : { day: 'today', hour: h })}
          label="Today, hour by hour"
        />
        <Axis hourCycle={hourCycle} />
        <div className="tl-readout" aria-live="polite">
          {hover && shown ? (
            <>
              <span className="text-ink-dim">
                {hover.day === 'yesterday' ? 'Yesterday ' : ''}
                {hourName(hover.hour, hourCycle)}
              </span>
              {hourSegments(shown, top).length ? (
                hourSegments(shown, top).map((s) => (
                  <span key={s.key} className="inline-flex items-center gap-1">
                    <i className="tl-swatch" style={{ background: colorOf(s.key, top) }} />
                    {nameOf(s.key, t)} {spanLabel(s.sec)}
                  </span>
                ))
              ) : (
                <span>nothing counted</span>
              )}
            </>
          ) : (
            <span>Point at an hour to see what was in front.</span>
          )}
        </div>
        {size !== 's' && legendKeys.length > 0 && (
          <div className="mt-3 flex flex-col gap-1.5">
            {legendKeys.map((k) => (
              <div key={k} className="flex items-center gap-2 text-[12.5px]">
                <i className="tl-swatch" style={{ background: colorOf(k, top) }} />
                <span className="truncate text-ink-dim">{nameOf(k, t)}</span>
                <span className="ml-auto shrink-0 tabular-nums text-ink-faint">
                  {spanLabel(k === OTHER_KEY ? otherTotal : totals[k])}
                </span>
              </div>
            ))}
          </div>
        )}
        {size === 'l' && (
          <div className="mt-4">
            <div className="mb-1.5 text-[11.5px] text-ink-faint">
              Yesterday{yesterdayTotal ? ` · ${spanLabel(yesterdayTotal)}` : ' · nothing counted'}
            </div>
            {yesterdayTotal > 0 && (
              <Bars
                day={t.yesterday}
                top={top}
                height={44}
                nowHour={null}
                hover={hover?.day === 'yesterday' ? hover.hour : null}
                onHover={(h) => setHover(h === null ? null : { day: 'yesterday', hour: h })}
                label="Yesterday, hour by hour"
              />
            )}
          </div>
        )}
        {!total && (
          <p className="mt-2 text-[12px] leading-relaxed text-ink-faint">
            Nova notes which program is in front while it runs (time away isn’t counted).
          </p>
        )}
      </>
    )
  }

  return (
    <div id="widget-timeline">
      <Card title="Day timeline">{body}</Card>
    </div>
  )
}

/** Memoized: it keeps its own data, so hub re-renders skip it. */
export const TimelineWidget = memo(TimelineWidgetView)
