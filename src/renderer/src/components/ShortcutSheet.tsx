// "?" (or searching "shortcuts"): every keyboard shortcut Nova knows, including the tiles' own (2.3).
import { Modal } from './Modal'
import type { AppInfo, LaunchItem } from '@shared/types'
import { cleanHotkey, hotkeyLabel, type FullSettings } from '@shared/settings'

function Keys({ keys }: { keys: string }): React.JSX.Element {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {keys.split(' + ').map((k, i) => (
        <span key={i} className="kbd text-ink-dim">
          {k}
        </span>
      ))}
    </span>
  )
}

function Row({
  label,
  keys,
  note
}: {
  label: string
  keys: string | null
  note?: string
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 py-[5px]">
      <span className="min-w-0 flex-1 truncate text-[13px] text-ink">
        {label}
        {note && <span className="ml-2 text-[11.5px] text-[#ff9b8f]">{note}</span>}
      </span>
      {keys ? <Keys keys={keys} /> : <span className="text-[12px] text-ink-faint">Off</span>}
    </div>
  )
}

function Group({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section>
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        {title}
      </h3>
      {children}
    </section>
  )
}

export function ShortcutSheet({
  open,
  onClose,
  settings,
  info,
  tiles
}: {
  open: boolean
  onClose: () => void
  settings: FullSettings
  info: AppInfo | null
  tiles: LaunchItem[]
}): React.JSX.Element {
  const label = (accel: string): string | null => (accel ? hotkeyLabel(accel) : null)
  const taken = new Set(info?.tileHotkeysTaken ?? [])
  const withKeys = tiles
    .map((t) => ({ tile: t, key: cleanHotkey(t.hotkey) }))
    .filter((t): t is { tile: LaunchItem; key: string } => !!t.key)
  const busy = 'another app has it'
  return (
    <Modal open={open} title="Keyboard shortcuts" onClose={onClose} width={620}>
      <div className="grid grid-cols-2 gap-x-8 gap-y-5 pb-1">
        <div className="space-y-5">
          <Group title="Anywhere in Windows">
            <Row
              label="Show or hide Nova"
              keys={label(settings.hotkey)}
              note={info && !info.hotkeyOk ? busy : undefined}
            />
            <Row
              label="Quick search"
              keys={label(settings.quickHotkey)}
              note={info && !info.quickHotkeyOk ? busy : undefined}
            />
            <Row label="Mini dock" keys={label(settings.dockHotkey)} />
            <Row
              label="In-game panel"
              keys={label(settings.panelHotkey)}
              note={info && settings.panelHotkey && !info.panelHotkeyOk ? busy : undefined}
            />
          </Group>
          <Group title="Your tiles">
            {withKeys.length ? (
              withKeys.map(({ tile, key }) => (
                <Row
                  key={tile.id}
                  label={tile.name}
                  keys={hotkeyLabel(key)}
                  note={taken.has(key) ? busy : undefined}
                />
              ))
            ) : (
              <p className="py-1 text-[12.5px] leading-relaxed text-ink-faint">
                Give any tile its own shortcut: right-click it → Edit → Shortcut.
              </p>
            )}
          </Group>
        </div>
        <div className="space-y-5">
          <Group title="Search">
            <Row label="Search" keys="Ctrl + K" />
            <Row label="Or just start typing" keys="A + B + C" />
            <Row label="Move through the results" keys="↑ + ↓" />
            <Row label="Open the selected result" keys="Enter" />
            <Row label="Clear the search" keys="Esc" />
          </Group>
          <Group title="Board">
            <Row label="Move between tiles" keys="← + ↑ + → + ↓" />
            <Row label="Open the focused tile" keys="Enter" />
            <Row label="Rearrange (edit mode)" keys="Ctrl + E" />
            <Row label="Settings" keys="Ctrl + ," />
            <Row
              label="Controller view"
              keys={settings.padOpens ? 'Any controller button' : null}
            />
            <Row label="This list" keys="?" />
          </Group>
        </div>
      </div>
    </Modal>
  )
}
