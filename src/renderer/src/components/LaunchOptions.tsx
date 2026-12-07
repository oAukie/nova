// Launch options in the Edit dialog (2.6). Programs (.exe): arguments, passed exactly as typed, and the folder it
// starts in. Websites: which browser opens it and whether as an app window (Chrome, Edge, Brave, Vivaldi).
import { useState } from 'react'
import { ChevronDown, FolderOpen } from 'lucide-react'
import { ARGS_MAX, isExeTarget, webUrl, type LaunchOptions } from '@shared/launch'
import { useBrowsers } from '../state/browsers'

export function LaunchOptionsFields({
  target,
  value,
  defaultBrowser,
  onChange
}: {
  target: string
  value: LaunchOptions
  /** Settings → Behavior → Open websites in ('' = Windows' default). */
  defaultBrowser: string
  onChange: (patch: LaunchOptions) => void
}): React.JSX.Element | null {
  const program = isExeTarget(target)
  const web = !program && !!webUrl(target)
  const [open, setOpen] = useState(!!(value.args || value.cwd || value.browser || value.appWindow))
  const browsers = useBrowsers(web)
  if (!program && !web) return null

  const folder = target.trim().replace(/\\[^\\]*$/, '')
  const pickFolder = async (): Promise<void> => {
    const picked = await window.api.pickPaths('folder').catch(() => [])
    if (picked[0]?.isDirectory) onChange({ cwd: picked[0].path })
  }
  const usual = browsers?.find((b) => b.id === defaultBrowser)
  const chosen = browsers?.find((b) => b.id === (value.browser || defaultBrowser))
  const missing = !!value.browser && !!browsers && !browsers.some((b) => b.id === value.browser)
  const canApp = !!chosen?.app

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="flex items-center gap-1 self-start text-[12px] text-ink-faint hover:text-ink"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronDown size={13} className={`transition-transform ${open ? '' : '-rotate-90'}`} />
        More options
        {!open && (value.args || value.cwd || value.browser || value.appWindow) && (
          <span className="ml-1 rounded-full bg-white/[0.08] px-1.5 text-[10.5px] text-ink-dim">set</span>
        )}
      </button>
      {open && program && (
        <div className="flex flex-col gap-2.5 rounded-xl bg-white/[0.03] p-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-faint">Arguments</span>
            <input
              className="input"
              spellCheck={false}
              maxLength={ARGS_MAX}
              placeholder="e.g. -windowed -dx11"
              value={value.args ?? ''}
              onChange={(e) => onChange({ args: e.target.value })}
            />
            <span className="text-[11.5px] leading-snug text-ink-faint">
              Passed to the program exactly as typed, like a Windows shortcut.
            </span>
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-faint">Start in</span>
            <div className="flex gap-2">
              <input
                className="input min-w-0 flex-1"
                spellCheck={false}
                aria-label="Start in folder"
                placeholder={folder}
                value={value.cwd ?? ''}
                onChange={(e) => onChange({ cwd: e.target.value })}
              />
              <button type="button" className="btn !h-9 shrink-0" onClick={pickFolder}>
                <FolderOpen size={14} /> Browse…
              </button>
            </div>
          </div>
        </div>
      )}
      {open && web && (
        <div className="flex flex-col gap-2.5 rounded-xl bg-white/[0.03] p-3">
          <label className="flex items-center gap-3">
            <span className="w-[72px] shrink-0 text-[12px] text-ink-faint">Open in</span>
            <select
              className="input h-9 min-w-0 flex-1 py-0"
              value={missing ? '' : (value.browser ?? '')}
              onChange={(e) =>
                onChange({ browser: e.target.value || undefined })
              }
            >
              <option value="">
                {usual ? `Usual browser (${usual.name})` : 'Usual browser (Windows’ default)'}
              </option>
              {(browsers ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          {missing && (
            <span className="text-[11.5px] text-[#ffb27a]">
              The browser picked before isn’t installed anymore; it opens in your usual one.
            </span>
          )}
          <label
            className={`flex items-center gap-2 text-[12.5px] ${canApp ? 'text-ink-dim' : 'text-ink-faint opacity-60'}`}
            title={
              canApp
                ? 'Its own window without tabs or an address bar'
                : 'Chrome, Edge, Brave and Vivaldi can open a site as an app window'
            }
          >
            <input
              type="checkbox"
              disabled={!canApp}
              checked={!!value.appWindow && canApp}
              onChange={(e) => onChange({ appWindow: e.target.checked || undefined })}
            />
            As an app window
          </label>
        </div>
      )}
    </div>
  )
}
