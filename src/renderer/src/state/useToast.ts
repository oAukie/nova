import { useCallback, useRef, useState } from 'react'

export interface ToastData {
  message: string
  tone?: 'info' | 'success' | 'error'
  action?: { label: string; run: () => void }
}

/** One toast at a time; toasts with an action (e.g. Undo) stay up longer. */
export function useToast(): { toast: ToastData | null; show: (t: ToastData, ms?: number) => void; hide: () => void } {
  const [toast, setToast] = useState<ToastData | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const hide = useCallback(() => setToast(null), [])
  const show = useCallback((t: ToastData, ms = 2600) => {
    setToast(t)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), t.action ? Math.max(ms, 5000) : ms)
  }, [])
  return { toast, show, hide }
}
