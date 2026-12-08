// The in-game panel's page (?view=panel) loads its code on demand: only the panel's own window needs it.
import { lazy, Suspense } from 'react'
import { loadPanel } from '../lib/dialogs'

const GamePanel = lazy(() => loadPanel().then((m) => ({ default: m.GamePanel })))

export function PanelRoot(): React.JSX.Element {
  return (
    <Suspense fallback={null}>
      <GamePanel />
    </Suspense>
  )
}
