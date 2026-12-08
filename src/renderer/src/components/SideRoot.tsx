// The side screen's page (?view=side) loads its code on demand: only the side screen's own window needs it.
import { lazy, Suspense } from 'react'
import { loadSide } from '../lib/dialogs'

const SideScreen = lazy(() => loadSide().then((m) => ({ default: m.SideScreen })))

export function SideRoot(): React.JSX.Element {
  return (
    <Suspense fallback={null}>
      <SideScreen />
    </Suspense>
  )
}
