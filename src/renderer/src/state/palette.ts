// Adaptive accent (2.6): two colors from a picture in Nova's icons folder (a game cover). Main reads the file and
// caches the answer per file; this just asks again when the file changes.
import { useEffect, useState } from 'react'

export function useArtPalette(file: string | undefined): [string, string] | null {
  const [got, setGot] = useState<{ file: string; colors: [string, string] | null } | null>(null)
  useEffect(() => {
    if (!file) return
    let live = true
    window.api
      .artPalette(file)
      .then((colors) => live && setGot({ file, colors }))
      .catch(() => live && setGot({ file, colors: null }))
    return () => {
      live = false
    }
  }, [file])
  return file && got?.file === file ? got.colors : null
}
