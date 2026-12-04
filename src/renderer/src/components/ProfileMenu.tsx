// The profile chip in the title bar ("Main ▾"), its menu, and the "New profile" dialog.
import { useState } from 'react'
import { Briefcase, Check, ChevronDown, Copy, Layers, Plus, Settings2, Square } from 'lucide-react'
import type { ProfileMeta } from '@shared/types'
import { scheduleLabel } from '@shared/schedule'
import { ContextMenu } from './ContextMenu'
import { Modal } from './Modal'

export function ProfileChip({
  profiles,
  active,
  workReason,
  onToggleWork,
  onSwitch,
  onNew,
  onManage
}: {
  profiles: ProfileMeta[]
  active: string
  /** Why Work Mode is on right now (the profile, or a focus round), or null. */
  workReason: 'profile' | 'focus' | null
  onToggleWork: () => void
  onSwitch: (id: string) => void
  onNew: () => void
  onManage: () => void
}): React.JSX.Element {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const current = profiles.find((p) => p.id === active)
  const title = workReason
    ? workReason === 'focus'
      ? 'Switch profile. Work Mode is on during this focus round.'
      : `Switch profile. Work Mode is on for ${current?.name ?? 'this profile'}.`
    : 'Switch profile'
  return (
    <>
      <button
        className={`profile-chip no-drag ${workReason ? 'work-on' : ''}`}
        title={title}
        aria-haspopup="menu"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (menu) return setMenu(null)
          const r = e.currentTarget.getBoundingClientRect()
          setMenu({ x: r.left, y: r.bottom + 6 })
        }}
      >
        {workReason ? (
          <Briefcase size={12} strokeWidth={2} className="text-accent-2" />
        ) : (
          <Layers size={12} strokeWidth={2} className="text-ink-faint" />
        )}
        <span className="max-w-[140px] truncate">{current?.name ?? 'Main'}</span>
        {workReason && <span className="text-[10.5px] font-semibold text-accent-2">Work</span>}
        <ChevronDown size={12} className="text-ink-faint" />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={[
            ...profiles.map((p) => {
              const when = scheduleLabel(p.schedule)
              return {
                label: when ? `${p.name} · ${when}` : p.name,
                icon: p.id === active ? Check : Square,
                onSelect: () => p.id !== active && onSwitch(p.id)
              }
            }),
            {
              label: current?.workMode ? 'Turn Work Mode off' : 'Turn Work Mode on',
              icon: Briefcase,
              onSelect: onToggleWork
            },
            { label: 'New profile…', icon: Plus, onSelect: onNew },
            { label: 'Manage profiles…', icon: Settings2, onSelect: onManage }
          ]}
        />
      )}
    </>
  )
}

export function NewProfileDialog({
  open,
  currentName,
  onCreate,
  onClose
}: {
  open: boolean
  currentName: string
  onCreate: (name: string, copyCurrent: boolean) => void
  onClose: () => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [copy, setCopy] = useState(false)
  // Each opening starts fresh ("adjust state during render" instead of an effect).
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setName('')
      setCopy(false)
    }
  }
  const create = (): void => {
    if (!name.trim()) return
    onCreate(name.trim(), copy)
    onClose()
  }
  return (
    <Modal
      open={open}
      title="New profile"
      onClose={onClose}
      width={440}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!name.trim()} onClick={create}>
            Create and switch
          </button>
        </>
      }
    >
      <p className="mb-4 text-[13px] leading-relaxed text-ink-dim">
        A profile is its own set of sections and tiles, like Work and Gaming. Switch between them
        from the title bar.
      </p>
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] text-ink-faint">Name</span>
        <input
          autoFocus
          className="input"
          maxLength={40}
          placeholder="e.g. Gaming"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && create()}
        />
      </label>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className={`big-choice ${!copy ? 'chip-on' : ''}`} onClick={() => setCopy(false)}>
          <Plus size={16} />
          <span className="text-[13px] font-semibold">Start empty</span>
          <span className="text-[11.5px] text-ink-faint">
            Apps and Games sections, ready to fill
          </span>
        </button>
        <button className={`big-choice ${copy ? 'chip-on' : ''}`} onClick={() => setCopy(true)}>
          <Copy size={16} />
          <span className="text-[13px] font-semibold">Copy “{currentName}”</span>
          <span className="text-[11.5px] text-ink-faint">
            Same tiles, then change what you like
          </span>
        </button>
      </div>
    </Modal>
  )
}
