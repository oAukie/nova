// config.json versions (3.1). Pure, so it has unit checks; main/store.ts uses it on load.

export const CONFIG_VERSION = 3

/**
 * The one-time copy kept when a config.json isn't this Nova's version: Nova 2.x → config.v2-backup.json, older →
 * config.v1-backup.json, and a file from a NEWER Nova (after going back to an older one) → config.v<N>-backup.json,
 * so whatever the newer Nova saved isn't lost. Null when nothing needs keeping.
 */
export function configBackupName(version: unknown): { name: string; newer: boolean } | null {
  if (version === CONFIG_VERSION) return null
  if (typeof version === 'number' && Number.isInteger(version) && version > CONFIG_VERSION && version < 1000)
    return { name: `config.v${version}-backup.json`, newer: true }
  return { name: version === 2 ? 'config.v2-backup.json' : 'config.v1-backup.json', newer: false }
}
