// Session recap: after you play a library game, a card at the top of your games says how long you played and
// shows the screenshots and clips you took meanwhile, the achievements you unlocked (2.5), and asks where you left
// off (2.5; shown on the cover, spotlight and game page next time). ✕ puts it away for good (main marks it seen).
import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Images, Play, Trophy, X } from 'lucide-react'
import { LEFT_OFF_MAX, type SessionRecap } from '@shared/types'
import { iconUrl } from '../lib/visuals'
import { duration, todayKey, whenShort } from '../lib/time'
import { useClock } from '../state/clock'
import { useLeftOff } from '../state/board'

export function RecapCard({
  onLeftOff
}: {
  onLeftOff: (key: string, text: string | null) => void
}): React.JSX.Element {
  const { hourCycle } = useClock()
  const [recap, setRecap] = useState<SessionRecap | null>(null)
  useEffect(() => {
    const load = (): void => {
      window.api
        .getRecap()
        .then(setRecap)
        .catch(() => {})
    }
    load()
    // A session that just ended, or Nova coming back into view.
    const off = window.api.onActivity(load)
    const onVisible = (): void => {
      if (!document.hidden) load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  // The wide hero art (like the game spotlight), fetched once per session shown.
  const [hero, setHero] = useState<{ key: string; file?: string } | null>(null)
  const key = recap?.session.key
  useEffect(() => {
    if (!key || recap?.hero) return
    window.api
      .gameArt(key)
      .then((a) => setHero({ key, file: a?.hero }))
      .catch(() => {})
  }, [key, recap?.hero])

  // "Where did you leave off?": starts as the line saved last time, per session shown.
  const stored = useLeftOff(key)
  const sessionId = recap?.session.id
  const [draft, setDraft] = useState<{ id?: string; text: string; saved: boolean }>({ text: '', saved: false })
  if (draft.id !== sessionId) setDraft({ id: sessionId, text: stored?.text ?? '', saved: false })

  const saveLeftOff = (): void => {
    if (!key) return
    const text = draft.text.trim()
    if (text === (stored?.text ?? '')) return
    onLeftOff(key, text || null)
    setDraft((d) => ({ ...d, saved: !!text }))
  }

  const dismiss = (): void => {
    if (!recap) return
    saveLeftOff()
    window.api.markSessionsSeen([recap.session.id])
    setRecap(null)
  }

  const s = recap?.session
  const art = recap?.hero ?? (hero?.key === key ? hero?.file : undefined) ?? recap?.cover
  const unlocked = recap?.unlocked ?? []
  return (
    <AnimatePresence>
      {recap && s && (
        <motion.div
          key={s.id}
          className="recap spot"
          initial={{ opacity: 0, y: -8, height: 0, marginBottom: 0 }}
          animate={{ opacity: 1, y: 0, height: 'auto', marginBottom: 16 }}
          exit={{ opacity: 0, y: -8, height: 0, marginBottom: 0 }}
          transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {art && (
            <div className="recap-art" style={{ backgroundImage: `url("${iconUrl(art)}")` }} />
          )}
          <div className="recap-body">
            {recap.cover && (
              <img className="recap-cover" src={iconUrl(recap.cover)} alt="" draggable={false} />
            )}
            <div className="min-w-0 flex-1">
              <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                Session recap · {whenShort(s.start, todayKey(), hourCycle)}
              </div>
              <div className="truncate font-display text-[19px] font-semibold text-ink">
                {s.name}
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-[12.5px] text-ink-dim">
                <span className="tabular-nums">{duration((s.end - s.start) / 1000)} played</span>
                {recap.captureCount > 0 && (
                  <span className="flex items-center gap-1 text-ink-faint">
                    · <Images size={12} /> {recap.captureCount}{' '}
                    {recap.captureCount === 1 ? 'capture' : 'captures'}
                  </span>
                )}
              </div>
              {unlocked.length > 0 && (
                <div
                  className="recap-unlocks"
                  title={unlocked.map((u) => (u.desc ? `${u.name}: ${u.desc}` : u.name)).join('\n')}
                >
                  <Trophy size={12} className="shrink-0 text-[#f5c451]" />
                  <span className="shrink-0 font-medium text-ink">
                    Unlocked {unlocked.length}
                    {recap.progress ? ` · ${recap.progress.done}/${recap.progress.total}` : ''}
                  </span>
                  <span className="truncate text-ink-faint">
                    {unlocked
                      .slice(-3)
                      .reverse()
                      .map((u) => u.name)
                      .join(', ')}
                    {unlocked.length > 3 ? `, +${unlocked.length - 3}` : ''}
                  </span>
                </div>
              )}
              <label className="recap-leftoff no-drag">
                <span className="sr-only">Where did you leave off?</span>
                <input
                  value={draft.text}
                  maxLength={LEFT_OFF_MAX}
                  placeholder="Where did you leave off? e.g. at the castle, need 3 more keys"
                  spellCheck={false}
                  onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value, saved: false }))}
                  onBlur={saveLeftOff}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      e.currentTarget.blur()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setDraft((d) => ({ ...d, text: stored?.text ?? '', saved: false }))
                      // Let the reverted text land before blur saves (it then matches and saves nothing).
                      const el = e.currentTarget
                      requestAnimationFrame(() => el.blur())
                    }
                  }}
                />
                {draft.saved && (
                  <span className="recap-saved">
                    <Check size={12} /> Saved
                  </span>
                )}
              </label>
            </div>
            {recap.captures.length > 0 && (
              <div className="flex shrink-0 gap-1.5">
                {recap.captures.map((c) => (
                  <button
                    key={c.id}
                    className="recap-shot"
                    title={c.name}
                    onClick={() => window.api.openCapture(c.id)}
                  >
                    {c.thumb ? (
                      <img src={iconUrl(c.thumb)} alt="" draggable={false} />
                    ) : (
                      <Images size={16} />
                    )}
                    {c.kind === 'video' && (
                      <span className="capture-video">
                        <Play size={9} fill="currentColor" />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <button className="icon-btn shrink-0 self-start" title="Dismiss" onClick={dismiss}>
              <X size={15} />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
