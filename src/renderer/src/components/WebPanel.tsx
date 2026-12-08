// Web panels (3.0): a website live inside the board. This file has the "Web panel…" dialog (name + address); the
// panel itself is a <webview> in its own locked-down session (main/webpanels.ts sets the rules).
import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Globe, RotateCw } from 'lucide-react'
import { Modal } from './Modal'
import { cleanWebUrl, WEB_NAME_MAX } from '@shared/layout'

export function WebPanelDialog({
  open,
  onClose,
  onAdd
}: {
  open: boolean
  onClose: () => void
  onAdd: (name: string, url: string) => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const url = cleanWebUrl(address)
  const problem = !address.trim() ? 'Type the site’s address' : url ? null : 'That isn’t a web address'
  const add = (): void => {
    if (!url) return
    let host = url
    try {
      host = new URL(url).hostname.replace(/^www\./, '')
    } catch {
      /* keep the address */
    }
    onAdd(name.trim().slice(0, WEB_NAME_MAX) || host, url)
    setName('')
    setAddress('')
  }
  return (
    <Modal
      open={open}
      title="Add a web panel"
      onClose={onClose}
      width={460}
      footer={
        <>
          {problem && address.trim() && <span className="mr-auto text-[12px] text-ink-faint">{problem}</span>}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!!problem} onClick={add}>
            Add
          </button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
        // Two fields and no submit button inside the form: Enter doesn't submit by itself.
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          add()
        }}
      >
        <p className="flex gap-2 text-[12.5px] leading-snug text-ink-dim">
          <Globe size={15} className="mt-0.5 shrink-0 text-accent" />
          A website shown live inside Nova, like a Twitch chat, a game wiki or a map. It loads like it would in a
          browser; links that open new windows go to your browser.
        </p>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-ink-dim">Address</span>
          <input
            className="input"
            autoFocus
            placeholder="e.g. wiki.example.com"
            value={address}
            maxLength={2048}
            onChange={(e) => setAddress(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-ink-dim">Name (optional)</span>
          <input
            className="input"
            placeholder="The site’s name"
            value={name}
            maxLength={WEB_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      </form>
    </Modal>
  )
}

/** Panel heights by size. */
const HEIGHTS = { s: 240, m: 420, l: 640 } as const
/** A panel sleeps (its page is unloaded, freeing its process) after Nova has been hidden this long. */
const SLEEP_MS = 5 * 60_000
const SLEEP_FAST_MS = 10_000

/** The bits of Electron's <webview> element this uses (the renderer has no Electron types). */
type Webview = HTMLWebViewElement & { reload(): void }
type FailEvent = Event & { errorCode: number; isMainFrame: boolean }
type NavEvent = Event & { url: string }

/**
 * A web panel on the board: header (name, address, reload, open in browser) over a <webview>. Main decides what the
 * webview may do (main/webpanels.ts). It only exists while its page is shown, and sleeps while Nova is hidden.
 */
export function WebPanelBlock({
  name,
  url,
  size = 'm'
}: {
  name: string
  url: string
  size?: 's' | 'm' | 'l'
}): React.JSX.Element {
  const ref = useRef<HTMLWebViewElement | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [asleep, setAsleep] = useState(false)
  const [current, setCurrent] = useState(url)
  const [was, setWas] = useState(url)
  if (was !== url) {
    // The address was edited: start over there.
    setWas(url)
    setCurrent(url)
    setFailed(false)
    setLoading(true)
  }

  // Sleep while Nova is hidden for a while (minimized, in the tray, covered); wake when it's back.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let fast = false
    window.api
      .getAppInfo()
      .then((i) => {
        fast = !!i.fastEvents
      })
      .catch(() => {})
    const onVis = (): void => {
      clearTimeout(timer)
      if (document.visibilityState === 'hidden') timer = setTimeout(() => setAsleep(true), fast ? SLEEP_FAST_MS : SLEEP_MS)
      else setAsleep(false)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  useEffect(() => {
    const view = ref.current
    if (!view || asleep) return
    const start = (): void => {
      setLoading(true)
      setFailed(false)
    }
    const stop = (): void => setLoading(false)
    const fail = (ev: Event): void => {
      const e = ev as FailEvent
      // -3 = cancelled (a newer navigation took over); only the main frame counts.
      if (e.errorCode !== -3 && e.isMainFrame) setFailed(true)
    }
    const nav = (e: Event): void => setCurrent((e as NavEvent).url)
    view.addEventListener('did-start-loading', start)
    view.addEventListener('did-stop-loading', stop)
    view.addEventListener('did-fail-load', fail)
    view.addEventListener('did-navigate', nav)
    view.addEventListener('did-navigate-in-page', nav)
    return () => {
      view.removeEventListener('did-start-loading', start)
      view.removeEventListener('did-stop-loading', stop)
      view.removeEventListener('did-fail-load', fail)
      view.removeEventListener('did-navigate', nav)
      view.removeEventListener('did-navigate-in-page', nav)
    }
  }, [asleep, url])

  let host = current
  try {
    host = new URL(current).hostname.replace(/^www\./, '')
  } catch {
    /* keep the address */
  }
  const reload = (): void => {
    setFailed(false)
    try {
      ;(ref.current as Webview | null)?.reload()
    } catch {
      /* not attached yet */
    }
  }

  return (
    <section className="web-panel glass spot rounded-2xl" data-web-panel={host}>
      <header className="web-panel-head">
        <Globe size={13} className="shrink-0 text-ink-faint" />
        <span className="truncate text-[12.5px] font-medium text-ink-dim">{name}</span>
        <span className="truncate text-[11.5px] text-ink-faint">{host}</span>
        <span className="flex-1" />
        <button className="icon-btn !h-7 !w-7" title="Reload" aria-label="Reload" onClick={reload}>
          <RotateCw size={13} className={loading && !asleep ? 'animate-spin' : ''} />
        </button>
        <button
          className="icon-btn !h-7 !w-7"
          title="Open in your browser"
          aria-label="Open in your browser"
          onClick={() => void window.api.openWebPanel(current).catch(() => false)}
        >
          <ExternalLink size={13} />
        </button>
      </header>
      <div className="web-panel-body" style={{ height: HEIGHTS[size] }}>
        {asleep ? (
          <div className="web-panel-note">Asleep while Nova was hidden…</div>
        ) : (
          // eslint-disable-next-line react/no-unknown-property -- main forces this partition anyway
          <webview ref={ref} key={url} src={url} partition="persist:nova-web" className="web-panel-view" />
        )}
        {failed && !asleep && (
          <div className="web-panel-note">
            Couldn’t load {host}.
            <button className="btn !h-8 text-[12.5px]" onClick={reload}>
              Try again
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
