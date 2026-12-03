// Layout profiles (Work, Gaming, …). The active profile's sections live in NovaConfig.sections, so most code never
// needs to know about profiles; inactive profiles keep theirs in ProfileMeta.sections. Shared by main and renderer.
import type { LaunchItem, NovaConfig, ProfileMeta, Section } from './types'

export const MAIN_PROFILE = 'main'

const withoutSections = (p: ProfileMeta): ProfileMeta => {
  const copy = { ...p }
  delete copy.sections
  return copy
}

/** The config with `id` as the active profile: the current layout moves into its profile, the chosen one's comes out. */
export function withActiveProfile(config: NovaConfig, id: string): NovaConfig {
  if (id === config.activeProfile) return config
  const target = config.profiles.find((p) => p.id === id)
  if (!target) return config
  return {
    ...config,
    sections: target.sections ?? [],
    activeProfile: id,
    profiles: config.profiles.map((p) =>
      p.id === config.activeProfile ? { ...p, sections: config.sections } : p.id === id ? withoutSections(p) : p
    )
  }
}

export function activeProfileOf(config: NovaConfig): ProfileMeta {
  return config.profiles.find((p) => p.id === config.activeProfile) ?? { id: config.activeProfile, name: 'Main' }
}

/** Every section of every profile (the active one first). */
export function allSections(config: NovaConfig): Section[] {
  return [
    ...config.sections,
    ...config.profiles.filter((p) => p.id !== config.activeProfile).flatMap((p) => p.sections ?? [])
  ]
}

export function allItems(config: NovaConfig): LaunchItem[] {
  return allSections(config).flatMap((s) => s.items)
}

/** Strip the active profile's own copy of sections (it's the top-level `sections`). */
export function tidyProfiles(profiles: ProfileMeta[], active: string): ProfileMeta[] {
  return profiles.map((p) => (p.id === active ? withoutSections(p) : { ...p, sections: p.sections ?? [] }))
}
