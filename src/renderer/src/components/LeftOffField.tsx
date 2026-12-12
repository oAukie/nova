// "Where you left off" (2.5): one line per game, shown on the game page and the in-game panel (3.0).
import { useState } from 'react'
import { X } from 'lucide-react'
import { LEFT_OFF_MAX, type GameMeta } from '@shared/types'
import { formatAgo } from '../state/board'

/** "Where you left off": one line, saved on Enter / blur, Esc puts the old text back, ✕ clears it. */
export function LeftOffField({
  gameKey,
  leftOff,
  at,
  onSave
}: {
  gameKey: string
  leftOff: GameMeta['leftOff']
  at: number
  onSave: (key: string, text: string | null) => void
}): React.JSX.Element {
  const [text, setText] = useState(leftOff?.text ?? '')
  const [was, setWas] = useState({ key: gameKey, text: leftOff?.text })
  // The saved line changed elsewhere (the recap card), or it's another game now (the in-game panel follows the game
  // in front, 3.1): start from that game's line, so unsaved text never lands on the wrong game.
  if (leftOff?.text !== was.text || gameKey !== was.key) {
    setWas({ key: gameKey, text: leftOff?.text })
    setText(leftOff?.text ?? '')
  }
  const save = (): void => {
    const t = text.trim()
    if (t !== (leftOff?.text ?? '')) onSave(gameKey, t || null)
  }
  return (
    <section className="mt-4">
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="gp-h">Where you left off</h3>
        {leftOff && at > 0 && (
          <span className="text-[11.5px] text-ink-faint">{formatAgo(leftOff.at, at)}</span>
        )}
      </div>
      <div className="recap-leftoff !mt-0 !max-w-none">
        <input
          value={text}
          maxLength={LEFT_OFF_MAX}
          placeholder="A note for next time, e.g. at the castle, need 3 more keys"
          spellCheck={false}
          aria-label="Where you left off"
          data-keycapture={text !== (leftOff?.text ?? '') ? 'true' : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === 'Escape' && text !== (leftOff?.text ?? '')) {
              // First Esc puts the saved line back; a second one closes the page as usual.
              e.preventDefault()
              e.stopPropagation()
              setText(leftOff?.text ?? '')
            }
          }}
        />
        {leftOff && (
          <button
            className="icon-btn absolute right-1 !h-6 !w-6"
            title="Clear"
            aria-label="Clear where you left off"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setText('')
              onSave(gameKey, null)
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
    </section>
  )
}
