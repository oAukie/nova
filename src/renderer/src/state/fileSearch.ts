// File search (3.0): the Files group under the search results. Asks main 150 ms after typing stops, from 2
// characters. Main reads Windows' search index (see src/main/fileSearch.ts); the page only gets ids.
import { useEffect, useState } from 'react'
import type { FileEntry } from '@shared/types'

const WAIT_MS = 150

export function useFileSearch(query: string, enabled: boolean): FileEntry[] {
  const text = enabled ? query.replace(/\s+/g, ' ').trim() : ''
  const [found, setFound] = useState<{ text: string; list: FileEntry[] }>({ text: '', list: [] })
  useEffect(() => {
    if (text.length < 2) return
    let live = true
    const timer = setTimeout(() => {
      window.api
        .searchFiles(text)
        .then((list) => live && setFound({ text, list: list ?? [] }))
        .catch(() => live && setFound({ text, list: [] }))
    }, WAIT_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [text])
  if (text.length < 2) return []
  // While the next answer is on its way, keep the last one if it was for the start of this text (no flicker).
  return found.text === text || text.toLowerCase().startsWith(found.text.toLowerCase()) ? found.list : []
}
