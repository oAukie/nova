import { createContext, useContext } from 'react'
import type { ClockFormat } from '../lib/time'

/** Settings → Look → Clock, resolved (App provides it): 12/24-hour and seconds for every time Nova shows. */
export const ClockContext = createContext<ClockFormat>({ seconds: false })

export const useClock = (): ClockFormat => useContext(ClockContext)
