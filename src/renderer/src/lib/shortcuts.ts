// Per-tile shortcuts (2.3): turning a key press into an Electron accelerator, and spotting clashes with Nova's own
// shortcuts and other tiles. (Clashes with other apps are checked by main: api.testHotkey.)
import type { LaunchItem } from '@shared/types'
import { cleanHotkey, type FullSettings } from '@shared/settings'

export interface ShortcutScope {
  /** Every tile (all profiles): a shortcut belongs to one tile only. */
  tiles: LaunchItem[]
  /** Nova's own shortcuts (hub, Quick bar, dock, copy screenshot, in-game panel), which always win. */
  reserved: { key: string; label: string }[]
}

export function reservedShortcuts(s: FullSettings): ShortcutScope['reserved'] {
  return [
    { key: s.hotkey, label: 'Nova’s own shortcut' },
    { key: s.quickHotkey, label: 'the Quick search shortcut' },
    { key: s.dockHotkey, label: 'the mini dock shortcut' },
    { key: s.shotHotkey, label: 'the copy-screenshot shortcut' },
    { key: s.panelHotkey, label: 'the in-game panel shortcut' }
  ].filter((r) => !!r.key)
}

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>

/**
 * A key press → "Control+Alt+G". null while only modifiers are held; 'invalid' for anything a tile can't use (it
 * needs Ctrl or Alt, plus a letter, a number or F1-F24; the Windows key is left to Windows).
 */
export function acceleratorOf(e: KeyPress): string | null | 'invalid' {
  if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return null
  if (e.metaKey) return 'invalid'
  const key =
    /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? /^(F\d{1,2})$/.exec(e.code)?.[1]
  if (!key) return 'invalid'
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean)
  return cleanHotkey([...mods, key].join('+')) ?? 'invalid'
}

/** Who already has this shortcut ("already the mini dock shortcut", "already used by Discord"), or null when it's free. */
export function conflictOf(accel: string, itemId: string, scope: ShortcutScope): string | null {
  const own = scope.reserved.find((r) => r.key === accel)
  if (own) return `already ${own.label}`
  const tile = scope.tiles.find((t) => t.id !== itemId && cleanHotkey(t.hotkey) === accel)
  return tile ? `already used by ${tile.name}` : null
}
