// Whether the mini dock is open (main owns it; 'dock:open' says when it changes).
import { useEffect, useState } from 'react'

export function useDockOpen(): boolean {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    window.api
      .getDockOpen()
      .then(setOpen)
      .catch(() => {})
    return window.api.onDockOpen(setOpen)
  }, [])
  return open
}
