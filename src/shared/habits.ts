// Launch habits (2.5), pure: when in the week each tile gets opened. 42 slots = 7 days (Monday first) × six 4-hour
// blocks. Every launch fades the tile's older counts a little (× HABIT_DECAY), so a habit you dropped fades out.
// A tile is "usual" now when this exact slot holds most of its launches ("on Friday evenings"), or else when this
// time of day does across the week ("in the evening"). Main counts (src/main/habits.ts); "Jump back in" boosts.

export const SLOTS = 42
export const HABIT_DECAY = 0.97

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
/** Per 4-hour block: "on Friday ___" and "___" on its own. */
const BLOCKS: [string, string][] = [
  ['late nights', 'late at night'],
  ['early mornings', 'early in the morning'],
  ['mornings', 'in the morning'],
  ['afternoons', 'in the afternoon'],
  ['evenings', 'in the evening'],
  ['nights', 'at night']
]

/** The slot a moment falls in (local time). */
export function slotOf(ms: number): number {
  const d = new Date(ms)
  return ((d.getDay() + 6) % 7) * 6 + Math.floor(d.getHours() / 4)
}

/** Counts after one more launch in `slot` (older counts fade first). */
export function addLaunch(counts: readonly number[] | undefined, slot: number): number[] {
  const base = counts && counts.length === SLOTS ? counts : new Array<number>(SLOTS).fill(0)
  const next = base.map((v) => (Number.isFinite(v) && v > 0 ? v * HABIT_DECAY : 0))
  next[slot] += 1
  return next.map((v) => Math.round(v * 1000) / 1000)
}

export interface Habit {
  /** 0–1: how strongly this tile belongs to right now ("Jump back in" multiplies its score by 1 + 2·boost). */
  boost: number
  /** "on Friday evenings" / "in the evening": completes "You often open this …". */
  label: string
}

const sum = (xs: readonly number[]): number => xs.reduce((n, v) => n + v, 0)

/** Is this tile usual in `slot`? null when it isn't (or there are too few launches to tell). */
export function habitFor(counts: readonly number[] | undefined, slot: number): Habit | null {
  if (!counts || counts.length !== SLOTS) return null
  // 2.5 ≈ three recent launches (older ones count a little less each time).
  const total = sum(counts)
  if (total < 2.5) return null
  const exact = counts[slot]
  const day = Math.floor(slot / 6)
  const block = slot % 6
  if (exact >= 2.5 && exact / total >= 0.4)
    return { boost: Math.min(1, exact / total), label: `on ${DAYS[day]} ${BLOCKS[block][0]}` }
  const sameTime = sum(DAYS.map((_, d) => counts[d * 6 + block]))
  if (sameTime >= 2.5 && sameTime / total >= 0.5)
    return { boost: Math.min(1, sameTime / total) * 0.75, label: BLOCKS[block][1] }
  return null
}

/** The usual tiles for `slot` out of everyone's counts. */
export function habitsFor(all: Record<string, readonly number[]>, slot: number): Record<string, Habit> {
  const out: Record<string, Habit> = {}
  for (const [id, counts] of Object.entries(all)) {
    const h = habitFor(counts, slot)
    if (h) out[id] = h
  }
  return out
}
