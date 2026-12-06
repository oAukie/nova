// A card at the top of the board, once per update (lib/whatsNew.ts). ✕ or "Got it" marks the version as seen.
import { motion } from 'motion/react'
import { Sparkles, X } from 'lucide-react'
import type { WhatsNew } from '../lib/whatsNew'

export function WhatsNewCard({
  notes,
  onTry,
  onDismiss
}: {
  notes: WhatsNew
  onTry: (query: string) => void
  onDismiss: () => void
}): React.JSX.Element {
  return (
    <motion.section
      layout="position"
      className="whats-new mb-7"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
      transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <div className="flex items-start gap-3.5">
        <span className="whats-new-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl">
          <Sparkles size={19} strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[15px] font-semibold text-ink">{notes.title}</h2>
          <ul className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed text-ink-dim">
            {notes.points.map((p) => (
              <li key={p} className="flex gap-2">
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-[var(--accent-2)]" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center gap-2">
            <button className="btn btn-primary" onClick={onDismiss}>
              Got it
            </button>
            {notes.tryThis && (
              <button className="btn" onClick={() => onTry(notes.tryThis!)}>
                Try “{notes.tryThis}”
              </button>
            )}
          </div>
        </div>
        <button className="icon-btn -mr-1 -mt-1" aria-label="Close" onClick={onDismiss}>
          <X size={15} />
        </button>
      </div>
    </motion.section>
  )
}
