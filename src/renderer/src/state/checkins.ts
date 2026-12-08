// Habit tracker data (3.0): main's checkins.json, loaded on mount and kept current by 'checkins:changed'. `today`
// (local 'YYYY-MM-DD') is read with the data and re-read each minute and when the page is shown, so render stays
// pure and the widget turns over at midnight.
import { useEffect, useState } from 'react'
import type { Checkins } from '@shared/types'
import { dateOf } from '@shared/checkins'

export interface CheckinsInfo {
  checkins: Checkins
  today: string
  loaded: boolean
}

const EMPTY: CheckinsInfo = { checkins: { version: 1, habits: [], done: {} }, today: '', loaded: false }

export function useCheckins(): CheckinsInfo {
  const [info, setInfo] = useState<CheckinsInfo>(EMPTY)
  useEffect(() => {
    let live = true
    const stamp = (c?: Checkins): void =>
      setInfo((cur) => {
        const today = dateOf(Date.now())
        if (!c && today === cur.today) return cur
        return { checkins: c ?? cur.checkins, today, loaded: cur.loaded || !!c }
      })
    window.api
      .getCheckins()
      .then((c) => live && c && stamp(c))
      .catch(() => {})
    const off = window.api.onCheckinsChanged((c) => stamp(c))
    const onShow = (): void => {
      if (document.visibilityState === 'visible') stamp()
    }
    document.addEventListener('visibilitychange', onShow)
    const timer = setInterval(() => stamp(), 60_000)
    return () => {
      live = false
      off()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [])
  return info
}
