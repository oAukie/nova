// Switching the active layout profile from the main process (the profile auto-switch, the tray menu, and the
// renderer's switchProfile call all end up here). The renderer is told through 'config:changed'.
import { withActiveProfile } from '@shared/profiles'
import { getConfig, saveConfig } from './store'
import { broadcast } from './windows'
import { log } from './log'

export function switchProfile(id: string, why: string): boolean {
  const config = getConfig()
  const next = withActiveProfile(config, id)
  if (next === config) return false
  saveConfig(next).catch((err) => log('profile switch: save failed', String(err)))
  broadcast('config:changed', getConfig())
  const name = (pid: string): string => config.profiles.find((p) => p.id === pid)?.name ?? pid
  log('profile:', name(config.activeProfile), '→', name(id), `(${why})`)
  return true
}
