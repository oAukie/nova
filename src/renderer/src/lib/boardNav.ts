// Arrow keys across the board (2.3): keyboard focus moves to the nearest tile in that direction. Every tile, cover
// and "Jump back in" chip carries data-nav; they're real buttons, so Enter / Space opens the focused one.

export type NavDirection = 'left' | 'right' | 'up' | 'down'

export const ARROW_DIRECTIONS: Record<string, NavDirection> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down'
}

function focusEl(el: HTMLElement): void {
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** Moves focus one step. False when there's nothing further that way (e.g. up from the first row). */
export function moveFocus(dir: NavDirection): boolean {
  const all = [...document.querySelectorAll<HTMLElement>('[data-nav]')].filter((el) => el.getClientRects().length > 0)
  if (!all.length) return false
  const cur = document.activeElement instanceof HTMLElement ? document.activeElement : null
  if (!cur || !all.includes(cur)) {
    if (dir === 'up') return false
    focusEl(all[0])
    return true
  }
  const r = cur.getBoundingClientRect()
  const cx = r.left + r.width / 2
  const cy = r.top + r.height / 2
  const sideways = dir === 'left' || dir === 'right'
  let best: HTMLElement | null = null
  let bestScore = Infinity
  for (const el of all) {
    if (el === cur) continue
    const b = el.getBoundingClientRect()
    const dx = b.left + b.width / 2 - cx
    const dy = b.top + b.height / 2 - cy
    const ahead = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy
    if (ahead <= 4) continue
    // Sideways stays on the same row; up/down goes to the next row, nearest column first.
    const across = sideways ? Math.abs(dy) : Math.abs(dx)
    if (sideways && across > r.height / 2) continue
    const score = sideways ? ahead + across * 4 : ahead * 2 + across
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  }
  if (best) focusEl(best)
  return !!best
}
