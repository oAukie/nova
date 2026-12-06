import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { X } from 'lucide-react'

interface ModalProps {
  open: boolean
  title: string
  onClose: () => void
  width?: number
  children: React.ReactNode
  footer?: React.ReactNode
}

/** Glass dialog centered over a dimmed backdrop. Esc or a backdrop click closes it. */
export function Modal({ open, title, onClose, width = 560, children, footer }: ModalProps): React.JSX.Element {
  // While the backdrop fades out it must not swallow clicks meant for the app underneath. Reopened before the fade
  // ends, the same element comes back, so it has to take clicks again.
  const backdrop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (backdrop.current) backdrop.current.style.pointerEvents = open ? '' : 'none'
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      // A field that is recording a shortcut uses Esc itself (to cancel).
      const capturing = (e.target as HTMLElement | null)?.closest?.('[data-keycapture="true"]')
      if (e.key === 'Escape' && !capturing) {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={backdrop}
          className="fixed inset-0 z-40 grid place-items-center bg-black/45 p-8"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-label={title}
            className="modal flex max-h-full flex-col rounded-2xl"
            style={{ width, maxWidth: '100%' }}
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="flex shrink-0 items-center justify-between px-5 pb-2 pt-4">
              <h2 className="font-display text-[17px] font-semibold">{title}</h2>
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1 px-5 pb-4">{children}</div>
            {footer && (
              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/[0.07] px-5 py-3.5">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

interface ConfirmProps {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
}

export function ConfirmDialog({ open, title, message, confirmLabel, onConfirm, onClose }: ConfirmProps): React.JSX.Element {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      width={420}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-danger"
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-[13.5px] leading-relaxed text-ink-dim">{message}</p>
    </Modal>
  )
}
