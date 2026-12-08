// Game notebooks and dailies (3.0) on the page side. Main owns gamebook.json; a window loads it once and follows
// 'gamebook:changed'. `at` is "now" for the dailies: read when the book loads or changes, at the next reset and when
// the window comes back on screen, so render stays pure and covers re-render only when a count can change.
import { createContext, useContext, useEffect, useState } from 'react'
import type { Gamebook } from '@shared/types'
import { dailyStatus, type DailyStatus } from '@shared/dailies'

export interface GamebookInfo {
  book: Gamebook
  at: number
}

const EMPTY: GamebookInfo = { book: { version: 1, games: {} }, at: 0 }
export const GamebookContext = createContext<GamebookInfo>(EMPTY)

/** Longest wait between two looks at the clock (a reset a week away still gets checked now and then). */
const MAX_WAIT_MS = 6 * 3_600_000

export function useGamebookState(): GamebookInfo {
  const [info, setInfo] = useState<GamebookInfo>(EMPTY)

  useEffect(() => {
    let live = true
    window.api
      .getGamebook()
      .then((book) => live && book && setInfo({ book, at: Date.now() }))
      .catch(() => {})
    const off = window.api.onGamebookChanged((key, entry) =>
      setInfo((cur) => {
        const games = { ...cur.book.games }
        if (entry) games[key] = entry
        else delete games[key]
        return { book: { version: 1, games }, at: Date.now() }
      })
    )
    const onShow = (): void => {
      if (document.visibilityState === 'visible') setInfo((cur) => ({ ...cur, at: Date.now() }))
    }
    document.addEventListener('visibilitychange', onShow)
    return () => {
      live = false
      off()
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [])

  // Wake up at the next reset of any game, so ticks clear and counts come back.
  useEffect(() => {
    if (!info.at) return
    let next = Infinity
    for (const entry of Object.values(info.book.games)) next = Math.min(next, dailyStatus(entry.dailies, info.at).next)
    if (!Number.isFinite(next)) return
    const t = setTimeout(
      () => setInfo((cur) => ({ ...cur, at: Date.now() })),
      Math.min(MAX_WAIT_MS, Math.max(500, next - Date.now() + 500))
    )
    return () => clearTimeout(t)
  }, [info])

  return info
}

export function useGamebook(): GamebookInfo {
  return useContext(GamebookContext)
}

/** A game's dailies right now (left / total / next reset); zeros when it has none. */
export function useDailyStatus(key: string | null | undefined): DailyStatus {
  const { book, at } = useGamebook()
  return dailyStatus(key ? book.games[key]?.dailies : undefined, at)
}
