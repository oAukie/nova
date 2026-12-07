import { useContext, useEffect, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Clock3,
  ImagePlus,
  Layers,
  LogOut,
  RefreshCw,
  Trash2,
  Trophy
} from 'lucide-react'
import type { AchievementDetail, LaunchItem, LibraryGame } from '@shared/types'
import { gameKey, SOURCE_NAMES } from '@shared/games'
import { Modal } from './Modal'
import { ItemIcon } from './ItemIcon'
import { CoverArt } from './CoverArt'
import { COLOR_PRESETS, GLYPHS, colorsFor, normalizeUrl } from '../lib/visuals'
import { formatAgo, GameStatsContext, statsLine } from '../state/board'
import { ShortcutRecorder } from './ShortcutRecorder'
import type { ShortcutScope } from '../lib/shortcuts'
import { LaunchOptionsFields } from './LaunchOptions'
import { cleanLaunchOptions } from '@shared/launch'

interface Props {
  item: LaunchItem | null
  /** Show cover art controls (games, or anything in a covers section). */
  showCover: boolean
  /** The matching Steam/Epic library entry, if any, so its cover can be restored. */
  libraryGame?: LibraryGame
  /** For the shortcut field: the other tiles' shortcuts and Nova's own. */
  shortcuts: ShortcutScope
  onSave: (id: string, patch: Partial<LaunchItem>) => void
  onRemove: (item: LaunchItem) => void
  onClose: () => void
  /** Stacks (2.6): its tiles as they are now (changes to them apply at once, not on Save). */
  stackTiles?: LaunchItem[]
  onStackTile?: (op: 'up' | 'down' | 'out' | 'remove', tile: LaunchItem) => void
  /** Settings → Behavior → Open websites in (2.6), shown as the usual browser. */
  defaultBrowser?: string
}

type Draft = Pick<
  LaunchItem,
  | 'name'
  | 'target'
  | 'icon'
  | 'glyph'
  | 'colors'
  | 'cover'
  | 'hero'
  | 'logo'
  | 'hotkey'
  | 'args'
  | 'cwd'
  | 'browser'
  | 'appWindow'
>

const isEditableTarget = (item: LaunchItem): boolean =>
  item.kind === 'web' || /^([a-z]:\\|\\\\)/i.test(item.target)

/** "34 of 60 achievements", and the newest unlocks (from Steam's files, via main). */
function AchievementLine({ target }: { target: string }): React.JSX.Element | null {
  const key = gameKey(target)
  const [detail, setDetail] = useState<{
    key: string
    at: number
    value: AchievementDetail | null
  } | null>(null)
  useEffect(() => {
    if (!key) return
    let live = true
    window.api
      .achievementDetail(key)
      .then((value) => live && setDetail({ key, at: Date.now(), value }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [key])
  const d = detail?.key === key ? detail.value : null
  if (!d || !detail) return null
  return (
    <div className="flex flex-col gap-1 text-[12px] text-ink-dim">
      <span className="flex items-center gap-2">
        <Trophy size={13} className={d.done >= d.total ? 'text-[#f5c451]' : 'text-ink-faint'} />{' '}
        {d.done} of {d.total} achievements{d.done >= d.total ? ' · all done!' : ''}
      </span>
      {d.recent.length > 0 && (
        <span className="pl-[21px] text-[11.5px] leading-relaxed text-ink-faint">
          Latest:{' '}
          {d.recent
            .slice(0, 3)
            .map((r) => `${r.name} (${formatAgo(r.at, detail.at)})`)
            .join(', ')}
        </span>
      )}
    </div>
  )
}

export function EditDialog({
  item: liveItem,
  showCover,
  libraryGame,
  shortcuts,
  onSave,
  onRemove,
  onClose,
  stackTiles,
  onStackTile,
  defaultBrowser = ''
}: Props): React.JSX.Element | null {
  // Each opening starts a fresh draft; the last one stays visible while the dialog animates closed.
  // (React's "adjust state during render" pattern instead of an effect.)
  const [session, setSession] = useState<{ item: LaunchItem; draft: Draft } | null>(null)
  const [prevLive, setPrevLive] = useState<LaunchItem | null>(null)
  const [busy, setBusy] = useState(false)
  const gameStats = useContext(GameStatsContext)
  if (liveItem !== prevLive) {
    setPrevLive(liveItem)
    if (liveItem && liveItem.id !== prevLive?.id) {
      const { name, target, icon, glyph, colors, cover, hero, logo, hotkey } = liveItem
      const { args, cwd, browser, appWindow } = liveItem
      setSession({
        item: liveItem,
        draft: { name, target, icon, glyph, colors, cover, hero, logo, hotkey, args, cwd, browser, appWindow }
      })
    }
  }
  const item = session?.item ?? null
  const draft = session?.draft ?? null

  const set = (patch: Partial<Draft>): void =>
    setSession((s) => (s ? { ...s, draft: { ...s.draft, ...patch } } : s))

  if (!item || !draft) return null

  const isStack = item.kind === 'stack'
  const tiles = stackTiles ?? item.items ?? []
  const targetOk = item.kind !== 'web' || !!normalizeUrl(draft.target)
  const canSave =
    draft.name.trim().length > 0 && (isStack || draft.target.trim().length > 0) && targetOk

  const save = (): void => {
    if (!canSave) return
    if (isStack) {
      // A stack keeps its tiles (they're edited live below); only its own look and name are saved here.
      onSave(item.id, {
        name: draft.name.trim().slice(0, 60),
        glyph: draft.glyph,
        colors: draft.colors,
        icon: draft.icon
      })
      onClose()
      return
    }
    const target =
      item.kind === 'web' ? (normalizeUrl(draft.target) ?? draft.target) : draft.target.trim()
    // Launch options that fit the (maybe edited) target; the others are cleared (2.6).
    const opts = cleanLaunchOptions(target, draft)
    onSave(item.id, {
      ...draft,
      name: draft.name.trim(),
      target,
      args: opts.args,
      cwd: opts.cwd,
      browser: opts.browser,
      appWindow: opts.appWindow
    })
    onClose()
  }

  const customImage = async (): Promise<void> => {
    setBusy(true)
    const file = await window.api.pickImage().catch(() => null)
    setBusy(false)
    if (file) set({ icon: file, glyph: undefined })
  }

  const chooseCover = async (): Promise<void> => {
    setBusy(true)
    const file = await window.api.pickImage().catch(() => null)
    setBusy(false)
    if (file) set({ cover: file, hero: undefined, logo: undefined })
  }

  const hasCoverArt = !!(draft.cover || draft.hero)
  const libraryHasArt = !!(libraryGame && (libraryGame.cover || libraryGame.hero))
  const usingLibraryArt =
    libraryHasArt && draft.cover === libraryGame?.cover && draft.hero === libraryGame?.hero
  const libraryName = SOURCE_NAMES[libraryGame?.source ?? 'steam']
  const playtime = statsLine(item, gameStats)

  const refetchSiteIcon = async (): Promise<void> => {
    const url = normalizeUrl(draft.target)
    if (!url) return
    setBusy(true)
    const file = await window.api.fetchFavicon(url).catch(() => null)
    setBusy(false)
    if (file) set({ icon: file, glyph: undefined })
  }

  return (
    <Modal
      open={!!liveItem}
      title={isStack ? 'Edit stack' : 'Edit tile'}
      onClose={onClose}
      width={560}
      footer={
        <>
          <button
            className="btn btn-ghost-danger mr-auto"
            title={isStack ? 'Its tiles go back into the section (you can undo it)' : undefined}
            onClick={() => {
              onRemove(item)
              onClose()
            }}
          >
            {isStack ? <Layers size={14} /> : <Trash2 size={14} />} {isStack ? 'Unstack' : 'Remove'}
          </button>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!canSave} onClick={save}>
            Save
          </button>
        </>
      }
    >
      <div className="flex gap-5">
        {showCover ? (
          <div className="flex w-[112px] shrink-0 flex-col items-center gap-1.5 pt-1">
            <button
              className="cover-pick !w-[112px]"
              disabled={busy}
              onClick={chooseCover}
              title="Choose cover art"
            >
              <CoverArt item={{ ...draft, name: draft.name || item.name }} compact />
              {!hasCoverArt && (
                <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-black/55 py-2 text-[11.5px] text-white/85">
                  <ImagePlus size={13} /> Cover art
                </span>
              )}
            </button>
            <div className="flex flex-col items-center gap-0.5 text-[11.5px]">
              {hasCoverArt && (
                <button
                  className="text-ink-faint hover:text-ink"
                  onClick={chooseCover}
                  disabled={busy}
                >
                  Change cover…
                </button>
              )}
              {libraryHasArt && !usingLibraryArt && (
                <button
                  className="text-accent hover:underline"
                  onClick={() =>
                    set({
                      cover: libraryGame?.cover,
                      hero: libraryGame?.hero,
                      logo: libraryGame?.logo
                    })
                  }
                >
                  Use {libraryName} cover
                </button>
              )}
              {hasCoverArt && (
                <button
                  className="text-ink-faint hover:text-[#ff8a94]"
                  onClick={() => set({ cover: '', hero: undefined, logo: undefined })}
                >
                  Remove cover
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex w-[104px] shrink-0 flex-col items-center gap-2 pt-1">
            <div className="grid h-[88px] w-[88px] place-items-center rounded-2xl bg-white/[0.04]">
              <ItemIcon
                item={{ ...draft, kind: item.kind, items: tiles, name: draft.name || item.name }}
                size={64}
              />
            </div>
            <span className="w-full truncate text-center text-[12px] text-ink-dim">
              {draft.name || item.name}
            </span>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-faint">Name</span>
            <input
              autoFocus
              className="input"
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && save()}
            />
          </label>
          {!isStack && (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] text-ink-faint">
                  {item.kind === 'web' ? 'Address' : isEditableTarget(item) ? 'Location' : 'Opens'}
                </span>
                {isEditableTarget(item) ? (
                  <input
                    className={`input ${targetOk ? '' : 'border-[#ff7a85]/60'}`}
                    value={draft.target}
                    spellCheck={false}
                    onChange={(e) => set({ target: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && save()}
                  />
                ) : (
                  <div className="input truncate text-ink-faint" title={item.target}>
                    {item.startMenuName ? `Start menu: ${item.startMenuName}` : item.target}
                  </div>
                )}
              </label>
              <ShortcutRecorder
                value={draft.hotkey}
                itemId={item.id}
                scope={shortcuts}
                onChange={(hotkey) => set({ hotkey })}
              />
              <LaunchOptionsFields
                target={item.kind === 'web' ? (normalizeUrl(draft.target) ?? draft.target) : draft.target}
                value={draft}
                defaultBrowser={defaultBrowser}
                onChange={set}
              />
            </>
          )}
          {isStack && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-ink-faint">
                Tiles in this stack <span className="tabular-nums">({tiles.length})</span>
              </span>
              <div className="stack-edit-list">
                {tiles.map((t, n) => (
                  <div key={t.id} className="stack-edit-row">
                    <ItemIcon item={t} size={24} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px]">{t.name}</span>
                    <button
                      className="icon-btn"
                      title="Move up"
                      disabled={n === 0}
                      onClick={() => onStackTile?.('up', t)}
                    >
                      <ChevronUp size={14} />
                    </button>
                    <button
                      className="icon-btn"
                      title="Move down"
                      disabled={n === tiles.length - 1}
                      onClick={() => onStackTile?.('down', t)}
                    >
                      <ChevronDown size={14} />
                    </button>
                    <button
                      className="icon-btn"
                      title="Move out of the stack (next to it in the section)"
                      onClick={() => onStackTile?.('out', t)}
                    >
                      <LogOut size={13} />
                    </button>
                    <button
                      className="icon-btn hover:!text-[#ff8a94]"
                      title={`Remove ${t.name} from Nova`}
                      onClick={() => onStackTile?.('remove', t)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <span className="text-[11.5px] text-ink-faint">
                Add tiles by dragging them onto the stack in edit mode, or right-click a tile → Add
                to stack….
              </span>
            </div>
          )}
          {playtime && (
            <div className="flex items-center gap-2 text-[12px] text-ink-dim">
              <Clock3 size={13} className="text-ink-faint" /> {playtime}
            </div>
          )}
          {gameStats.achievements[gameKey(item.target) ?? ''] && (
            <AchievementLine target={item.target} />
          )}
        </div>
      </div>

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[12px] text-ink-faint">
            {showCover ? 'Icon (used when shown as a square tile)' : 'Icon'}
          </span>
          <div className="flex gap-1.5">
            {item.kind === 'web' && (
              <button className="chip" disabled={busy} onClick={refetchSiteIcon}>
                <RefreshCw size={12} /> Site icon
              </button>
            )}
            {isStack && (draft.glyph || draft.icon) && (
              <button className="chip" onClick={() => set({ glyph: undefined, icon: undefined })}>
                Use its tiles
              </button>
            )}
            {!isStack && draft.icon && draft.glyph && (
              <button className="chip" onClick={() => set({ glyph: undefined })}>
                Use original icon
              </button>
            )}
            <button className="chip" disabled={busy} onClick={customImage}>
              <ImagePlus size={12} /> Custom image…
            </button>
          </div>
        </div>
        <div className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1">
          {Object.entries(GLYPHS).map(([key, Glyph]) => (
            <button
              key={key}
              title={key}
              onClick={() =>
                set({ glyph: key, colors: draft.colors ?? colorsFor({ name: draft.name }) })
              }
              className={`grid aspect-square place-items-center rounded-lg transition-colors ${
                draft.glyph === key
                  ? 'bg-accent/25 text-ink ring-1 ring-accent/60'
                  : 'text-ink-dim hover:bg-white/[0.07]'
              }`}
            >
              <Glyph size={16} strokeWidth={1.8} />
            </button>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className="mr-1 text-[12px] text-ink-faint">Color</span>
          {COLOR_PRESETS.map(([a, b]) => {
            const on = draft.colors?.[0] === a
            return (
              <button
                key={a}
                aria-label={`Color ${b}`}
                onClick={() => set({ colors: [a, b] })}
                className={`h-6 w-6 rounded-full transition-transform hover:scale-110 ${on ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-[#171a2b]' : ''}`}
                style={{ background: `linear-gradient(145deg, ${b}, ${a})` }}
              />
            )
          })}
        </div>
        <p className="mt-2 text-[11.5px] text-ink-faint">
          Colors show behind glyphs and letters, not behind real app icons.
        </p>
      </div>
    </Modal>
  )
}
