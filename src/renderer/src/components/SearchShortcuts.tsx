// Settings → Behavior → Search shortcuts (3.0): "yt lofi" searches YouTube. A list of key · name · address rows and
// one small form that adds a new shortcut or edits the picked one. Validation is the same as main's (shared/searchKeys).
import { useState } from 'react'
import { Pencil, Plus, RotateCcw, X } from 'lucide-react'
import type { SearchShortcut } from '@shared/types'
import {
  DEFAULT_SEARCH_SHORTCUTS,
  RESERVED_KEYS,
  SEARCH_SHORTCUTS_MAX,
  SHORTCUT_NAME_MAX,
  SHORTCUT_URL_MAX,
  cleanShortcutKey,
  cleanShortcutUrl
} from '@shared/searchKeys'

interface Draft {
  key: string
  name: string
  url: string
}

const EMPTY: Draft = { key: '', name: '', url: '' }

function hostOf(url: string): string {
  try {
    return new URL(url.replace(/%s/g, 'x')).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function sameList(a: SearchShortcut[], b: SearchShortcut[]): boolean {
  return a.length === b.length && a.every((s, i) => s.key === b[i].key && s.name === b[i].name && s.url === b[i].url)
}

export function SearchShortcutsEditor({
  list,
  onChange
}: {
  list: SearchShortcut[]
  onChange: (next: SearchShortcut[]) => void
}): React.JSX.Element {
  /** The key being edited ('' = adding a new one, null = the form is closed). */
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [error, setError] = useState('')

  const open = (s?: SearchShortcut): void => {
    setEditing(s ? s.key : '')
    setDraft(s ? { key: s.key, name: s.name, url: s.url } : EMPTY)
    setError('')
  }
  const close = (): void => {
    setEditing(null)
    setError('')
  }
  const patch = (p: Partial<Draft>): void => {
    setDraft((cur) => ({ ...cur, ...p }))
    setError('')
  }

  const save = (): void => {
    const key = cleanShortcutKey(draft.key)
    if (!key) return setError('The key is 1–12 letters or digits, like “yt”.')
    if (RESERVED_KEYS.has(key)) return setError(`“${key}” is one of Nova’s own search words. Pick another key.`)
    if (list.some((s) => s.key === key && s.key !== editing)) return setError(`“${key}” is already a shortcut.`)
    const url = cleanShortcutUrl(draft.url)
    if (!url)
      return setError('The address starts with https:// and has %s where the search goes, e.g. https://example.com/search?q=%s')
    const name = draft.name.trim().replace(/\s+/g, ' ').slice(0, SHORTCUT_NAME_MAX) || hostOf(url)
    const next: SearchShortcut = { key, name, url }
    onChange(editing ? list.map((s) => (s.key === editing ? next : s)) : [...list, next])
    close()
  }

  const remove = (key: string): void => {
    onChange(list.filter((s) => s.key !== key))
    if (editing === key) close()
  }

  const isDefault = sameList(list, DEFAULT_SEARCH_SHORTCUTS)

  return (
    <div className="flex flex-col gap-1.5" id="settings-search-shortcuts">
      {list.length === 0 && (
        <div className="rounded-lg bg-white/[0.03] px-3 py-2.5 text-[12.5px] text-ink-faint">
          No shortcuts. Add one, or bring back the starter set.
        </div>
      )}
      {list.map((s) => (
        <div
          key={s.key}
          className={`group flex items-center gap-3 rounded-lg px-2.5 py-1.5 ${editing === s.key ? 'bg-white/[0.07]' : 'bg-white/[0.03] hover:bg-white/[0.05]'}`}
        >
          <kbd className="min-w-[34px] rounded-md bg-white/[0.08] px-1.5 py-0.5 text-center font-mono text-[12px] text-ink">
            {s.key}
          </kbd>
          <span className="w-[120px] shrink-0 truncate text-[13px] text-ink">{s.name}</span>
          <span className="min-w-0 flex-1 truncate text-[12px] text-ink-faint" title={s.url}>
            {hostOf(s.url)}
          </span>
          <button
            className="rounded-md p-1 text-ink-faint hover:bg-white/[0.08] hover:text-ink"
            aria-label={`Edit the ${s.name} shortcut`}
            onClick={() => open(s)}
          >
            <Pencil size={13} />
          </button>
          <button
            className="rounded-md p-1 text-ink-faint hover:bg-white/[0.08] hover:text-ink"
            aria-label={`Remove the ${s.name} shortcut`}
            onClick={() => remove(s.key)}
          >
            <X size={14} />
          </button>
        </div>
      ))}

      {editing !== null ? (
        <form
          className="mt-1 flex flex-col gap-2 rounded-lg bg-white/[0.04] p-2.5"
          data-keycapture="true"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            }
          }}
        >
          <div className="flex gap-2">
            <input
              className="input w-[80px] font-mono"
              aria-label="Shortcut key"
              placeholder="key"
              maxLength={12}
              autoFocus
              value={draft.key}
              onChange={(e) => patch({ key: e.target.value })}
            />
            <input
              className="input min-w-0 flex-1"
              aria-label="Shortcut name"
              placeholder="Name (e.g. YouTube)"
              maxLength={SHORTCUT_NAME_MAX}
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </div>
          <input
            className="input"
            aria-label="Search address with %s"
            placeholder="https://example.com/search?q=%s"
            maxLength={SHORTCUT_URL_MAX}
            spellCheck={false}
            value={draft.url}
            onChange={(e) => patch({ url: e.target.value })}
          />
          {error ? (
            <div className="text-[12px] leading-snug text-[#ffb4a8]" role="alert">
              {error}
            </div>
          ) : (
            <div className="text-[12px] leading-snug text-ink-faint">
              Search the site for anything in your browser, copy the address, and put %s where your search words were.
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn !h-8" onClick={close}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary !h-8">
              {editing ? 'Save' : 'Add'}
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-1 flex items-center gap-2">
          <button
            className="btn !h-8 gap-1.5"
            disabled={list.length >= SEARCH_SHORTCUTS_MAX}
            onClick={() => open()}
          >
            <Plus size={14} /> Add a shortcut
          </button>
          {!isDefault && (
            <button
              className="btn !h-8 gap-1.5"
              onClick={() => onChange(DEFAULT_SEARCH_SHORTCUTS.map((s) => ({ ...s })))}
            >
              <RotateCcw size={13} /> Use the starter set
            </button>
          )}
        </div>
      )}
    </div>
  )
}
