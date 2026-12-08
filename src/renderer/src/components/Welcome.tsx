// First-run setup: shown once, after the opening animation, to someone whose board is still empty.
// Hello (name + accent) → apps → games → sites → startup. Nothing is pinned until "Start using Nova";
// name, accent, and start-at-login apply live because they're just settings.
import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, ArrowRight, Check, Keyboard, Loader2, Plus, Power, Search, Sparkles } from 'lucide-react'
import type { LaunchItem, LibraryGame, Settings, StartApp } from '@shared/types'
import { HOTKEY_CHOICES, type FullSettings } from '@shared/settings'
import { ACCENTS, nameFromUrl, normalizeUrl, WEB_SUGGESTIONS } from '../lib/visuals'
import { newId } from '../state/useNova'
import { ItemIcon } from './ItemIcon'
import { CoverArt } from './CoverArt'
import { NovaLogo } from './TitleBar'

export interface WelcomePicks {
  apps: LaunchItem[]
  games: LaunchItem[]
  sites: LaunchItem[]
}

interface Props {
  settings: FullSettings
  onSettings: (patch: Partial<Settings>) => void
  onFinish: (picks: WelcomePicks) => void
  onSkip: () => void
}

const STEPS = ['Hello', 'Apps', 'Games', 'Sites', 'Ready'] as const

// Apps most people pin, shown first when installed.
const POPULAR =
  /^(google chrome|microsoft edge|firefox|brave|opera( gx)?|discord|spotify|steam|epic games launcher|visual studio code|word|excel|powerpoint|outlook|onenote|microsoft teams|teams|slack|whatsapp|telegram|obs studio|notion|figma|blender|photoshop|file explorer|calculator|notepad|vlc media player|battle\.net|ea|ubisoft connect|riot client|xbox)$/i

const MORE_SITES = [
  ['Amazon', 'https://www.amazon.com'],
  ['X', 'https://x.com'],
  ['Instagram', 'https://www.instagram.com'],
  ['Wikipedia', 'https://www.wikipedia.org']
] as const

function toggleIn(set: Set<string>, key: string): Set<string> {
  const next = new Set(set)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

export function Welcome({ settings, onSettings, onFinish, onSkip }: Props): React.JSX.Element {
  const [step, setStep] = useState(0)
  const [dir, setDir] = useState(1)
  const [apps, setApps] = useState<StartApp[] | null>(null)
  const [games, setGames] = useState<LibraryGame[] | null>(null)
  const [pickedApps, setPickedApps] = useState<Set<string>>(new Set())
  const [pickedGames, setPickedGames] = useState<Set<string>>(new Set())
  const [sites, setSites] = useState<{ name: string; url: string; on: boolean }[]>(() =>
    [...WEB_SUGGESTIONS, ...MORE_SITES].map(([name, url]) => ({ name, url: `${url}/`, on: false }))
  )

  // Start reading the Start menu and game libraries right away so the lists are ready when needed.
  useEffect(() => {
    window.api
      .scanApps()
      .then(setApps)
      .catch(() => setApps([]))
    window.api
      .scanGames()
      .then(setGames)
      .catch(() => setGames([]))
  }, [])

  const go = (to: number): void => {
    setDir(to > step ? 1 : -1)
    setStep(to)
  }

  const finish = (): void => {
    const appItems = (apps ?? [])
      .filter((a) => pickedApps.has(a.appId))
      .map(
        (a): LaunchItem => ({
          id: newId(),
          kind: a.isGame ? 'game' : 'app',
          name: a.name,
          target: a.appId,
          icon: a.icon,
          source: a.source,
          startMenuName: a.name
        })
      )
    const gameItems = (games ?? [])
      .filter((g) => pickedGames.has(g.key))
      .map(
        (g): LaunchItem => ({
          id: newId(),
          kind: 'game',
          name: g.name,
          target: g.target,
          cover: g.cover,
          hero: g.hero,
          logo: g.logo,
          icon: g.icon,
          source: g.source
        })
      )
    const siteItems = sites
      .filter((s) => s.on)
      .map((s): LaunchItem => ({ id: newId(), kind: 'web', name: s.name, target: s.url }))
    onFinish({ apps: appItems, games: gameItems, sites: siteItems })
  }

  const counts = [0, pickedApps.size, pickedGames.size, sites.filter((s) => s.on).length, 0]
  const last = step === STEPS.length - 1

  return (
    <motion.div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-8 backdrop-blur-[6px]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35 }}
    >
      <motion.div
        role="dialog"
        aria-label="Welcome to Nova"
        className="modal relative flex h-[min(620px,100%)] w-[780px] max-w-full flex-col overflow-hidden rounded-3xl"
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 16, scale: 0.98 }}
        transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <div className="welcome-glow" aria-hidden />

        {/* Progress */}
        <div className="relative flex shrink-0 items-center gap-4 px-7 pt-6">
          <div className="flex flex-1 gap-1.5">
            {STEPS.map((label, i) => (
              <div key={label} className="flex-1">
                <div className="h-[3px] overflow-hidden rounded-full bg-white/[0.08]">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2"
                    initial={false}
                    animate={{ width: i <= step ? '100%' : '0%' }}
                    transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
                  />
                </div>
                <div
                  className={`mt-1.5 text-[11px] tracking-wide transition-colors ${i === step ? 'text-ink-dim' : 'text-ink-faint/70'}`}
                >
                  {label}
                </div>
              </div>
            ))}
          </div>
          {!last && (
            <button className="text-[12px] text-ink-faint transition-colors hover:text-ink" onClick={onSkip}>
              Skip setup
            </button>
          )}
        </div>

        {/* Step content */}
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div
              key={step}
              custom={dir}
              className="absolute inset-0 flex flex-col px-7 pb-2 pt-5"
              initial={{ opacity: 0, x: 36 * dir, filter: 'blur(4px)' }}
              animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, x: -36 * dir, filter: 'blur(4px)' }}
              transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {step === 0 && <HelloStep settings={settings} onSettings={onSettings} />}
              {step === 1 && <AppsStep apps={apps} picked={pickedApps} onToggle={(k) => setPickedApps((p) => toggleIn(p, k))} />}
              {step === 2 && (
                <GamesStep games={games} picked={pickedGames} onToggle={(k) => setPickedGames((p) => toggleIn(p, k))} />
              )}
              {step === 3 && <SitesStep sites={sites} setSites={setSites} />}
              {step === 4 && <ReadyStep settings={settings} onSettings={onSettings} />}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Footer */}
        <div className="relative flex shrink-0 items-center gap-2 border-t border-white/[0.07] px-7 py-4">
          {step > 0 && (
            <button className="btn" onClick={() => go(step - 1)}>
              <ArrowLeft size={14} /> Back
            </button>
          )}
          <div className="flex-1" />
          {step > 0 && !last && counts[step] === 0 && (
            <button className="px-2 text-[12.5px] text-ink-faint hover:text-ink" onClick={() => go(step + 1)}>
              Skip this step
            </button>
          )}
          {last ? (
            <button className="btn btn-primary px-4" onClick={finish}>
              <Sparkles size={14} /> Start using Nova
            </button>
          ) : (
            <button className="btn btn-primary px-4" onClick={() => go(step + 1)}>
              {step === 0 ? 'Let’s go' : counts[step] ? `Pin ${counts[step]} and continue` : 'Continue'}
              <ArrowRight size={14} />
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}

/* ---------------- Steps ---------------- */

function StepTitle({ title, sub }: { title: string; sub: string }): React.JSX.Element {
  return (
    <div className="mb-4 shrink-0">
      <h2 className="font-display text-[24px] font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 text-[13.5px] text-ink-faint">{sub}</p>
    </div>
  )
}

function HelloStep({
  settings,
  onSettings
}: {
  settings: FullSettings
  onSettings: Props['onSettings']
}): React.JSX.Element {
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <motion.div
        initial={{ scale: 0.6, opacity: 0, rotate: -30 }}
        animate={{ scale: 1, opacity: 1, rotate: 0 }}
        transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <NovaLogo size={64} glow />
      </motion.div>
      <h1 className="mt-6 font-display text-[34px] font-semibold tracking-tight">
        Welcome to Nova<span className="text-accent">.</span>
      </h1>
      <p className="mt-2 max-w-[460px] text-[14px] leading-relaxed text-ink-dim">
        Everything you open every day, in one place. Let’s pin your favorites. It takes about a minute, and you
        can change anything later.
      </p>

      <label className="mt-8 flex w-[320px] flex-col gap-1.5 text-left">
        <span className="text-[12px] text-ink-faint">What should Nova call you?</span>
        <input
          autoFocus
          className="input"
          value={settings.userName}
          maxLength={40}
          placeholder="Your name (optional)"
          onChange={(e) => onSettings({ userName: e.target.value })}
        />
      </label>

      <div className="mt-5 flex flex-col items-center gap-2">
        <span className="text-[12px] text-ink-faint">Pick a color</span>
        <div className="flex gap-2.5">
          {Object.entries(ACCENTS).map(([key, { name, colors }]) => (
            <button
              key={key}
              title={name}
              aria-label={`${name} accent`}
              onClick={() => onSettings({ accent: key })}
              className={`h-7 w-7 rounded-full transition-transform hover:scale-110 ${
                settings.accent === key ? 'ring-2 ring-white/85 ring-offset-2 ring-offset-[#171a2b]' : ''
              }`}
              style={{ background: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})` }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }): React.JSX.Element {
  return (
    <label className="input flex w-[240px] items-center gap-2.5">
      <Search size={14} className="text-ink-faint" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-faint"
      />
    </label>
  )
}

function Loading({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="grid flex-1 place-items-center text-[13px] text-ink-faint">
      <span className="flex items-center gap-2">
        <Loader2 size={16} className="animate-spin" /> {text}
      </span>
    </div>
  )
}

function AppsStep({
  apps,
  picked,
  onToggle
}: {
  apps: StartApp[] | null
  picked: Set<string>
  onToggle: (appId: string) => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (apps ?? [])
      .filter((a) => !a.isGame && (!q || a.name.toLowerCase().includes(q)))
      .sort((a, b) => Number(POPULAR.test(b.name)) - Number(POPULAR.test(a.name)) || a.name.localeCompare(b.name))
  }, [apps, query])

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <StepTitle title="Pin your everyday apps" sub="They go in Daily. Popular ones are first." />
        <SearchBox value={query} onChange={setQuery} placeholder={apps ? `Search ${apps.length} apps…` : 'Search…'} />
      </div>
      {!apps ? (
        <Loading text="Finding your apps…" />
      ) : (
        <div className="scroll-area -mx-1 min-h-0 flex-1 px-1">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-1.5 pb-2">
            {list.map((a) => {
              const on = picked.has(a.appId)
              return (
                <button
                  key={a.appId}
                  onClick={() => onToggle(a.appId)}
                  className={`picker-cell spot ${on ? 'picker-on' : ''}`}
                  title={a.name}
                >
                  <ItemIcon item={{ name: a.name, icon: a.icon }} size={38} />
                  <span className="w-full truncate text-center text-[11.5px] text-ink-dim">{a.name}</span>
                  {on && (
                    <span className="picker-check">
                      <Check size={11} strokeWidth={3} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}

function GamesStep({
  games,
  picked,
  onToggle
}: {
  games: LibraryGame[] | null
  picked: Set<string>
  onToggle: (key: string) => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (games ?? []).filter((g) => !q || g.name.toLowerCase().includes(q))
  }, [games, query])

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <StepTitle title="Your games, with their covers" sub="Installed Steam, Epic, Xbox app and Riot games. They go in Games." />
        {!!games?.length && <SearchBox value={query} onChange={setQuery} placeholder={`Search ${games.length} games…`} />}
      </div>
      {!games ? (
        <Loading text="Reading your game libraries…" />
      ) : games.length === 0 ? (
        <div className="grid flex-1 place-items-center px-10 text-center text-[13.5px] text-ink-faint">
          No Steam or Epic games found on this PC. You can add games from any launcher later with + Add in the Games
          section.
        </div>
      ) : (
        <div className="scroll-area -mx-1 min-h-0 flex-1 px-1">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-1.5 pb-2">
            {list.map((g) => {
              const on = picked.has(g.key)
              return (
                <button
                  key={g.key}
                  onClick={() => onToggle(g.key)}
                  className={`lib-cell spot ${on ? 'picker-on' : ''}`}
                  title={g.name}
                >
                  <div className="lib-art">
                    <CoverArt item={g} compact />
                  </div>
                  <span className="w-full truncate px-0.5 text-[11.5px] text-ink-dim">{g.name}</span>
                  {on && (
                    <span className="picker-check" style={{ top: 10, right: 10 }}>
                      <Check size={11} strokeWidth={3} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}

function SitesStep({
  sites,
  setSites
}: {
  sites: { name: string; url: string; on: boolean }[]
  setSites: React.Dispatch<React.SetStateAction<{ name: string; url: string; on: boolean }[]>>
}): React.JSX.Element {
  const [url, setUrl] = useState('')
  const normalized = normalizeUrl(url)

  const addCustom = (): void => {
    if (!normalized) return
    setSites((list) =>
      list.some((s) => s.url.toLowerCase() === normalized.toLowerCase())
        ? list.map((s) => (s.url.toLowerCase() === normalized.toLowerCase() ? { ...s, on: true } : s))
        : [...list, { name: nameFromUrl(normalized), url: normalized, on: true }]
    )
    setUrl('')
  }

  return (
    <>
      <StepTitle title="Favorite websites" sub="They open in your default browser. Icons are fetched once from each site." />
      <div className="flex flex-wrap gap-2">
        {sites.map((s) => (
          <button
            key={s.url}
            onClick={() => setSites((list) => list.map((x) => (x.url === s.url ? { ...x, on: !x.on } : x)))}
            className={`chip h-9 px-3.5 text-[13px] ${s.on ? 'chip-on' : ''}`}
          >
            {s.on && <Check size={13} strokeWidth={2.6} />}
            {s.name}
          </button>
        ))}
      </div>
      <div className="mt-6 flex max-w-[460px] gap-2">
        <input
          className="input flex-1"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addCustom()}
          placeholder="Another site, e.g. bbc.com"
          spellCheck={false}
        />
        <button className="btn" disabled={!normalized} onClick={addCustom}>
          <Plus size={14} /> Add
        </button>
      </div>
    </>
  )
}

function ReadyStep({
  settings,
  onSettings
}: {
  settings: FullSettings
  onSettings: Props['onSettings']
}): React.JSX.Element {
  const hotkey = HOTKEY_CHOICES.find((c) => c.value === settings.hotkey)?.label
  return (
    <>
      <StepTitle title="Almost there" sub="Two things that make Nova feel like home." />
      <div className="grid gap-3">
        <div className="glass flex items-center gap-4 rounded-2xl p-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-accent">
            <Power size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] text-ink">Open Nova when I sign in</div>
            <div className="mt-0.5 text-[12.5px] text-ink-faint">
              Nova greets you as soon as Windows starts. It doesn’t replace your desktop or Start menu.
            </div>
          </div>
          <button
            role="switch"
            aria-checked={settings.startAtLogin}
            aria-label="Open Nova when I sign in"
            className="switch"
            onClick={() => onSettings({ startAtLogin: !settings.startAtLogin })}
          />
        </div>
        {hotkey && (
          <div className="glass flex items-center gap-4 rounded-2xl p-4">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-accent-2">
              <Keyboard size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] text-ink">
                Press <span className="kbd text-[12px] text-ink-dim">{hotkey}</span> anywhere
              </div>
              <div className="mt-0.5 text-[12.5px] text-ink-faint">
                Brings Nova forward from any app, and puts it away again. Change it in Settings.
              </div>
            </div>
          </div>
        )}
        <p className="mt-2 text-[12.5px] leading-relaxed text-ink-faint">
          Tips: start typing anywhere to search, press Enter to open. Right-click a tile to edit it, and use the grid
          button at the top to rearrange everything.
        </p>
      </div>
    </>
  )
}
