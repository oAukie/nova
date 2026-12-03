import { AnimatePresence, motion } from 'motion/react'
import { RotateCw } from 'lucide-react'
import { NovaLogo } from './TitleBar'

/**
 * "Nova x.y.z is ready": stays in the corner until the user picks Restart now or Later (then the title bar keeps a
 * small "Update ready" button). It's separate from the toast, so other messages can't push it away.
 */
export function UpdateNotice({
  version,
  open,
  onRestart,
  onLater
}: {
  version: string
  open: boolean
  onRestart: () => void
  onLater: () => void
}): React.JSX.Element {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="update-notice"
          role="alertdialog"
          aria-labelledby="update-notice-title"
          initial={{ opacity: 0, y: 18, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 18, scale: 0.97 }}
          transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
          className="glass update-notice fixed bottom-6 right-6 z-50 w-[360px] max-w-[calc(100vw-48px)] rounded-2xl p-4"
        >
          <div className="flex gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.07]">
              <NovaLogo size={22} glow />
            </span>
            <div className="min-w-0">
              <div id="update-notice-title" className="text-[14px] font-semibold text-ink">
                Nova {version} is ready
              </div>
              <div className="mt-0.5 text-[12.5px] leading-snug text-ink-faint">
                Restart Nova to finish updating. It takes a few seconds and keeps your layout. If you wait, it
                installs the next time you close Nova.
              </div>
            </div>
          </div>
          <div className="mt-3.5 flex justify-end gap-2">
            <button className="btn h-8" onClick={onLater}>
              Later
            </button>
            <button className="btn btn-primary h-8" onClick={onRestart}>
              <RotateCw size={14} /> Restart now
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
