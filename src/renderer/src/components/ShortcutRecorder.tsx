// The Edit dialog's "Shortcut" field (2.3): click, press the keys, done. Checks Nova's own shortcuts, the other
// tiles, and (through main) whether another app already holds it.
import { useState } from 'react'
import { Keyboard, X } from 'lucide-react'
import { hotkeyLabel } from '@shared/settings'
import { acceleratorOf, conflictOf, type ShortcutScope } from '../lib/shortcuts'

export function ShortcutRecorder({
  value,
  itemId,
  scope,
  onChange
}: {
  value?: string
  itemId: string
  scope: ShortcutScope
  onChange: (accel: string | undefined) => void
}): React.JSX.Element {
  const [recording, setRecording] = useState(false)
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (!recording) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') {
      setRecording(false)
      setNote(null)
      return
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey) {
      setRecording(false)
      setNote(null)
      onChange(undefined)
      return
    }
    const accel = acceleratorOf(e.nativeEvent)
    if (accel === null) return // just modifiers so far
    if (accel === 'invalid') {
      setNote({ text: 'Use Ctrl or Alt with a letter, a number or F1–F12.', error: true })
      return
    }
    const clash = conflictOf(accel, itemId, scope)
    if (clash) {
      setNote({ text: `${hotkeyLabel(accel)} is ${clash}.`, error: true })
      return
    }
    setRecording(false)
    setNote({ text: 'Checking…', error: false })
    window.api
      .testHotkey(accel)
      .then((r) => {
        if (r === 'ok') {
          onChange(accel)
          setNote(null)
        } else
          setNote({
            text:
              r === 'taken'
                ? `Another app already uses ${hotkeyLabel(accel)}. Try a different one.`
                : 'That shortcut can’t be used.',
            error: true
          })
      })
      .catch(() => setNote({ text: 'Couldn’t check that shortcut.', error: true }))
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] text-ink-faint">Shortcut</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={`input flex flex-1 items-center gap-2 text-left ${recording ? 'border-accent/70' : ''}`}
          data-keycapture={recording}
          onClick={() => {
            setRecording(true)
            setNote(null)
          }}
          onBlur={() => setRecording(false)}
          onKeyDown={onKeyDown}
        >
          <Keyboard size={14} className="shrink-0 text-ink-faint" />
          {recording ? (
            <span className="text-accent">Press the keys… (Esc to cancel)</span>
          ) : value ? (
            <span className="text-ink">{hotkeyLabel(value)}</span>
          ) : (
            <span className="text-ink-faint">None. Click to set one</span>
          )}
        </button>
        {value && !recording && (
          <button
            type="button"
            className="icon-btn"
            title="Remove the shortcut"
            aria-label="Remove the shortcut"
            onClick={() => onChange(undefined)}
          >
            <X size={14} />
          </button>
        )}
      </div>
      {note ? (
        <span className={`text-[11.5px] ${note.error ? 'text-[#ff9b8f]' : 'text-ink-faint'}`}>{note.text}</span>
      ) : (
        <span className="text-[11.5px] text-ink-faint">Opens this from anywhere, even while Nova is in the tray.</span>
      )}
    </div>
  )
}
