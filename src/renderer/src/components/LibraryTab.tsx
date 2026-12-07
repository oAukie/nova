// "Games" tab of the Add dialog (Steam, Epic, Xbox app, Riot Client), plus the form for games from any other launcher.
import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ImagePlus,
  Loader2,
  RefreshCw,
  Search,
  SquareMousePointer
} from 'lucide-react'
import type { LaunchItem, LibraryGame, PickedPath, Section } from '@shared/types'
import { sectionTiles } from '@shared/profiles'
import { libraryKeyOf, SOURCE_NAMES, type GameSource } from '@shared/games'
import { CoverArt } from './CoverArt'
import { newId } from '../state/useNova'

interface Common {
  onAdd: (items: LaunchItem[]) => void
  onError: (message: string) => void
  onClose: () => void
}

type SourceFilter = 'all' | GameSource

export function LibraryTab({
  section,
  onAdd,
  onError,
  onClose
}: Common & { section: Section }): React.JSX.Element {
  const [games, setGames] = useState<LibraryGame[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<SourceFilter>('all')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [manual, setManual] = useState(false)

  const fetchGames = (force: boolean): Promise<void> =>
    window.api
      .scanGames(force)
      .then(setGames)
      .catch((e: Error) => onError(`Couldn’t read your game libraries: ${e.message}`))
      .finally(() => setLoading(false))

  useEffect(() => {
    fetchGames(false)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Games already in this section (matched by launch URI or linked Start menu entry, so ones added from the Start
  // menu count too).
  const added = useMemo(
    () =>
      new Set(
        sectionTiles(section)
          .map((i) => libraryKeyOf(i.target, games ?? []))
          .filter((k): k is string => !!k)
      ),
    [section, games]
  )

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (games ?? []).filter(
      (g) => (source === 'all' || g.source === source) && (!q || g.name.toLowerCase().includes(q))
    )
  }, [games, query, source])

  const toggle = (key: string): void =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const addPicked = (): void => {
    onAdd(
      (games ?? [])
        .filter((g) => picked.has(g.key))
        .map((g): LaunchItem => ({
          id: newId(),
          kind: 'game',
          name: g.name,
          target: g.target,
          cover: g.cover,
          hero: g.hero,
          logo: g.logo,
          icon: g.icon,
          source: g.source
        }))
    )
    onClose()
  }

  if (manual)
    return (
      <ManualGame
        onBack={() => setManual(false)}
        onAdd={onAdd}
        onError={onError}
        onClose={onClose}
      />
    )

  // A filter per launcher that has games on this PC (Steam and Epic always, as before).
  const counts: Record<GameSource, number> = { steam: 0, epic: 0, xbox: 0, riot: 0 }
  for (const g of games ?? []) counts[g.source]++
  const filters: { id: SourceFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    ...(Object.keys(SOURCE_NAMES) as GameSource[])
      .filter((s) => counts[s] > 0 || s === 'steam' || s === 'epic')
      .map((s) => ({ id: s, label: `${SOURCE_NAMES[s]} ${counts[s]}` }))
  ]

  return (
    <div className="flex flex-col">
      <div className="mb-3 flex items-center gap-2">
        <label className="input flex flex-1 items-center gap-2.5">
          <Search size={15} className="text-ink-faint" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={games ? `Search ${games.length} installed games…` : 'Search…'}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-faint"
          />
        </label>
        <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[12px]">
          {filters.map((f) => (
            <button
              key={f.id}
              onClick={() => setSource(f.id)}
              className={`rounded-md px-2.5 py-1.5 transition-colors ${source === f.id ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          className="icon-btn"
          title="Look for games again"
          disabled={loading}
          onClick={() => {
            setLoading(true)
            fetchGames(true)
          }}
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="scroll-area -mx-1 h-[360px] px-1">
        {!games ? (
          <div className="grid h-full place-items-center text-[13px] text-ink-faint">
            <span className="flex items-center gap-2">
              <Loader2 size={16} className="animate-spin" /> Reading your game libraries…
            </span>
          </div>
        ) : visible.length === 0 ? (
          <div className="grid h-full place-items-center px-8 text-center text-[13px] text-ink-faint">
            {games.length === 0
              ? 'No installed games found in Steam, Epic, the Xbox app or Riot Client. Use “Add a game that isn’t listed” for other launchers.'
              : 'No games match.'}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-1.5 pb-1">
            {visible.map((g) => {
              const isAdded = added.has(g.key)
              const on = picked.has(g.key)
              return (
                <button
                  key={g.key}
                  disabled={isAdded}
                  onClick={() => toggle(g.key)}
                  className={`lib-cell spot ${on ? 'picker-on' : ''}`}
                  title={isAdded ? `${g.name} (already here)` : g.name}
                >
                  <div className="lib-art">
                    <CoverArt item={g} compact />
                  </div>
                  <span className="w-full truncate px-0.5 text-[11.5px] text-ink-dim">
                    {g.name}
                  </span>
                  {(on || isAdded) && (
                    <span
                      className={`picker-check ${isAdded ? 'opacity-60' : ''}`}
                      style={{ top: 10, right: 10 }}
                    >
                      <Check size={11} strokeWidth={3} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2 border-t border-white/[0.07] pt-3.5">
        <button className="btn" onClick={() => setManual(true)}>
          <SquareMousePointer size={14} /> Add a game that isn’t listed…
        </button>
        <div className="flex-1" />
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={picked.size === 0} onClick={addPicked}>
          Add {picked.size || ''} {picked.size === 1 ? 'game' : 'games'}
        </button>
      </div>
    </div>
  )
}

/** A game from any other launcher or a standalone .exe, with an optional cover image. */
function ManualGame({
  onBack,
  onAdd,
  onError,
  onClose
}: Common & { onBack: () => void }): React.JSX.Element {
  const [program, setProgram] = useState<PickedPath | null>(null)
  const [name, setName] = useState('')
  const [cover, setCover] = useState<string | null>(null)

  const browse = async (): Promise<void> => {
    try {
      const [p] = await window.api.pickPaths('program')
      if (!p) return
      setProgram(p)
      if (!name.trim()) setName(p.name)
    } catch (e) {
      onError((e as Error).message)
    }
  }

  const chooseCover = async (): Promise<void> => {
    const file = await window.api.pickImage().catch(() => null)
    if (file) setCover(file)
  }

  const add = (): void => {
    if (!program || !name.trim()) return
    onAdd([
      {
        id: newId(),
        kind: 'game',
        name: name.trim(),
        target: program.path,
        icon: program.icon,
        cover: cover ?? undefined,
        source: 'manual'
      }
    ])
    onClose()
  }

  const preview = { name: name || 'Game', cover: cover ?? undefined, icon: program?.icon }

  return (
    <div className="flex flex-col">
      <div className="flex gap-5">
        <button className="cover-pick shrink-0" onClick={chooseCover} title="Choose cover art">
          <CoverArt item={preview} compact />
          {!cover && (
            <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-black/55 py-2 text-[11.5px] text-white/85">
              <ImagePlus size={13} /> Cover art
            </span>
          )}
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p className="text-[12.5px] leading-relaxed text-ink-faint">
            For games from other launchers (EA app, Battle.net, Ubisoft, itch.io…) or standalone
            games. Pick the game’s .exe or a shortcut to it, then optionally a cover image (portrait
            works best).
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-faint">Program</span>
            <div className="flex gap-2">
              <div className="input min-w-0 flex-1 truncate text-ink-dim" title={program?.path}>
                {program?.path ?? 'No program chosen'}
              </div>
              <button className="btn" onClick={browse}>
                Browse…
              </button>
            </div>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-faint">Name</span>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="Shown under the cover"
            />
          </label>
        </div>
      </div>
      <div className="mt-5 flex items-center gap-2 border-t border-white/[0.07] pt-3.5">
        <button className="btn" onClick={onBack}>
          <ArrowLeft size={14} /> Back to library
        </button>
        <div className="flex-1" />
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!program || !name.trim()} onClick={add}>
          Add game
        </button>
      </div>
    </div>
  )
}
