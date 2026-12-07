import { useEffect, useMemo, useState } from 'react'
import {
  AppWindow,
  Check,
  FileText,
  Folder,
  FolderOpen,
  Gamepad2,
  Globe,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  SquareMousePointer
} from 'lucide-react'
import type { LaunchItem, PickedPath, Section, StartApp } from '@shared/types'
import { sectionTiles } from '@shared/profiles'
import { LibraryTab } from './LibraryTab'
import { GroupEditor } from './GroupEditor'
import { Modal } from './Modal'
import { ItemIcon } from './ItemIcon'
import { FOLDER_COLORS, nameFromUrl, normalizeUrl, WEB_SUGGESTIONS } from '../lib/visuals'
import { newId } from '../state/useNova'

type Tab = 'apps' | 'library' | 'web' | 'files' | 'group'
type Filter = 'all' | 'apps' | 'games'

interface Props {
  section: Section | null
  /** Every tile (all profiles), offered as launch group steps. */
  tiles: LaunchItem[]
  onAdd: (items: LaunchItem[]) => void
  onUpdateItem: (id: string, patch: Partial<LaunchItem>) => void
  onError: (message: string) => void
  onClose: () => void
}

function defaultTab(section: Section): Tab {
  if (section.layout === 'covers') return 'library'
  if (/web|site|link/i.test(section.title)) return 'web'
  if (/folder|file|doc/i.test(section.title)) return 'files'
  return 'apps'
}

export function AddDialog({
  section: liveSection,
  tiles,
  onAdd,
  onUpdateItem,
  onError,
  onClose
}: Props): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('apps')
  const open = !!liveSection
  // Keep showing the last section while the dialog animates closed, and pick the
  // starting tab each time it opens (React's "adjust state during render" pattern).
  const [last, setLast] = useState<Section | null>(liveSection)
  const [prevLive, setPrevLive] = useState<Section | null>(null)
  if (liveSection !== prevLive) {
    setPrevLive(liveSection)
    if (liveSection) {
      setLast(liveSection)
      if (!prevLive) setTab(defaultTab(liveSection))
    }
  }
  const section = liveSection ?? last

  const existing = useMemo(
    () => new Set(section && sectionTiles(section).map((i) => i.target.toLowerCase())),
    [section]
  )

  const tabs: { id: Tab; label: string; icon: typeof Globe }[] = [
    { id: 'apps', label: 'Apps', icon: AppWindow },
    { id: 'library', label: 'Games', icon: Gamepad2 },
    { id: 'web', label: 'Website', icon: Globe },
    { id: 'files', label: 'Folder or file', icon: FolderOpen },
    { id: 'group', label: 'Launch group', icon: Layers }
  ]

  return (
    <Modal
      open={open}
      title={section ? `Add to ${section.title}` : ''}
      onClose={onClose}
      width={680}
    >
      <div className="mb-4 flex gap-1 rounded-xl bg-white/[0.05] p-1">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-[12.5px] transition-colors ${
              tab === id ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'
            }`}
          >
            <Icon size={15} strokeWidth={1.8} /> {label}
          </button>
        ))}
      </div>
      {section && tab === 'apps' && (
        <AppsTab
          section={section}
          existing={existing}
          onAdd={onAdd}
          onError={onError}
          onClose={onClose}
        />
      )}
      {section && tab === 'library' && (
        <LibraryTab section={section} onAdd={onAdd} onError={onError} onClose={onClose} />
      )}
      {section && tab === 'web' && (
        <WebTab existing={existing} onAdd={onAdd} onUpdateItem={onUpdateItem} onClose={onClose} />
      )}
      {section && tab === 'files' && <FilesTab onAdd={onAdd} onError={onError} onClose={onClose} />}
      {section && tab === 'group' && (
        <GroupEditor
          tiles={tiles}
          saveLabel="Add group"
          onCancel={onClose}
          onSave={(d) => {
            onAdd([
              {
                id: newId(),
                kind: 'group',
                name: d.name,
                target: '',
                glyph: d.glyph,
                colors: d.colors,
                steps: d.steps
              }
            ])
            onClose()
          }}
        />
      )}
    </Modal>
  )
}

/* ---------------- Apps & games ---------------- */

function AppsTab({
  section,
  existing,
  onAdd,
  onError,
  onClose
}: {
  section: Section
  existing: Set<string>
  onAdd: Props['onAdd']
  onError: Props['onError']
  onClose: () => void
}): React.JSX.Element {
  const [apps, setApps] = useState<StartApp[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>(section.layout === 'covers' ? 'games' : 'all')
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const fetchApps = (force: boolean): Promise<void> =>
    window.api
      .scanApps(force)
      .then(setApps)
      .catch((e: Error) => onError(`Couldn’t read the Start menu: ${e.message}`))
      .finally(() => setLoading(false))

  const rescan = (): void => {
    setLoading(true)
    fetchApps(true)
  }

  useEffect(() => {
    fetchApps(false)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (apps ?? []).filter(
      (a) =>
        (filter === 'all' || (filter === 'games') === a.isGame) &&
        (!q || a.name.toLowerCase().includes(q))
    )
  }, [apps, query, filter])

  const toggle = (appId: string): void =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(appId)) next.delete(appId)
      else next.add(appId)
      return next
    })

  const addPicked = (): void => {
    const chosen = (apps ?? []).filter((a) => picked.has(a.appId))
    onAdd(
      chosen.map((a) => ({
        id: newId(),
        kind: a.isGame ? 'game' : 'app',
        name: a.name,
        target: a.appId,
        icon: a.icon,
        source: a.source,
        startMenuName: a.name
      }))
    )
    onClose()
  }

  const browse = async (): Promise<void> => {
    let paths: PickedPath[] = []
    try {
      paths = await window.api.pickPaths('program')
    } catch (e) {
      onError((e as Error).message)
    }
    if (!paths.length) return
    const covers = section.layout === 'covers'
    onAdd(
      paths.map((p): LaunchItem => ({
        id: newId(),
        kind: covers ? 'game' : 'app',
        name: p.name,
        target: p.path,
        icon: p.icon,
        source: covers ? 'manual' : undefined
      }))
    )
    onClose()
  }

  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'apps', label: 'Apps' },
    { id: 'games', label: 'Games' }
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
            placeholder={apps ? `Search ${apps.length} apps…` : 'Search…'}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-faint"
          />
        </label>
        <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[12px]">
          {filters.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-md px-2.5 py-1.5 transition-colors ${filter === f.id ? 'bg-white/[0.12] text-ink' : 'text-ink-faint hover:text-ink-dim'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          className="icon-btn"
          title="Rescan the Start menu"
          onClick={rescan}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="scroll-area -mx-1 h-[340px] px-1">
        {!apps ? (
          <div className="grid h-full place-items-center text-[13px] text-ink-faint">
            <span className="flex items-center gap-2">
              <Loader2 size={16} className="animate-spin" /> Finding your apps…
            </span>
          </div>
        ) : visible.length === 0 ? (
          <div className="grid h-full place-items-center text-[13px] text-ink-faint">
            No apps match.
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-1.5 pb-1">
            {visible.map((a) => {
              const added = existing.has(a.appId.toLowerCase())
              const on = picked.has(a.appId)
              return (
                <button
                  key={a.appId}
                  disabled={added}
                  onClick={() => toggle(a.appId)}
                  className={`picker-cell spot ${on ? 'picker-on' : ''}`}
                  title={a.name}
                >
                  <ItemIcon item={{ name: a.name, icon: a.icon }} size={40} />
                  <span className="w-full truncate text-center text-[12px] text-ink-dim">
                    {a.name}
                  </span>
                  {(on || added) && (
                    <span className={`picker-check ${added ? 'opacity-50' : ''}`}>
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
        <button className="btn" onClick={browse}>
          <SquareMousePointer size={14} /> Browse for a program…
        </button>
        <div className="flex-1" />
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={picked.size === 0} onClick={addPicked}>
          Add {picked.size || ''} {picked.size === 1 ? 'app' : 'apps'}
        </button>
      </div>
    </div>
  )
}

/* ---------------- Website ---------------- */

function WebTab({
  existing,
  onAdd,
  onUpdateItem,
  onClose
}: {
  existing: Set<string>
  onAdd: Props['onAdd']
  onUpdateItem: Props['onUpdateItem']
  onClose: () => void
}): React.JSX.Element {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const normalized = normalizeUrl(url)
  const finalName = name.trim() || (normalized ? nameFromUrl(normalized) : '')

  const add = (target: string, label: string): void => {
    const id = newId()
    onAdd([{ id, kind: 'web', name: label, target }])
    // Fetch the site's icon in the background; the tile shows a monogram until it arrives.
    window.api
      .fetchFavicon(target)
      .then((icon) => icon && onUpdateItem(id, { icon }))
      .catch(() => {})
    onClose()
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] text-ink-faint">Address</span>
        <input
          autoFocus
          className="input"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && normalized && add(normalized, finalName)}
          placeholder="youtube.com"
          spellCheck={false}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] text-ink-faint">Name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && normalized && add(normalized, finalName)}
          placeholder={normalized ? nameFromUrl(normalized) : 'Shown under the tile'}
        />
      </label>

      <div>
        <div className="mb-2 text-[12px] text-ink-faint">Popular</div>
        <div className="flex flex-wrap gap-1.5">
          {WEB_SUGGESTIONS.filter(
            ([, u]) => !existing.has(u.toLowerCase()) && !existing.has(`${u}/`.toLowerCase())
          ).map(([label, u]) => (
            <button key={u} className="chip" onClick={() => add(`${u}/`, label)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-1 flex justify-end gap-2 border-t border-white/[0.07] pt-3.5">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          disabled={!normalized}
          onClick={() => normalized && add(normalized, finalName)}
        >
          Add website
        </button>
      </div>
    </div>
  )
}

/* ---------------- Folder or file ---------------- */

function FilesTab({
  onAdd,
  onError,
  onClose
}: {
  onAdd: Props['onAdd']
  onError: Props['onError']
  onClose: () => void
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)

  const pick = async (kind: 'folder' | 'file'): Promise<void> => {
    setBusy(true)
    try {
      const paths = await window.api.pickPaths(kind)
      if (!paths.length) return
      onAdd(
        paths.map((p) =>
          p.isDirectory
            ? {
                id: newId(),
                kind: 'path',
                name: p.name,
                target: p.path,
                glyph: 'folder',
                colors: FOLDER_COLORS
              }
            : { id: newId(), kind: 'path', name: p.name, target: p.path, icon: p.icon }
        )
      )
      onClose()
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid grid-cols-2 gap-3 pb-1">
      <button className="big-choice" disabled={busy} onClick={() => pick('folder')}>
        <ItemIcon item={{ name: 'Folder', glyph: 'folder', colors: FOLDER_COLORS }} size={52} />
        <span className="text-[14px] font-semibold text-ink">Add folders</span>
        <span className="text-[12px] text-ink-faint">Projects, Downloads, game mods…</span>
      </button>
      <button className="big-choice" disabled={busy} onClick={() => pick('file')}>
        <ItemIcon
          item={{ name: 'File', glyph: 'file-text', colors: ['#3d5a80', '#6f93c4'] }}
          size={52}
        />
        <span className="text-[14px] font-semibold text-ink">Add files</span>
        <span className="text-[12px] text-ink-faint">Documents, spreadsheets, .blend files…</span>
      </button>
      <p className="col-span-2 flex items-center gap-2 text-[12px] text-ink-faint">
        <Folder size={13} /> Folders open in File Explorer. <FileText size={13} className="ml-2" />{' '}
        Files open in their default app.
      </p>
    </div>
  )
}
