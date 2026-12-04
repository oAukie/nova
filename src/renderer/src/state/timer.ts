// The focus timer's state, kept in main and pushed to every window (the widget, the dock, Work Mode during focus).
import { useEffect, useState } from 'react'
import type { TimerState } from '@shared/types'

export function useTimerState(): TimerState | null {
  const [timer, setTimer] = useState<TimerState | null>(null)
  useEffect(() => {
    window.api
      .getTimer()
      .then(setTimer)
      .catch(() => {})
    return window.api.onTimer(setTimer)
  }, [])
  return timer
}
