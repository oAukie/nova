import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { Dock } from './components/Dock'

// The same page runs the hub and the mini dock (src/main/dock.ts loads it with ?view=dock).
const view = new URLSearchParams(location.search).get('view')
if (view === 'dock') {
  document.documentElement.dataset.view = 'dock'
  document.title = 'Nova dock'
}

createRoot(document.getElementById('root')!).render(<StrictMode>{view === 'dock' ? <Dock /> : <App />}</StrictMode>)
