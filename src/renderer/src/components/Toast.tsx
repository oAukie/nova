import { AnimatePresence, motion } from 'motion/react'
import { AlertCircle, Check, Info } from 'lucide-react'
import type { ToastData } from '../state/useToast'

const toneIcon = { info: Info, success: Check, error: AlertCircle }
const toneColor = { info: 'text-accent', success: 'text-accent-2', error: 'text-[#ff7a85]' }

export function Toast({ toast, onHide }: { toast: ToastData | null; onHide: () => void }): React.JSX.Element {
  const tone = toast?.tone ?? 'info'
  const Icon = toneIcon[tone]
  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.message}
          role="status"
          initial={{ opacity: 0, y: 16, x: '-50%' }}
          animate={{ opacity: 1, y: 0, x: '-50%' }}
          exit={{ opacity: 0, y: 16, x: '-50%' }}
          className="glass fixed bottom-6 left-1/2 z-50 flex max-w-[640px] items-center gap-2.5 rounded-xl bg-[#14172a]/85 px-4 py-2.5 text-[13px] backdrop-blur-xl"
        >
          <Icon size={15} className={`shrink-0 ${toneColor[tone]}`} />
          <span className="min-w-0">{toast.message}</span>
          {toast.action && (
            <button
              className="ml-2 shrink-0 rounded-md px-2 py-0.5 font-semibold text-accent hover:bg-white/[0.08]"
              onClick={() => {
                toast.action?.run()
                onHide()
              }}
            >
              {toast.action.label}
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
