// Recent documents for "Jump back in" (2.3): Windows' own Recent list, read by main. Fetched when Nova shows and
// at most every 30 s while it stays on screen.
import { useEffect, useState } from 'react'
import type { FileEntry } from '@shared/types'

const EVERY_MS = 30_000

export function useRecentFiles(enabled: boolean): FileEntry[] {
  const [files, setFiles] = useState<FileEntry[]>([])
  useEffect(() => {
    if (!enabled) return
    let last = 0
    const load = (): void => {
      if (document.hidden || Date.now() - last < EVERY_MS) return
      last = Date.now()
      window.api
        .recentFiles()
        .then(setFiles)
        .catch(() => {})
    }
    load()
    const id = setInterval(load, EVERY_MS)
    document.addEventListener('visibilitychange', load)
    window.addEventListener('focus', load)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener('focus', load)
    }
  }, [enabled])
  return enabled ? files : []
}
