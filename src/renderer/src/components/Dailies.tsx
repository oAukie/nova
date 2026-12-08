// Dailies widget (3.0): every game with dailies or weeklies still to do, the soonest reset first. Click a row to
// open that game's dailies (its game page, or the notebook dialog for a program tile). The data is the gamebook
// (state/gamebook.ts); the countdowns move once a minute while the widget is on screen.
import { memo, useEffect, useState } from 'react'
import { CalendarCheck } from 'lucide-react'
import type { WidgetSize } from '@shared/types'
import { dailyStatus } from '@shared/dailies'
import { countdownLabel } from '@shared/events'
import { Card } from './Widgets'
import { ItemIcon } from './ItemIcon'
import { useGamebook } from '../state/gamebook'

export interface DailyGame {
  key: string
  name: string
  icon?: string
  cover?: string
}

const ROWS: Record<WidgetSize, number> = { s: 2, m: 5, l: 10 }

function DailiesWidgetView({
  size = 'm',
  games,
  onOpen
}: {
  size?: WidgetSize
  /** Names and art by gamebook key (library games and program tiles). */
  games: ReadonlyMap<string, DailyGame>
  onOpen: (key: string, name: string) => void
}): React.JSX.Element {
  const { book, at } = useGamebook()
  const [now, setNow] = useState(at)
  if (at > now) setNow(at) // a reset or a change moved the book's clock on
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

  const rows = Object.entries(book.games)
    .filter(([, e]) => e.dailies?.items.length)
    .map(([key, e]) => ({ key, st: dailyStatus(e.dailies, now) }))
  const left = rows.filter((r) => r.st.left > 0).sort((a, b) => a.st.next - b.st.next)
  const nextAll = Math.min(...rows.map((r) => r.st.next))

  let body: React.ReactNode
  if (!rows.length)
    body = (
      <p className="text-[12.5px] leading-relaxed text-ink-faint">
        Keep track of a game’s daily and weekly tasks: open a game’s page (Details…) and add them under Dailies, or
        type “dailies” and the game’s name in search.
      </p>
    )
  else if (!left.length)
    body = (
      <div className="flex items-center gap-2.5 text-[12.5px] text-ink-dim">
        <CalendarCheck size={16} className="shrink-0 text-ink-faint" />
        <span>
          All done.{' '}
          {Number.isFinite(nextAll) && (
            <span className="text-ink-faint">Next reset in {countdownLabel(nextAll - now)}.</span>
          )}
        </span>
      </div>
    )
  else
    body = (
      <div className="flex flex-col gap-2">
        {left.slice(0, ROWS[size]).map(({ key, st }) => {
          const g = games.get(key)
          const name = g?.name ?? 'A game'
          return (
            <button
              key={key}
              className="daily-row"
              onClick={() => onOpen(key, name)}
              title={`Open ${name}’s dailies`}
            >
              <ItemIcon item={{ name, icon: g?.icon, cover: g?.cover, kind: 'game' }} size={28} />
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[13px] text-ink-dim">{name}</span>
                <span className="block text-[11.5px] text-ink-faint">
                  {st.left} of {st.total} left
                </span>
              </span>
              <span className="shrink-0 text-right text-[11.5px] tabular-nums text-ink-faint">
                resets in
                <br />
                {countdownLabel(st.next - now)}
              </span>
            </button>
          )
        })}
        {left.length > ROWS[size] && (
          <div className="text-[11.5px] text-ink-faint">+ {left.length - ROWS[size]} more</div>
        )}
      </div>
    )

  return (
    <div id="widget-dailies">
      <Card title="Dailies">{body}</Card>
    </div>
  )
}

/** Memoized: hub re-renders skip it unless the games map or the handler changes. */
export const DailiesWidget = memo(DailiesWidgetView)
