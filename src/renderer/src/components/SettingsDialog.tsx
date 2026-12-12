import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Briefcase,
  Check,
  Clock,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Monitor,
  Plus,
  RefreshCw,
  RotateCw,
  Sparkles,
  Trash2,
  Upload
} from 'lucide-react'
import type {
  AppInfo,
  BackupSnapshot,
  BackupSummary,
  CaptureSource,
  ProfileMeta,
  ProfileSchedule,
  Page,
  Settings,
  SideDisplay,
  Theme,
  UpdateStatus
} from '@shared/types'
import {
  DOCK_HOTKEY_CHOICES,
  SHOT_HOTKEY_CHOICES,
  GAME_LIMITS,
  HOTKEY_CHOICES,
  QUICK_HOTKEY_CHOICES,
  PANEL_HOTKEY_CHOICES,
  TINT_RANGE,
  type FullSettings
} from '@shared/settings'
import { clearRecentSearches } from '../state/recentSearches'
import { DEFAULT_SCHEDULE, scheduleLabel } from '@shared/schedule'
import { useDockOpen } from '../state/dock'
import { Modal } from './Modal'
import { SearchShortcutsEditor } from './SearchShortcuts'
import { DayChips } from './DayChips'
import { GameStorage } from './Storage'
import { ACCENTS, iconUrl } from '../lib/visuals'
import { BUILT_IN_THEMES, themeById } from '@shared/theme'
import { AccentPicker, ThemePicker } from './ThemePicker'
import { useBrowsers } from '../state/browsers'

export interface ProfileControls {
  profiles: ProfileMeta[]
  active: string
  onSwitch: (id: string) => void
  onNew: () => void
  onUpdate: (
    id: string,
    patch: Partial<Pick<ProfileMeta, 'name' | 'accent' | 'look' | 'workMode' | 'schedule'>>
  ) => void
  onRemove: (id: string) => void
}

interface Props {
  open: boolean
  settings: FullSettings
  onChange: (patch: Partial<Settings>) => void
  onClose: () => void
  onPreviewIntro: () => void
  profiles: ProfileControls
  /** Scroll to this section when the dialog opens (e.g. 'profiles' from the title-bar menu). */
  focus?: string | null
}

/** A profile's weekly window: on/off, days, from/to. Main does the switching (src/main/schedule.ts). */
function ScheduleEditor({
  name,
  schedule,
  onChange
}: {
  name: string
  schedule?: ProfileSchedule
  onChange: (s: ProfileSchedule) => void
}): React.JSX.Element {
  const s = schedule ?? { ...DEFAULT_SCHEDULE, on: false }
  const set = (patch: Partial<ProfileSchedule>): void => onChange({ ...s, ...patch })
  const label = scheduleLabel(s)
  return (
    <div className="ml-1 flex flex-col gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3">
      <div className="flex items-center gap-3">
        <span className="flex-1 text-[12.5px] text-ink-dim">
          {s.on && label
            ? `Nova switches to ${name} ${label}, and back afterwards.`
            : `Switch to ${name} at set times`}
        </span>
        <Switch label={`Use ${name} at set times`} on={s.on} onChange={(on) => set({ on })} />
      </div>
      <div
        className={`flex flex-wrap items-center gap-2 ${s.on ? '' : 'pointer-events-none opacity-45'}`}
      >
        <DayChips days={s.days} onChange={(days) => set({ days })} />
        <span className="ml-2 text-[12px] text-ink-faint">from</span>
        <input
          type="time"
          className="input h-8 w-[104px] py-0"
          aria-label={`${name} starts at`}
          value={s.start.padStart(5, '0')}
          onChange={(e) => e.target.value && set({ start: e.target.value })}
        />
        <span className="text-[12px] text-ink-faint">to</span>
        <input
          type="time"
          className="input h-8 w-[104px] py-0"
          aria-label={`${name} ends at`}
          value={s.end.padStart(5, '0')}
          onChange={(e) => e.target.value && set({ end: e.target.value })}
        />
      </div>
      <p className="text-[11.5px] leading-snug text-ink-faint">
        Switching by hand still works: Nova only switches when the time starts and ends. While a
        game has switched profiles, the schedule waits until it closes.
      </p>
    </div>
  )
}

/** Settings → Profiles: rename, accent, Work Mode, schedule, switch, delete, and the game auto-switch. */
function ProfilesSection({
  controls,
  gamingProfile,
  themes,
  onChange
}: {
  controls: ProfileControls
  gamingProfile: string
  /** Saved themes (Settings.themes), offered next to the built-in ones. */
  themes: Theme[]
  onChange: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const { profiles, active } = controls
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [scheduleId, setScheduleId] = useState<string | null>(null)
  return (
    <Section title="Profiles" id="settings-profiles">
      <p className="-mt-1 text-[12px] leading-snug text-ink-faint">
        Each profile has its own sections and tiles. Switch from the chip next to “Nova” in the
        title bar, the tray icon, or by typing “profile” and its name in search.{' '}
        <Briefcase size={11} className="inline -mt-0.5" /> Work Mode hides games and distractions in
        that profile; <Clock size={11} className="inline -mt-0.5" /> switches to it at set times.
      </p>
      <div className="flex flex-col gap-2">
        {profiles.map((p) => (
          <div key={p.id} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input
                className="input h-8 min-w-0 flex-1"
                aria-label="Profile name"
                maxLength={40}
                value={p.name}
                onChange={(e) => controls.onUpdate(p.id, { name: e.target.value })}
              />
              <select
                className="input h-8 w-[150px] py-0"
                aria-label={`Look for ${p.name}`}
                title="The theme Nova shows while this profile is in use"
                value={
                  p.look && [...BUILT_IN_THEMES, ...themes].some((t) => t.id === p.look)
                    ? p.look
                    : ''
                }
                onChange={(e) =>
                  // Picking anything replaces a pre-2.6 profile accent.
                  controls.onUpdate(p.id, { look: e.target.value || undefined, accent: undefined })
                }
              >
                <option value="">
                  {p.accent && ACCENTS[p.accent] && !p.look
                    ? `Nova’s look, ${ACCENTS[p.accent].name} accent`
                    : 'Nova’s own look'}
                </option>
                <optgroup label="Themes">
                  {BUILT_IN_THEMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
                {themes.length > 0 && (
                  <optgroup label="Your themes">
                    {themes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <button
                className={`icon-btn !h-8 !w-8 shrink-0 ${p.workMode ? 'icon-btn-on' : ''}`}
                role="switch"
                aria-checked={!!p.workMode}
                aria-label={`Work Mode for ${p.name}`}
                title={
                  p.workMode
                    ? `Work Mode is on for ${p.name}: games and distractions are hidden. Click to turn it off.`
                    : `Turn on Work Mode for ${p.name}: hide games and distractions while it's in use`
                }
                onClick={() => controls.onUpdate(p.id, { workMode: !p.workMode || undefined })}
              >
                <Briefcase size={15} />
              </button>
              <button
                className={`icon-btn !h-8 !w-8 shrink-0 ${p.schedule?.on ? 'icon-btn-on' : ''}`}
                aria-expanded={scheduleId === p.id}
                aria-label={`Schedule for ${p.name}`}
                title={
                  scheduleLabel(p.schedule)
                    ? `Used ${scheduleLabel(p.schedule)}`
                    : `Use ${p.name} at set times`
                }
                onClick={() => setScheduleId((id) => (id === p.id ? null : p.id))}
              >
                <Clock size={15} />
              </button>
              {p.id === active ? (
                <span className="w-[70px] text-center text-[11.5px] font-semibold text-accent-2">
                  In use
                </span>
              ) : (
                <button className="btn !h-8 w-[70px] !px-0" onClick={() => controls.onSwitch(p.id)}>
                  Switch
                </button>
              )}
              <button
                className={`btn !h-8 !px-2.5 ${confirmId === p.id ? 'btn-danger' : ''}`}
                disabled={profiles.length < 2}
                title={
                  profiles.length < 2
                    ? 'Nova needs at least one profile'
                    : `Delete ${p.name} and its tiles`
                }
                onClick={() => {
                  if (confirmId !== p.id) return setConfirmId(p.id)
                  setConfirmId(null)
                  controls.onRemove(p.id)
                }}
                onBlur={() => setConfirmId((c) => (c === p.id ? null : c))}
              >
                {confirmId === p.id ? 'Delete?' : <Trash2 size={14} />}
              </button>
            </div>
            {scheduleId === p.id && (
              <ScheduleEditor
                name={p.name}
                schedule={p.schedule}
                onChange={(schedule) => controls.onUpdate(p.id, { schedule })}
              />
            )}
          </div>
        ))}
      </div>
      <button
        className="flex items-center gap-1.5 self-start text-[12.5px] text-accent hover:underline"
        onClick={controls.onNew}
      >
        <Plus size={13} /> New profile
      </button>
      <Row
        label="While a game is running"
        hint="Switch to this profile when a Steam or Epic game starts, and back when it closes. Works while Nova is hidden."
      >
        <select
          className="input w-[170px]"
          aria-label="Profile to use while a game is running"
          value={profiles.some((p) => p.id === gamingProfile) ? gamingProfile : ''}
          onChange={(e) => onChange({ gamingProfile: e.target.value })}
        >
          <option value="">Don’t switch</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Row>
    </Section>
  )
}

function Section({
  title,
  id,
  children
}: {
  title: string
  id?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section id={id} className="border-b border-white/[0.06] py-4 first:pt-1 last:border-0">
      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
        {title}
      </h3>
      <div className="flex flex-col gap-3.5">{children}</div>
    </section>
  )
}

function CaptureFolders({
  settings,
  change
}: {
  settings: FullSettings
  change: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const [sources, setSources] = useState<CaptureSource[] | null>(null)
  const key = JSON.stringify([settings.captureOff, settings.captureFolders])
  useEffect(() => {
    window.api
      .getCaptureSources()
      .then(setSources)
      .catch(() => setSources([]))
  }, [key])
  const toggle = (id: string, on: boolean): void =>
    change({
      captureOff: on ? settings.captureOff.filter((x) => x !== id) : [...settings.captureOff, id]
    })
  const add = (): void => {
    window.api
      .pickCaptureFolder()
      .then((p) => {
        if (p && !settings.captureFolders.includes(p))
          change({ captureFolders: [...settings.captureFolders, p] })
      })
      .catch(() => {})
  }
  const remove = (path: string): void => {
    // Custom ids are positional (custom:<n>), so drop any off-switches for custom folders with it.
    change({
      captureFolders: settings.captureFolders.filter((p) => p !== path),
      captureOff: settings.captureOff.filter((x) => !x.startsWith('custom:'))
    })
  }
  return (
    <div className="mb-3 ml-1 flex flex-col gap-1.5 rounded-xl bg-white/[0.03] p-3">
      {sources === null ? (
        <span className="text-[12px] text-ink-faint">Looking…</span>
      ) : sources.length === 0 ? (
        <span className="text-[12px] text-ink-faint">No capture folders found on this PC yet.</span>
      ) : (
        sources.map((s) => (
          <div key={s.id} className="flex items-center gap-3" title={s.path}>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] text-ink">{s.label}</div>
              <div className="truncate text-[11px] text-ink-faint">{s.path}</div>
            </div>
            {s.custom && (
              <button className="chip" onClick={() => remove(s.path)}>
                <Trash2 size={12} /> Remove
              </button>
            )}
            <Switch label={`Use ${s.label}`} on={s.on} onChange={(on) => toggle(s.id, on)} />
          </div>
        ))
      )}
      <button className="mt-1 self-start text-[12px] text-ink-faint hover:text-ink" onClick={add}>
        + Add a folder…
      </button>
    </div>
  )
}

function ClearHistory(): React.JSX.Element {
  const [step, setStep] = useState<'idle' | 'confirm' | 'done'>('idle')
  if (step === 'done') return <span className="text-[12.5px] text-ink-faint">Cleared</span>
  return step === 'confirm' ? (
    <div className="flex gap-1.5">
      <button className="btn" onClick={() => setStep('idle')}>
        Keep
      </button>
      <button
        className="btn btn-danger"
        onClick={() =>
          window.api
            .clearActivity()
            .then(() => setStep('done'))
            .catch(() => setStep('idle'))
        }
      >
        Clear history
      </button>
    </div>
  ) : (
    <button className="btn" onClick={() => setStep('confirm')}>
      Clear…
    </button>
  )
}

function DockSection({
  settings,
  change
}: {
  settings: FullSettings
  change: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const open = useDockOpen()
  return (
    <Section title="Mini dock" id="settings-dock">
      <Row
        label="Mini dock"
        hint="A small bar that floats over other windows: your favorite tiles, now playing, and the focus timer. Drag it anywhere. It hides while a game or video is full screen on its monitor."
      >
        <button className="btn" onClick={() => window.api.toggleDock()}>
          {open ? 'Hide the dock' : 'Show the dock'}
        </button>
      </Row>
      <Row
        label="What it shows"
        hint="Right-click a tile in Nova → Keep in the dock. Until you pick some, it shows the tiles you open most."
      >
        <span className="text-[12.5px] tabular-nums text-ink-faint">
          {settings.dockItems.length ? `${settings.dockItems.length} picked` : 'Your most used'}
        </span>
      </Row>
      <Row label="Dock shortcut" hint="Shows or hides the dock from anywhere.">
        <select
          className="input w-[200px]"
          aria-label="Shortcut to show or hide the mini dock"
          value={settings.dockHotkey}
          onChange={(e) => change({ dockHotkey: e.target.value })}
        >
          {DOCK_HOTKEY_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </Row>
      <Row
        label="Show it when Nova is minimized"
        hint="It goes away again when you bring Nova back."
      >
        <Switch
          label="Show the dock when Nova is minimized"
          on={settings.dockWhenMinimized}
          onChange={(dockWhenMinimized) => change({ dockWhenMinimized })}
        />
      </Row>
    </Section>
  )
}

/** 3.0: one page of the active profile on another monitor (src/main/side.ts). */
function SideSection({
  settings,
  change,
  pages
}: {
  settings: FullSettings
  change: (patch: Partial<Settings>) => void
  pages: Page[]
}): React.JSX.Element {
  const [displays, setDisplays] = useState<SideDisplay[] | null>(null)
  useEffect(() => {
    window.api
      .sideDisplays()
      .then(setDisplays)
      .catch(() => setDisplays([]))
  }, [])
  const missing =
    !!settings.sideDisplay && !!displays && !displays.some((d) => d.id === settings.sideDisplay)
  return (
    <Section title="Side screen" id="settings-side">
      <Row
        label="Side screen"
        hint="One of your pages, full size on another monitor, like a dashboard: tiles open from there and widgets stay live. Rearranging still happens here. ✕ or Alt+F4 on it turns it off; the tray and searching “side screen” turn it back on."
      >
        <Switch
          label="Show a page on another monitor"
          on={settings.sideScreen}
          onChange={(sideScreen) => change({ sideScreen })}
        />
      </Row>
      <Row
        label="Monitor"
        hint={
          displays && displays.length < 2
            ? 'Only one monitor is connected right now. The side screen waits for another one.'
            : 'If that monitor is unplugged or turned off, the side screen comes back with it.'
        }
      >
        <select
          className="input w-[220px]"
          aria-label="Monitor for the side screen"
          value={settings.sideDisplay}
          onChange={(e) => change({ sideDisplay: e.target.value })}
        >
          <option value="">Another monitor (automatic)</option>
          {(displays ?? []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.label} · {d.width}×{d.height}
              {d.primary ? ' (main)' : ''}
            </option>
          ))}
          {missing && <option value={settings.sideDisplay}>A monitor that isn’t connected</option>}
        </select>
      </Row>
      <Row
        label="Page"
        hint="A page of the profile you’re using (another profile shows its first page)."
      >
        <select
          className="input w-[220px]"
          aria-label="Page for the side screen"
          value={pages.some((p) => p.id === settings.sidePage) ? settings.sidePage : ''}
          onChange={(e) => change({ sidePage: e.target.value })}
        >
          <option value="">First page</option>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Row>
    </Section>
  )
}

function Row({
  label,
  hint,
  id,
  children
}: {
  label: string
  hint?: React.ReactNode
  /** Lets openSettings('<id>') scroll here (the element gets id="settings-<id>"). */
  id?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-4" id={id ? `settings-${id}` : undefined}>
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] text-ink">{label}</div>
        {hint && <div className="mt-0.5 text-[12px] leading-snug text-ink-faint">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  )
}

function Switch({
  on,
  onChange,
  label
}: {
  on: boolean
  onChange: (v: boolean) => void
  label: string
}): React.JSX.Element {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!on)}
    />
  )
}

function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}): React.JSX.Element {
  return (
    <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[12.5px]">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1.5 transition-colors ${value === o.value ? 'bg-white/[0.13] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function updateText(s: UpdateStatus | null): string {
  switch (s?.state) {
    case 'disabled':
      return 'Only the installed Nova checks for updates.'
    case 'checking':
      return 'Checking for updates…'
    case 'none':
      return `You’re up to date (checked ${new Date(s.checkedAt).toLocaleTimeString(undefined, { timeStyle: 'short' })}).`
    case 'downloading':
      return `Downloading Nova ${s.version}… ${s.percent}%`
    case 'ready':
      return `Nova ${s.version} is ready. It installs when you restart Nova.`
    case 'error':
      return `${s.message} Try again later.`
    default:
      return 'New versions come from Nova’s GitHub page.'
  }
}

/** The updater's status in main (null until it answers), kept current while the caller is mounted. */
function useUpdateStatus(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    let live = true
    window.api
      .getUpdateStatus()
      .then((s) => live && setStatus(s))
      .catch(() => {})
    const off = window.api.onUpdateStatus(setStatus)
    return () => {
      live = false
      off()
    }
  }, [])
  return status
}

/** Version status, Check now / Restart to update, and the auto-update switch. */
function UpdatesSection({
  auto,
  onAuto
}: {
  auto: boolean
  onAuto: (on: boolean) => void
}): React.JSX.Element {
  const status = useUpdateStatus()
  const state = status?.state
  return (
    <Section title="Updates">
      <Row label="Nova updates" hint={updateText(status)}>
        {state === 'ready' ? (
          <button className="btn btn-primary" onClick={() => window.api.installUpdate()}>
            <RotateCw size={14} /> Restart to update
          </button>
        ) : (
          <button
            className="btn"
            disabled={
              !status || state === 'disabled' || state === 'checking' || state === 'downloading'
            }
            onClick={() => window.api.checkForUpdates().catch(() => {})}
          >
            <RefreshCw size={14} className={state === 'checking' ? 'animate-spin' : ''} /> Check now
          </button>
        )}
      </Row>
      <Row
        label="Update automatically"
        hint="Downloads new versions in the background and installs them when Nova restarts."
      >
        <Switch label="Update automatically" on={auto} onChange={onAuto} />
      </Row>
    </Section>
  )
}

/** The short status after the footer's Check for updates button ('' = nothing to say). */
function versionNote(s: UpdateStatus | null): string {
  switch (s?.state) {
    case 'checking':
      return 'Checking…'
    case 'downloading':
      return `Downloading Nova ${s.version}… ${s.percent}%`
    case 'none':
      return 'You’re up to date.'
    case 'error':
      return s.message
    case 'disabled':
      return 'Only the installed Nova checks for updates.'
    default:
      return ''
  }
}

/**
 * The footer (3.0.1): Nova's version with its own Check for updates button, the same check as Updates → Check now.
 * A downloaded update turns it into Restart to update.
 */
function VersionLine({ info }: { info: AppInfo | null }): React.JSX.Element {
  const status = useUpdateStatus()
  const state = status?.state
  const busy = state === 'checking' || state === 'downloading'
  const note = versionNote(status)
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="shrink-0">
        Nova {info?.version ?? ''}
        {info && !info.packaged ? ' (running from source)' : ''}
      </span>
      {status?.state === 'ready' ? (
        <button
          className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-accent hover:bg-white/5"
          onClick={() => window.api.installUpdate()}
        >
          <RotateCw size={12} /> Restart to update to {status.version}
        </button>
      ) : (
        <button
          className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-ink-dim hover:bg-white/5 hover:text-ink disabled:pointer-events-none disabled:opacity-50"
          disabled={!status || state === 'disabled' || busy}
          onClick={() => window.api.checkForUpdates().catch(() => {})}
        >
          <RefreshCw size={12} className={busy ? 'animate-spin' : ''} /> Check for updates
        </button>
      )}
      {note && (
        <span className="truncate" aria-live="polite">
          {note}
        </span>
      )}
    </span>
  )
}

const describeBackup = (s: BackupSummary): string =>
  `${s.tiles} tiles in ${s.sections} sections` +
  (s.todos ? `, ${s.todos} to-do${s.todos === 1 ? '' : 's'}` : '') +
  (s.hasNotes ? ', notes' : '')

/** Back up to a file, or restore from one (shows what's inside and asks before replacing anything). */
function DataSection({
  settings,
  change
}: {
  settings: FullSettings
  change: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const [status, setStatus] = useState<string | null>(null)
  const [pending, setPending] = useState<BackupSummary | null>(null)
  const [busy, setBusy] = useState(false)

  const backup = async (): Promise<void> => {
    setBusy(true)
    try {
      const s = await window.api.backupExport()
      if (s) setStatus(`Backed up ${describeBackup(s)}.`)
    } catch (e) {
      setStatus(`Backup failed: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const choose = async (): Promise<void> => {
    setBusy(true)
    setStatus(null)
    try {
      const s = await window.api.backupChooseRestore()
      if (s) setPending(s)
    } catch (e) {
      setStatus(
        `Couldn’t read that file: ${(e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`
      )
    } finally {
      setBusy(false)
    }
  }

  const apply = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.api.backupApplyRestore()
      location.reload() // reload the UI with the restored layout and settings
    } catch (e) {
      setStatus(`Restore failed: ${(e as Error).message}`)
      setPending(null)
      setBusy(false)
    }
  }

  // Automatic backups (2.3): the list is read each time Settings opens.
  const [snapshots, setSnapshots] = useState<BackupSnapshot[]>([])
  const [pick, setPick] = useState('')
  useEffect(() => {
    window.api
      .listBackups()
      .then(setSnapshots)
      .catch(() => {})
  }, [settings.autoBackup])
  const chosen = pick || snapshots[0]?.file || ''
  const restoreSnapshot = async (): Promise<void> => {
    if (!chosen) return
    setBusy(true)
    setStatus(null)
    try {
      const s = await window.api.chooseSnapshot(chosen)
      if (s) setPending(s)
    } catch (e) {
      setStatus(`Couldn’t read that backup: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  const pickFolder = async (): Promise<void> => {
    const folder = await window.api.pickBackupFolder().catch(() => null)
    if (folder) change({ backupFolder: folder })
  }

  return (
    <Section title="Your data">
      <Row
        label="Automatic backups"
        hint="Once a day, when something changed, Nova saves your layout, settings and notes in its data folder. The last 7 are kept."
      >
        <Switch
          label="Automatic backups"
          on={settings.autoBackup}
          onChange={(autoBackup) => change({ autoBackup })}
        />
      </Row>
      {settings.autoBackup && snapshots.length > 0 && (
        <Row
          label="Go back to"
          hint="Restores the layout, settings and notes from that day. Today’s state is saved first."
        >
          <div className="flex gap-2">
            <select
              className="input h-8 w-[170px] py-0"
              aria-label="Automatic backup to restore"
              value={chosen}
              onChange={(e) => setPick(e.target.value)}
            >
              {snapshots.map((b) => (
                <option key={b.file} value={b.file}>
                  {new Date(b.at).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                  })}
                </option>
              ))}
            </select>
            <button className="btn" disabled={busy || !!pending} onClick={restoreSnapshot}>
              <RotateCw size={14} /> Restore
            </button>
          </div>
        </Row>
      )}
      {settings.autoBackup && (
        <Row
          label="Also copy to a folder"
          hint={
            settings.backupFolder ? (
              <span className="break-all">
                A full copy (icons too) goes to {settings.backupFolder}. The last 3 are kept.
              </span>
            ) : (
              'A full copy in a folder you pick, e.g. in OneDrive, so it survives a new PC.'
            )
          }
        >
          <div className="flex gap-2">
            {settings.backupFolder && (
              <button className="btn" onClick={() => change({ backupFolder: '' })}>
                Stop
              </button>
            )}
            <button className="btn" onClick={pickFolder}>
              <FolderOpen size={14} /> {settings.backupFolder ? 'Change…' : 'Choose…'}
            </button>
          </div>
        </Row>
      )}
      <Row
        label="Back up"
        hint={status ?? 'Saves your tiles, sections, settings, notes, and custom icons to a file.'}
      >
        <button className="btn" disabled={busy} onClick={backup}>
          <Download size={14} /> Back up…
        </button>
      </Row>
      <Row
        label="Restore"
        hint={
          pending ? (
            <span className="text-ink-dim">
              Replace your current layout with {describeBackup(pending)} (from{' '}
              {new Date(pending.date).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short'
              })}
              )?
            </span>
          ) : (
            'From a .novabackup file, or a Nova data folder’s config.json.'
          )
        }
      >
        {pending ? (
          <div className="flex gap-2">
            <button className="btn" disabled={busy} onClick={() => setPending(null)}>
              Cancel
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={apply}>
              Replace
            </button>
          </div>
        ) : (
          <button className="btn" disabled={busy} onClick={choose}>
            <Upload size={14} /> Restore…
          </button>
        )}
      </Row>
    </Section>
  )
}

/** Background → Picture: pick a file or copy the desktop wallpaper (both are copied into Nova's own folder). */
function BackgroundPicture({
  file,
  blur,
  onChange
}: {
  file: string
  blur: number
  onChange: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const take = async (get: () => Promise<string | null>, failNote: string): Promise<void> => {
    setBusy(true)
    setNote('')
    const name = await get().catch(() => null)
    setBusy(false)
    if (name) onChange({ backgroundImage: name })
    else if (failNote) setNote(failNote)
  }

  return (
    <>
      <div className="flex items-center gap-4">
        <div className="relative h-[68px] w-[120px] shrink-0 overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]">
          {file ? (
            <img
              src={iconUrl(file)}
              alt="Background picture"
              className="h-full w-full object-cover"
              draggable={false}
            />
          ) : (
            <span className="grid h-full place-items-center text-ink-faint">
              <ImageIcon size={20} strokeWidth={1.6} />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
          <button
            className="btn !h-8"
            disabled={busy}
            onClick={() => take(() => window.api.pickBackground(), '')}
          >
            <ImageIcon size={14} /> Choose picture…
          </button>
          <button
            className="flex items-center gap-1.5 text-[12px] text-accent hover:underline disabled:opacity-50"
            disabled={busy}
            onClick={() =>
              take(
                () => window.api.wallpaperBackground(),
                'Couldn’t find your wallpaper picture (a slideshow or solid color can’t be copied).'
              )
            }
          >
            <Monitor size={12} /> Use my desktop wallpaper
          </button>
          {note && <span className="text-[11.5px] text-[#ff8a94]">{note}</span>}
          {!file && !note && (
            <span className="text-[11.5px] text-ink-faint">
              Until you pick one, it looks like Solid.
            </span>
          )}
        </div>
      </div>
      <Row label="Blur" hint="Softens the picture behind your tiles.">
        <div className="flex items-center gap-3 text-[11.5px] text-ink-faint">
          Sharp
          <input
            type="range"
            className="range w-[150px]"
            aria-label="Background blur"
            min={0}
            max={40}
            step={1}
            value={blur}
            onChange={(e) => onChange({ backgroundBlur: Number(e.target.value) })}
          />
          Soft
        </div>
      </Row>
    </>
  )
}

export function SettingsDialog({
  open,
  settings,
  onChange,
  onClose,
  onPreviewIntro,
  profiles,
  focus
}: Props): React.JSX.Element {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const browsers = useBrowsers(open)

  const refreshInfo = (delay = 0): void => {
    setTimeout(() => {
      window.api
        .getAppInfo()
        .then(setInfo)
        .catch(() => {})
    }, delay)
  }

  // Re-read app info (version, hotkey status, login item) each time the dialog opens.
  useEffect(() => {
    if (!open) return
    window.api
      .getAppInfo()
      .then(setInfo)
      .catch(() => {})
  }, [open])

  // Opened from a shortcut like "Manage profiles…": jump to that section once the dialog is in.
  useEffect(() => {
    if (!open || !focus) return
    const t = setTimeout(
      () =>
        document
          .getElementById(`settings-${focus}`)
          ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
      120
    )
    return () => clearTimeout(t)
  }, [open, focus])

  // The active profile's own theme (2.6), if it has one: the Look settings then show Nova's usual look.
  const activeProfile = profiles.profiles.find((p) => p.id === profiles.active)
  const activeTheme = themeById(settings, activeProfile?.look)
  const profileTheme =
    activeProfile && activeTheme ? { profile: activeProfile.name, theme: activeTheme.name } : null

  const change = (patch: Partial<Settings>): void => {
    onChange(patch)
    // Main applies hotkey / login changes after the save; re-read their real state.
    if (
      'hotkey' in patch ||
      'quickHotkey' in patch ||
      'shotHotkey' in patch ||
      'panelHotkey' in patch ||
      'startAtLogin' in patch ||
      'closeToTray' in patch
    )
      refreshInfo(350)
  }

  // Right after a change main hasn't reported back yet: say so instead of flashing "another app uses it".
  const shotStatus =
    info && settings.shotHotkey ? (
      info.shotHotkey !== settings.shotHotkey ? (
        'Checking…'
      ) : info.shotHotkeyOk ? (
        <span className="flex items-center gap-1 text-accent-2">
          <Check size={12} /> Active. Copies your newest screenshot, ready to paste (search “copy
          last screenshot” works too).
        </span>
      ) : (
        <span className="flex items-center gap-1 text-[#ff8a94]">
          <AlertCircle size={12} /> Another app already uses this shortcut. Pick a different one.
        </span>
      )
    ) : (
      'A shortcut that copies your newest screenshot so you can paste it in a chat. Off by default; search “copy last screenshot” works either way.'
    )
  const quickStatus =
    info && settings.quickHotkey ? (
      info.quickHotkey !== settings.quickHotkey ? (
        'Checking…'
      ) : info.quickHotkeyOk ? (
        <span className="flex items-center gap-1 text-accent-2">
          <Check size={12} /> Active. A small search bar opens over whatever you’re doing.
        </span>
      ) : (
        <span className="flex items-center gap-1 text-[#ff8a94]">
          <AlertCircle size={12} /> Another app already uses this shortcut. Pick a different one.
        </span>
      )
    ) : (
      'A small search bar over any app: open things, do math, set reminders.'
    )

  const panelStatus =
    info && settings.panelHotkey ? (
      info.panelHotkey !== settings.panelHotkey ? (
        'Checking…'
      ) : info.panelHotkeyOk ? (
        <span className="flex items-center gap-1 text-accent-2">
          <Check size={12} /> Active. A side panel with your notes, dailies, timer and music slides
          in over your game. Works over windowed and borderless games (a game in exclusive full
          screen can’t show it).
        </span>
      ) : (
        <span className="flex items-center gap-1 text-[#ff8a94]">
          <AlertCircle size={12} /> Another app already uses this shortcut. Pick a different one.
        </span>
      )
    ) : (
      'A side panel over your game: where you left off, dailies, notebook, timer and music. Search “game panel” opens it too.'
    )

  const hotkeyStatus =
    info && settings.hotkey ? (
      info.hotkey !== settings.hotkey ? (
        'Checking…'
      ) : info.hotkeyOk ? (
        <span className="flex items-center gap-1 text-accent-2">
          <Check size={12} /> Active. Press it anywhere to bring Nova forward or put it away.
        </span>
      ) : (
        <span className="flex items-center gap-1 text-[#ff8a94]">
          <AlertCircle size={12} /> Another app already uses this shortcut. Pick a different one.
        </span>
      )
    ) : (
      'Bring Nova forward from anywhere.'
    )

  const loginHint =
    info && !info.packaged
      ? 'Takes effect once Nova is installed. Running from source never adds a startup entry.'
      : info?.loginItem
        ? 'Nova opens when you sign in to Windows.'
        : 'Nova won’t open by itself.'

  return (
    <Modal open={open} title="Settings" onClose={onClose} width={600}>
      <div className="scroll-area -mr-3 max-h-[min(640px,calc(100vh-180px))] pr-3">
        <Section title="You">
          <Row label="Your name" hint="Used in the greeting, e.g. “Good morning, Sam.”">
            <input
              className="input w-[220px]"
              value={settings.userName}
              maxLength={40}
              placeholder="Leave empty for no name"
              onChange={(e) => change({ userName: e.target.value })}
            />
          </Row>
        </Section>

        <ProfilesSection
          controls={profiles}
          gamingProfile={settings.gamingProfile}
          themes={settings.themes}
          onChange={change}
        />

        <Section title="Look">
          <div>
            <div className="text-[13.5px] text-ink">Theme</div>
            <div className="mb-2.5 mt-0.5 text-[12px] leading-snug text-ink-faint">
              A theme sets the accent, background and darkness below. Change any of them after
              picking one.
            </div>
            {profileTheme && (
              <div className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-white/[0.04] px-3 py-2 text-[12px] leading-snug text-ink-dim">
                <span className="flex-1">
                  While {profileTheme.profile} is in use, Nova shows its own theme,{' '}
                  <span className="text-ink">{profileTheme.theme}</span>. The settings here are
                  Nova’s usual look.
                </span>
                <button
                  className="text-accent hover:underline"
                  onClick={() => profiles.onUpdate(profiles.active, { look: undefined })}
                >
                  Use Nova’s look in {profileTheme.profile}
                </button>
              </div>
            )}
            <ThemePicker settings={settings} onChange={change} />
          </div>
          <Row
            label="Accent color"
            hint={
              settings.accent === 'custom'
                ? 'Your own two colors: click them to change.'
                : undefined
            }
          >
            <AccentPicker settings={settings} onChange={change} />
          </Row>
          <Row
            label="Follow the art"
            hint="While music plays, the accent takes the colors of its album art; otherwise those of the game in the spotlight. Your accent comes back when there's neither."
          >
            <Switch
              label="Accent follows the album art and game covers"
              on={settings.accentFollow}
              onChange={(accentFollow) => change({ accentFollow })}
            />
          </Row>
          <Row
            label="Background"
            hint={
              settings.surface === 'glass'
                ? 'Frosted glass shows your desktop through Nova. Windows only draws it while Nova is in front.'
                : settings.surface === 'image'
                  ? 'A picture of your choice behind everything. It looks the same whether Nova is in front or not.'
                  : 'A solid color that stays the same whether Nova is in front or not.'
            }
          >
            <Segmented
              value={settings.surface}
              onChange={(surface) => change({ surface })}
              options={[
                { value: 'solid', label: 'Solid' },
                { value: 'glass', label: 'Glass' },
                { value: 'image', label: 'Picture' }
              ]}
            />
          </Row>
          {settings.surface === 'image' && (
            <BackgroundPicture
              file={settings.backgroundImage}
              blur={settings.backgroundBlur}
              onChange={change}
            />
          )}
          <Row
            label={settings.surface === 'glass' ? 'Glass tint' : 'Darkness'}
            hint={
              settings.surface === 'glass'
                ? 'How much of your desktop shows through.'
                : settings.surface === 'image'
                  ? 'Dims the picture so tiles and text stay easy to read.'
                  : 'How dark the background is.'
            }
          >
            <div className="flex items-center gap-3 text-[11.5px] text-ink-faint">
              {settings.surface === 'glass' ? 'Clear' : 'Light'}
              <input
                type="range"
                className="range w-[150px]"
                aria-label="Background darkness"
                min={TINT_RANGE.min}
                max={TINT_RANGE.max}
                step={0.01}
                value={settings.tint}
                onChange={(e) => change({ tint: Number(e.target.value) })}
              />
              Dark
            </div>
          </Row>
          <Row
            label="Show which apps are open"
            hint="A small glowing dot under tiles whose app or game is running."
          >
            <Switch
              label="Show which apps are open"
              on={settings.showRunning}
              onChange={(showRunning) => change({ showRunning })}
            />
          </Row>
          <Row
            label="Clock"
            id="clock"
            hint={
              settings.clockHours === 'auto'
                ? info?.windows24h === true
                  ? 'Auto follows Windows, which uses the 24-hour clock.'
                  : info?.windows24h === false
                    ? 'Auto follows Windows, which uses the 12-hour clock.'
                    : 'Auto follows Windows’ time format.'
                : undefined
            }
          >
            <Segmented
              value={settings.clockHours}
              onChange={(clockHours) => change({ clockHours })}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: '12', label: '12-hour' },
                { value: '24', label: '24-hour' }
              ]}
            />
          </Row>
          <Row label="Show seconds" hint="Seconds next to the big clock.">
            <Switch
              label="Show seconds on the clock"
              on={settings.clockSeconds}
              onChange={(clockSeconds) => change({ clockSeconds })}
            />
          </Row>
          <Row label="Tile size">
            <Segmented
              value={settings.tileSize}
              onChange={(tileSize) => change({ tileSize })}
              options={[
                { value: 'compact', label: 'Compact' },
                { value: 'normal', label: 'Normal' },
                { value: 'large', label: 'Large' }
              ]}
            />
          </Row>
          <Row
            label="Opening animation"
            hint={
              <button
                className="mt-0.5 flex items-center gap-1 text-accent hover:underline"
                onClick={onPreviewIntro}
              >
                <Sparkles size={12} /> Preview it now
              </button>
            }
          >
            <Segmented
              value={settings.intro}
              onChange={(intro) => change({ intro })}
              options={[
                { value: 'daily', label: 'Once a day' },
                { value: 'always', label: 'Every launch' },
                { value: 'off', label: 'Off' }
              ]}
            />
          </Row>
        </Section>

        <Section title="Now playing">
          <Row
            label="Show now playing"
            hint="What’s playing in Spotify, YouTube, and more, above the search box. Drag the bar or scroll on the card to skip back or ahead."
          >
            <Switch
              label="Show now playing"
              on={settings.showMedia}
              onChange={(showMedia) => change({ showMedia })}
            />
          </Row>
          {settings.showMedia && (
            <>
              <Row
                label="Style"
                hint={
                  settings.mediaStyle === 'expanded'
                    ? 'Bigger art, times, and shuffle and repeat (when the app supports them).'
                    : 'One slim row with a thin progress line.'
                }
              >
                <Segmented
                  value={settings.mediaStyle}
                  onChange={(mediaStyle) => change({ mediaStyle })}
                  options={[
                    { value: 'expanded', label: 'Expanded' },
                    { value: 'compact', label: 'Compact' }
                  ]}
                />
              </Row>
              <Row label="Show music from">
                <Segmented
                  value={settings.mediaSource}
                  onChange={(mediaSource) => change({ mediaSource })}
                  options={[
                    { value: 'any', label: 'All apps' },
                    { value: 'spotify', label: 'Spotify only' }
                  ]}
                />
              </Row>
              <Row label="When paused">
                <Segmented
                  value={settings.mediaHold}
                  onChange={(mediaHold) => change({ mediaHold })}
                  options={[
                    { value: 'soon', label: 'Hide soon' },
                    { value: '2m', label: 'After 2 min' },
                    { value: 'always', label: 'Keep showing' }
                  ]}
                />
              </Row>
              <Row label="Album art glow" hint="Tints the card with the colors of the album art.">
                <Switch
                  label="Album art glow"
                  on={settings.mediaGlow}
                  onChange={(mediaGlow) => change({ mediaGlow })}
                />
              </Row>
            </>
          )}
        </Section>

        <Section title="Widgets">
          <Row label="Jump back in" hint="A row of the tiles you open most, above your sections.">
            <Switch
              label="Show jump back in"
              on={settings.showRecent}
              onChange={(showRecent) => change({ showRecent })}
            />
          </Row>
          {settings.showRecent && (
            <Row
              label="Recent files"
              hint="A second row with the documents you opened lately (Windows’ own Recent list). Drag one straight into another app."
            >
              <Switch
                label="Show recent files"
                on={settings.showRecentFiles}
                onChange={(showRecentFiles) => change({ showRecentFiles })}
              />
            </Row>
          )}
          <Row
            label="Game spotlight"
            hint="A banner on top of your games: the one you played last, or Surprise me for one you haven’t touched in a while."
          >
            <Switch
              label="Show the game spotlight"
              on={settings.showSpotlight}
              onChange={(showSpotlight) => change({ showSpotlight })}
            />
          </Row>
          <Row label="System stats" hint="CPU, memory, GPU, and disks.">
            <Switch
              label="Show system stats"
              on={settings.showStats}
              onChange={(showStats) => change({ showStats })}
            />
          </Row>
          <Row
            label="Focus timer"
            hint="Focus and break rounds. It keeps counting while Nova is hidden and tells you when time’s up."
          >
            <Switch
              label="Show the focus timer"
              on={settings.showTimer}
              onChange={(showTimer) => change({ showTimer })}
            />
          </Row>
          <Row
            label="Work Mode during focus rounds"
            hint="Hides games and distractions while a focus round runs, whatever the profile. Breaks bring them back."
          >
            <Switch
              label="Work Mode during focus rounds"
              on={settings.workDuringFocus}
              onChange={(workDuringFocus) => change({ workDuringFocus })}
            />
          </Row>
          <Row
            label="Events & reminders"
            hint="Countdowns to live events, weekly resets, and reminders from search (“remind me in 20 min …”). Their notifications come even when this is off."
          >
            <Switch
              label="Show game events"
              on={settings.showEvents}
              onChange={(showEvents) => change({ showEvents })}
            />
          </Row>
          <Row label="To-do & notes">
            <Switch
              label="Show to-do and notes"
              on={settings.showNotes}
              onChange={(showNotes) => change({ showNotes })}
            />
          </Row>
          <Row
            label="Screen time"
            hint="How long your apps and games are open each day. Nova notes which apps are running while it runs (even in the tray), and keeps 60 days on this PC. Off = nothing is tracked."
          >
            <Switch
              label="Show screen time"
              on={settings.showScreenTime}
              onChange={(showScreenTime) => change({ showScreenTime })}
            />
          </Row>
          <Row
            label="Day timeline"
            hint="Hour by hour, which program was in front. While this widget is on a page, Nova notes the program in front (time away isn’t counted) and keeps 14 days on this PC. Off = nothing is noted."
          >
            <Switch
              label="Show the day timeline"
              on={settings.showTimeline}
              onChange={(showTimeline) => change({ showTimeline })}
            />
          </Row>
          <Row
            label="Habits"
            hint="Tick off a few daily habits and keep streaks going. Each habit can remind you at a time (off unless you set one)."
          >
            <Switch
              label="Show habits"
              on={settings.showHabits}
              onChange={(showHabits) => change({ showHabits })}
            />
          </Row>
          <Row
            label="Dailies"
            hint="Games with daily or weekly tasks still to do, the soonest reset first."
          >
            <Switch
              label="Show dailies"
              on={settings.showDailies}
              onChange={(showDailies) => change({ showDailies })}
            />
          </Row>
          <Row
            label="Game-time reminder"
            hint={
              settings.gameLimitMin
                ? `A Windows notification once a day, when today’s games pass ${settings.gameLimitMin / 60} h. It counts while Nova runs, even in the tray.`
                : 'A Windows notification once a day when you’ve played games for this long.'
            }
          >
            <select
              className="input h-8 w-[120px] py-0"
              aria-label="Game-time reminder"
              value={settings.gameLimitMin}
              onChange={(e) => change({ gameLimitMin: Number(e.target.value) })}
            >
              {GAME_LIMITS.map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? 'Off' : `After ${m / 60} h`}
                </option>
              ))}
            </select>
          </Row>
          <Row
            label="Dailies reminder"
            hint="A Windows notification an hour before a game’s daily reset, while some of its dailies aren’t ticked. Set dailies on a game’s page, or right-click a program → Notebook & dailies."
          >
            <Switch
              label="Dailies reminder"
              on={settings.dailiesAlert}
              onChange={(dailiesAlert) => change({ dailiesAlert })}
            />
          </Row>
          <Row
            label="Session recap"
            hint="After you play a game from your library (Steam, Epic, Xbox, Riot), a card shows how long you played and the screenshots you took."
          >
            <Switch
              label="Show session recaps"
              on={settings.showRecap}
              onChange={(showRecap) => change({ showRecap })}
            />
          </Row>
          <Row
            label="Weekly recap"
            hint="During the week, a card sums up last week: game time, top games, unlocks and captures. Search “last week” or “my week” any time."
          >
            <Switch
              label="Show the weekly recap"
              on={settings.showWeekly !== false}
              onChange={(showWeekly) => change({ showWeekly })}
            />
          </Row>
          <Row
            label="Monthly Rewind"
            hint="At the start of each month, last month as a short story you can save as a picture (in December, the whole year too). Search “rewind”, “rewind november” or “rewind 2026”."
          >
            <Switch
              label="Show the monthly Rewind"
              on={settings.showRewind !== false}
              onChange={(showRewind) => change({ showRewind })}
            />
          </Row>
          <Row
            label="Achievements"
            hint="Steam achievement counts on your game covers, and an “Almost 100%” row. Read from Steam’s files on this PC."
          >
            <Switch
              label="Show achievements"
              on={settings.showAchievements}
              onChange={(showAchievements) => change({ showAchievements })}
            />
          </Row>
          <Row
            label="Up next"
            hint="A shelf of the games you tagged Playing or Up next (right-click a cover, or open its details). Surprise me picks from Up next first."
          >
            <Switch
              label="Show the Up next shelf"
              on={settings.showUpNext}
              onChange={(showUpNext) => change({ showUpNext })}
            />
          </Row>
          <Row label="Screen time history" hint="Removes the saved screen time and game sessions.">
            <ClearHistory />
          </Row>
          <Row
            label="Screenshots & clips"
            hint="Your newest captures from the folders below. Nova only reads them and keeps small previews."
          >
            <Switch
              label="Show screenshots and clips"
              on={settings.showCaptures}
              onChange={(showCaptures) => change({ showCaptures })}
            />
          </Row>
          {settings.showCaptures && <CaptureFolders settings={settings} change={change} />}
          <Row label="Copy my newest screenshot" hint={shotStatus}>
            <select
              className="input w-[200px]"
              aria-label="Shortcut that copies your newest screenshot"
              value={settings.shotHotkey}
              onChange={(e) => change({ shotHotkey: e.target.value })}
            >
              {SHOT_HOTKEY_CHOICES.map((c) => (
                <option
                  key={c.value}
                  value={c.value}
                  disabled={
                    !!c.value &&
                    [settings.hotkey, settings.quickHotkey, settings.dockHotkey].includes(c.value)
                  }
                >
                  {c.label}
                </option>
              ))}
            </select>
          </Row>
        </Section>

        <Section title="Game storage" id="settings-storage">
          <GameStorage />
        </Section>

        <Section title="Behavior">
          <Row label="Start Nova when I sign in" hint={loginHint}>
            <Switch
              label="Start at login"
              on={settings.startAtLogin}
              onChange={(startAtLogin) => change({ startAtLogin })}
            />
          </Row>
          <Row
            label="Closing the window"
            hint={
              settings.closeToTray
                ? 'Nova keeps running in the tray (bottom right). Quit from its tray menu.'
                : 'The ✕ button quits Nova.'
            }
          >
            <Segmented
              value={settings.closeToTray ? 'tray' : 'quit'}
              onChange={(v) => change({ closeToTray: v === 'tray' })}
              options={[
                { value: 'quit', label: 'Quit' },
                { value: 'tray', label: 'Keep in tray' }
              ]}
            />
          </Row>
          <Row label="Shortcut" hint={hotkeyStatus}>
            <select
              className="input w-[200px]"
              aria-label="Shortcut to bring Nova forward"
              value={settings.hotkey}
              onChange={(e) => change({ hotkey: e.target.value })}
            >
              {HOTKEY_CHOICES.map((c) => (
                <option
                  key={c.value}
                  value={c.value}
                  disabled={
                    !!c.value &&
                    [settings.quickHotkey, settings.dockHotkey, settings.shotHotkey].includes(
                      c.value
                    )
                  }
                >
                  {c.label}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Quick search" hint={quickStatus}>
            <select
              className="input w-[200px]"
              aria-label="Shortcut for quick search"
              value={settings.quickHotkey}
              onChange={(e) => change({ quickHotkey: e.target.value })}
            >
              {QUICK_HOTKEY_CHOICES.map((c) => (
                <option
                  key={c.value}
                  value={c.value}
                  disabled={
                    !!c.value &&
                    [settings.hotkey, settings.dockHotkey, settings.shotHotkey].includes(c.value)
                  }
                >
                  {c.label}
                </option>
              ))}
            </select>
          </Row>
          <Row label="In-game panel" hint={panelStatus}>
            <select
              className="input w-[200px]"
              aria-label="Shortcut for the in-game panel"
              value={settings.panelHotkey}
              onChange={(e) => change({ panelHotkey: e.target.value })}
            >
              {PANEL_HOTKEY_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Row>
          <Row
            label="Controller"
            id="controller"
            hint="Press any button on a controller while Nova is the active window and the controller view opens: big covers you can browse from the couch. Nova only reads the controller while it’s in front. Search “controller” or the gamepad button in the title bar opens it too."
          >
            <Switch
              label="Open the controller view when I press a button"
              on={settings.padOpens}
              onChange={(padOpens) => change({ padOpens })}
            />
          </Row>
          <Row
            label="Web search"
            hint="When nothing in Nova or on your PC matches, Enter searches the web with this. Nova only sends the search when you press Enter."
          >
            <Segmented
              value={settings.searchEngine}
              onChange={(searchEngine) => change({ searchEngine })}
              options={[
                { value: 'google', label: 'Google' },
                { value: 'bing', label: 'Bing' },
                { value: 'duckduckgo', label: 'DuckDuckGo' }
              ]}
            />
          </Row>
          <div className="flex flex-col gap-2">
            <div>
              <div className="text-[13.5px] text-ink">Search shortcuts</div>
              <div className="mt-0.5 text-[12px] leading-snug text-ink-faint">
                Type a key, a space and what you want, like “yt lofi”, and Enter searches that site.
                Works in the hub and quick search.
              </div>
            </div>
            <SearchShortcutsEditor
              list={settings.searchShortcuts}
              onChange={(searchShortcuts) => change({ searchShortcuts })}
            />
          </div>
          <Row
            label="Search files on this PC"
            hint="Shows matching files from your user folders under the search results, using Windows’ own search index. Nothing is sent anywhere."
          >
            <Switch
              label="Search files on this PC"
              on={settings.fileSearch}
              onChange={(fileSearch) => change({ fileSearch })}
            />
          </Row>
          <Row
            label="Remember recent searches"
            hint="Your last 5 searches show under an empty search box (here and in the Quick bar); ↑ brings the last one back. Kept only on this PC, never in backups."
          >
            <div className="flex items-center gap-3">
              <button
                className="text-[12px] text-accent hover:underline disabled:opacity-40"
                disabled={!settings.recentSearches}
                onClick={clearRecentSearches}
              >
                Clear
              </button>
              <Switch
                label="Remember recent searches"
                on={settings.recentSearches}
                onChange={(recentSearches) => change({ recentSearches })}
              />
            </div>
          </Row>
          <Row
            label="Open websites in"
            hint={
              browsers && settings.browser && !browsers.some((b) => b.id === settings.browser)
                ? 'That browser isn’t installed anymore, so sites open in Windows’ default one.'
                : 'For your website tiles. Each tile can pick its own in Edit → More options. Web searches use Windows’ default.'
            }
          >
            <select
              className="input h-8 w-[190px] py-0"
              aria-label="Open websites in"
              value={settings.browser}
              onChange={(e) => change({ browser: e.target.value })}
            >
              <option value="">Windows’ default</option>
              {(browsers ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
              {browsers && settings.browser && !browsers.some((b) => b.id === settings.browser) && (
                <option value={settings.browser}>(not installed)</option>
              )}
            </select>
          </Row>
        </Section>

        <DockSection settings={settings} change={change} />

        <SideSection
          settings={settings}
          change={change}
          pages={profiles.profiles.find((p) => p.id === profiles.active)?.pages ?? []}
        />

        <UpdatesSection
          auto={settings.autoUpdate}
          onAuto={(autoUpdate) => change({ autoUpdate })}
        />

        <DataSection settings={settings} change={change} />

        <div className="flex items-center justify-between gap-3 pb-1 pt-3 text-[12px] text-ink-faint">
          <VersionLine info={info} />
          <button
            className="flex shrink-0 items-center gap-1.5 hover:text-ink"
            onClick={() => window.api.openDataFolder()}
          >
            <FolderOpen size={13} /> Open data folder
          </button>
        </div>
      </div>
    </Modal>
  )
}
