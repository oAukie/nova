// Settings → Look → Themes (2.6): built-in and saved looks as cards. Picking one fills in the Look settings below
// (they stay editable; no card is marked once they differ). Save the current look as a theme, export it as a
// .novatheme (its picture only when asked) or import one. A custom accent is two colors of your own.
import { useRef, useState } from 'react'
import { Download, Palette, Plus, Upload, X } from 'lucide-react'
import type { Settings, Theme } from '@shared/types'
import { THEME_NAME_MAX, THEMES_MAX, type FullSettings } from '@shared/settings'
import {
  ACCENTS,
  BUILT_IN_THEMES,
  sameLook,
  settingsLook,
  settingsOfTheme,
  themeFromSettings,
  themeLook
} from '@shared/theme'
import { iconUrl } from '../lib/visuals'

/** What a card's little window looks like: the background (solid / glass / picture) with the accent glow. */
function swatchStyle(t: Theme): React.CSSProperties {
  const [a, b] = themeLook(t).accent
  const shade = `rgba(9, 11, 19, ${t.tint})`
  const glow = `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${a} 38%, transparent), transparent 60%), radial-gradient(90% 80% at 100% 110%, color-mix(in srgb, ${b} 30%, transparent), transparent 60%)`
  const base =
    t.surface === 'image' && t.backgroundImage
      ? `linear-gradient(${shade}, ${shade}), url("${iconUrl(t.backgroundImage)}") center / cover`
      : t.surface === 'glass'
        ? `linear-gradient(${shade}, ${shade}), linear-gradient(135deg, #6b7590 0%, #39405a 45%, #7d6f8f 100%)`
        : `linear-gradient(${shade}, ${shade}), #3f3f3f`
  return { background: `${glow}, ${base}` }
}

const SURFACE_NAMES = { solid: 'Solid', glass: 'Glass', image: 'Picture' } as const

function ThemeCard({
  theme,
  active,
  onPick,
  onRemove
}: {
  theme: Theme
  active: boolean
  onPick: () => void
  onRemove?: () => void
}): React.JSX.Element {
  const [a, b] = themeLook(theme).accent
  return (
    <div className={`theme-card ${active ? 'on' : ''}`}>
      <button
        className="theme-pick"
        aria-pressed={active}
        title={`${theme.name}: ${SURFACE_NAMES[theme.surface]} background, ${
          theme.accent === 'custom' ? 'custom' : (ACCENTS[theme.accent]?.name ?? 'Nova')
        } accent`}
        onClick={onPick}
      >
        <span className="theme-swatch" style={swatchStyle(theme)}>
          <span className="theme-bar" style={{ background: `linear-gradient(90deg, ${a}, ${b})` }} />
        </span>
        <span className="theme-name">{theme.name}</span>
      </button>
      {onRemove && (
        <button
          className="theme-remove"
          title={`Remove ${theme.name}`}
          aria-label={`Remove the theme ${theme.name}`}
          onClick={onRemove}
        >
          <X size={11} />
        </button>
      )}
    </div>
  )
}

type Mode = { kind: 'save' | 'export'; name: string; picture: boolean } | null

export function ThemePicker({
  settings,
  onChange
}: {
  settings: FullSettings
  onChange: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const [mode, setMode] = useState<Mode>(null)
  const [note, setNote] = useState<{ text: string; error?: boolean; undo?: Theme[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const current = settingsLook(settings)
  const all = [...BUILT_IN_THEMES, ...settings.themes]
  const match = all.find((t) => sameLook(themeLook(t), current))
  const full = settings.themes.length >= THEMES_MAX
  const hasPicture = settings.surface === 'image' && !!settings.backgroundImage

  const pick = (t: Theme): void => {
    setNote(null)
    onChange(settingsOfTheme(t))
  }
  const remove = (t: Theme): void => {
    const before = settings.themes
    onChange({ themes: before.filter((x) => x.id !== t.id) })
    setNote({ text: `Removed “${t.name}”.`, undo: before })
  }

  const submit = async (): Promise<void> => {
    if (!mode) return
    const name = mode.name.replace(/\s+/g, ' ').trim() || match?.name || 'My theme'
    const theme = themeFromSettings(settings, `theme-${crypto.randomUUID().slice(0, 8)}`, name)
    if (!theme) return
    if (mode.kind === 'save') {
      if (full) return
      onChange({ themes: [...settings.themes, theme] })
      setNote({ text: `Saved “${theme.name}”. Profiles can use it too (Settings → Profiles).` })
      setMode(null)
      return
    }
    setBusy(true)
    const res = await window.api.exportTheme(theme, mode.picture && hasPicture).catch(() => null)
    setBusy(false)
    if (res?.ok) {
      setNote({ text: `Exported ${res.name}.` })
      setMode(null)
    } else if (res && res.error) setNote({ text: res.error, error: true })
  }

  const importOne = async (): Promise<void> => {
    if (full) {
      setNote({ text: `You have ${THEMES_MAX} themes. Remove one first.`, error: true })
      return
    }
    setBusy(true)
    const res = await window.api.importTheme().catch(() => null)
    setBusy(false)
    if (!res) return
    if (!res.ok) {
      if (res.error) setNote({ text: res.error, error: true })
      return
    }
    onChange({ themes: [...settings.themes, res.theme] })
    setNote({ text: `Added “${res.theme.name}”. Click it to use it.` })
  }

  return (
    <div className="flex flex-col gap-2.5" id="settings-themes">
      <div className="theme-grid" role="group" aria-label="Themes">
        {all.map((t) => (
          <ThemeCard
            key={t.id}
            theme={t}
            active={match?.id === t.id}
            onPick={() => pick(t)}
            onRemove={settings.themes.includes(t) ? () => remove(t) : undefined}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-[12px] text-ink-faint">
          {match ? (
            <>
              Using <span className="text-ink-dim">{match.name}</span>
            </>
          ) : (
            'Your own mix. Save it to keep it.'
          )}
        </span>
        <button
          className="btn !h-8"
          disabled={full || busy}
          title={full ? `You can keep up to ${THEMES_MAX} themes` : 'Keep the look below as a theme'}
          onClick={() => setMode({ kind: 'save', name: '', picture: false })}
        >
          <Plus size={14} /> Save as theme…
        </button>
        <button
          className="btn !h-8"
          disabled={busy}
          title="Save the look below as a .novatheme file to share or keep"
          onClick={() => setMode({ kind: 'export', name: '', picture: false })}
        >
          <Upload size={14} /> Export…
        </button>
        <button
          className="btn !h-8"
          disabled={busy}
          title="Add a theme from a .novatheme file"
          onClick={importOne}
        >
          <Download size={14} /> Import…
        </button>
      </div>
      {mode && (
        <form
          className="flex flex-wrap items-center gap-2 rounded-lg bg-white/[0.04] p-2"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <input
            className="input h-8 min-w-0 flex-1"
            aria-label="Theme name"
            placeholder={match?.name ?? 'My theme'}
            maxLength={THEME_NAME_MAX}
            autoFocus
            value={mode.name}
            onChange={(e) => setMode({ ...mode, name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setMode(null)
              }
            }}
          />
          {mode.kind === 'export' && hasPicture && (
            <label className="flex items-center gap-1.5 text-[12px] text-ink-dim">
              <input
                type="checkbox"
                checked={mode.picture}
                onChange={(e) => setMode({ ...mode, picture: e.target.checked })}
              />
              Include my background picture
            </label>
          )}
          <button className="btn btn-primary !h-8" type="submit" disabled={busy}>
            {mode.kind === 'save' ? 'Save' : 'Export'}
          </button>
          <button className="btn !h-8" type="button" onClick={() => setMode(null)}>
            Cancel
          </button>
        </form>
      )}
      {note && (
        <div
          className={`flex items-center gap-2 text-[12px] ${note.error ? 'text-[#ff8a94]' : 'text-ink-faint'}`}
          role="status"
        >
          {note.text}
          {note.undo && (
            <button
              className="text-accent hover:underline"
              onClick={() => {
                onChange({ themes: note.undo })
                setNote(null)
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** The accent row: presets + a Custom swatch with two color inputs (saved 200 ms after the last change). */
export function AccentPicker({
  settings,
  onChange
}: {
  settings: FullSettings
  onChange: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const custom = settings.accent === 'custom'
  const [draft, setDraft] = useState<[string, string] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const colors = draft ?? settings.accentCustom
  const setColor = (i: 0 | 1, value: string): void => {
    const next: [string, string] = i === 0 ? [value, colors[1]] : [colors[0], value]
    setDraft(next)
    // Saved (and shown everywhere) once the picker rests, not 60 times a second.
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      onChange({ accent: 'custom', accentCustom: next })
      setDraft(null)
    }, 200)
  }
  return (
    <div className="flex items-center gap-2">
      {Object.entries(ACCENTS).map(([key, { name, colors: c }]) => (
        <button
          key={key}
          title={name}
          aria-label={`${name} accent`}
          aria-pressed={settings.accent === key}
          onClick={() => onChange({ accent: key })}
          className={`h-7 w-7 rounded-full transition-transform hover:scale-110 ${
            settings.accent === key
              ? 'ring-2 ring-white/85 ring-offset-2 ring-offset-[#171a2b]'
              : ''
          }`}
          style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[1]})` }}
        />
      ))}
      <button
        title="Custom: your own two colors"
        aria-label="Custom accent"
        aria-pressed={custom}
        onClick={() => {
          if (custom) return
          // Start from the colors in use, so nothing jumps.
          const from = (ACCENTS[settings.accent] ?? ACCENTS.nova).colors
          onChange({ accent: 'custom', accentCustom: from })
        }}
        className={`grid h-7 w-7 place-items-center rounded-full transition-transform hover:scale-110 ${
          custom ? 'ring-2 ring-white/85 ring-offset-2 ring-offset-[#171a2b]' : ''
        }`}
        style={{
          background: custom
            ? `linear-gradient(135deg, ${colors[0]}, ${colors[1]})`
            : 'conic-gradient(from 200deg, #ff6fa8, #ffcf5c, #b4f07a, #47e0ff, #8b97ff, #ff6fa8)'
        }}
      >
        {!custom && <Palette size={13} className="text-[#0b0d18]" />}
      </button>
      {custom && (
        <span className="ml-1 flex items-center gap-1.5">
          <input
            type="color"
            className="color-input"
            aria-label="First accent color"
            title="First color"
            value={colors[0]}
            onChange={(e) => setColor(0, e.target.value)}
          />
          <input
            type="color"
            className="color-input"
            aria-label="Second accent color"
            title="Second color"
            value={colors[1]}
            onChange={(e) => setColor(1, e.target.value)}
          />
        </span>
      )}
    </div>
  )
}
