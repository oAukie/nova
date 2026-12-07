// Installed browsers (2.6), read when a dialog that offers "Open in" opens (main caches the list).
import { useEffect, useState } from 'react'
import type { BrowserInfo } from '@shared/types'

export function useBrowsers(active: boolean): BrowserInfo[] | null {
  const [list, setList] = useState<BrowserInfo[] | null>(null)
  useEffect(() => {
    if (!active) return
    let live = true
    window.api
      .listBrowsers()
      .then((l) => live && setList(l))
      .catch(() => live && setList([]))
    return () => {
      live = false
    }
  }, [active])
  return list
}
