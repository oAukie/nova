import { useState } from 'react'

/**
 * true from the first time `on` is true, forever after. Lazy dialogs mount on first open and then stay mounted, so
 * their close animations still play and later opens are instant.
 */
export function useLatch(on: boolean): boolean {
  const [latched, setLatched] = useState(on)
  if (on && !latched) setLatched(true) // adjusting state during render (no effect needed)
  return latched || on
}
