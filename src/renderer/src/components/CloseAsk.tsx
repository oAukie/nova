// Asked once (2.3), the first time the window's close button is pressed while Nova has work to do in the background
// (reminders, events, the game-time reminder, the gaming profile, a schedule, a running focus timer). Closing would
// quit Nova and quietly stop all of that; keeping it in the tray doesn't. Either answer is remembered and can be
// changed later in Settings → Behavior.
import { BellRing } from 'lucide-react'
import { Modal } from './Modal'

export function CloseAskDialog({
  open,
  onChoose,
  onCancel
}: {
  open: boolean
  onChoose: (choice: 'tray' | 'quit') => void
  onCancel: () => void
}): React.JSX.Element {
  return (
    <Modal
      open={open}
      title="Keep Nova running in the tray?"
      onClose={onCancel}
      width={460}
      footer={
        <>
          <button className="btn" onClick={() => onChoose('quit')}>
            Quit Nova
          </button>
          <button className="btn btn-primary" autoFocus onClick={() => onChoose('tray')}>
            Keep in the tray
          </button>
        </>
      }
    >
      <div className="flex gap-3.5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-[var(--accent-2)]">
          <BellRing size={19} strokeWidth={1.8} />
        </span>
        <div className="space-y-2 text-[13.5px] leading-relaxed text-ink-dim">
          <p>
            Reminders, game events and the gaming profile only work while Nova is running. If it quits, they won’t go
            off until you open it again.
          </p>
          <p>
            In the tray, Nova stays out of the way (its icon sits by the clock) and your shortcuts keep working. You can
            change this any time in Settings → Behavior.
          </p>
        </div>
      </div>
    </Modal>
  )
}
