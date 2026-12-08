// The activity summary (screen time, sessions, the 3.0 day timeline) from main's tracker: loaded on mount, then
// pushed by main about once a minute while a window is on screen.
import { useEffect, useState } from 'react'
import type { ActivitySummary } from '@shared/types'

export function useActivity(): ActivitySummary | null {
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
