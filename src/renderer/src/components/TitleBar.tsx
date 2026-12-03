import { useId, type Ref } from 'react'
import { Check, LayoutGrid, RotateCw, Settings } from 'lucide-react'
import { SPARK_PATH, STAR_PATH } from '../lib/visuals'

/** The Nova mark: accent-gradient star + companion sparkle. */
export function NovaLogo({ size = 18, glow = false }: { size?: number; glow?: boolean }): React.JSX.Element {
  const id = useId()
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      style={glow ? { filter: 'drop-shadow(0 0 6px color-mix(in srgb, var(--accent) 70%, transparent))' } : undefined}
    >
      <defs>
        <linearGradient id={`${id}-g`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <path d={STAR_PATH} fill={`url(#${id}-g)`} />
      <path d={SPARK_PATH} fill="var(--accent-2)" opacity="0.9" />
    </svg>
  )
}

interface Props {
  editing: boolean
  onToggleEdit: () => void
  onSettings: () => void
  /** Where the opening animation's star lands. */
  logoRef?: Ref<HTMLSpanElement>
  /** Hidden while the opening animation's star is flying in, so it can take its place. */
  logoHidden?: boolean
  /** A downloaded update the user put off with "Later": a small button that brings the notice back. */
  updateReady?: string
  onShowUpdate?: () => void
  /** The profile chip (see ProfileMenu.tsx), next to the name. */
  profile?: React.ReactNode
  /** Extra buttons before Edit layout (e.g. the mini dock toggle). */
  extra?: React.ReactNode
}

/**
 * The app's own title bar. The whole strip drags the window; Windows draws the
 * real minimize/maximize/close buttons in the ~140px reserved on the right.
 */
export function TitleBar({
  editing,
  onToggleEdit,
  onSettings,
  logoRef,
  logoHidden,
  updateReady,
  onShowUpdate,
  profile,
  extra
}: Props): React.JSX.Element {
  return (
    <div className="drag flex h-11 shrink-0 items-center pl-5 pr-[150px]">
      <span ref={logoRef} className="grid h-[18px] w-[18px] place-items-center" style={{ opacity: logoHidden ? 0 : 1 }}>
        <NovaLogo glow />
      </span>
      <span className="ml-2.5 text-[13px] font-semibold tracking-[0.08em] text-ink/85">Nova</span>
      {profile && <span className="ml-3">{profile}</span>}
      <div className="no-drag ml-auto flex items-center gap-1">
        {updateReady && (
          <button
            className="update-pill mr-1"
            title={`Nova ${updateReady} is downloaded. Click to restart and finish updating.`}
            onClick={onShowUpdate}
          >
            <RotateCw size={12} strokeWidth={2.2} /> Update ready
          </button>
        )}
        {extra}
        {editing ? (
          <button className="btn btn-primary h-8" onClick={onToggleEdit}>
            <Check size={14} /> Done
          </button>
        ) : (
          <button className="icon-btn" title="Edit layout (rename, reorder, drag between sections)" onClick={onToggleEdit}>
            <LayoutGrid size={16} strokeWidth={1.8} />
          </button>
        )}
        <button className="icon-btn" title="Settings" onClick={onSettings}>
          <Settings size={16} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  )
}
