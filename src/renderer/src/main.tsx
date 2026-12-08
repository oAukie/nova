import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { Dock } from './components/Dock'
import { QuickBar } from './components/QuickBar'
import { PanelRoot } from './components/PanelRoot'
import { SideRoot } from './components/SideRoot'

// The same page runs the hub, the mini dock (src/main/dock.ts loads it with ?view=dock), the Quick bar
// (src/main/quick.ts, ?view=quick), the in-game panel (src/main/panel.ts, ?view=panel) and the side screen
// (src/main/side.ts, ?view=side).
const view = new URLSearchParams(location.search).get('view')
if (view === 'dock') {
  document.documentElement.dataset.view = 'dock'
  document.title = 'Nova dock'
} else if (view === 'quick') {
  document.documentElement.dataset.view = 'quick'
  document.title = 'Nova quick search'
} else if (view === 'panel') {
  document.documentElement.dataset.view = 'panel'
  document.title = 'Nova panel'
} else if (view === 'side') {
  document.documentElement.dataset.view = 'side'
  document.title = 'Nova side screen'
}

performance.mark('nova:start')
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {view === 'dock' ? (
      <Dock />
    ) : view === 'quick' ? (
      <QuickBar />
    ) : view === 'panel' ? (
      <PanelRoot />
    ) : view === 'side' ? (
      <SideRoot />
    ) : (
      <App />
    )}
  </StrictMode>
)
