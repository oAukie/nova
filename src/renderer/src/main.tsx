import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { Dock } from './components/Dock'
import { QuickBar } from './components/QuickBar'

// The same page runs the hub, the mini dock (src/main/dock.ts loads it with ?view=dock) and the Quick bar
// (src/main/quick.ts, ?view=quick).
const view = new URLSearchParams(location.search).get('view')
if (view === 'dock') {
  document.documentElement.dataset.view = 'dock'
  document.title = 'Nova dock'
} else if (view === 'quick') {
  document.documentElement.dataset.view = 'quick'
  document.title = 'Nova quick search'
}

performance.mark('nova:start')
createRoot(document.getElementById('root')!).render(<StrictMode>{view === 'dock' ? <Dock /> : view === 'quick' ? <QuickBar /> : <App />}</StrictMode>)
