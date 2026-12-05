// Monday-first weekday toggles (M T W T F S S), used by profile schedules and game events. Days are 0 (Sunday) to 6.
const WEEK = [
  { day: 1, label: 'M', name: 'Monday' },
  { day: 2, label: 'T', name: 'Tuesday' },
  { day: 3, label: 'W', name: 'Wednesday' },
  { day: 4, label: 'T', name: 'Thursday' },
  { day: 5, label: 'F', name: 'Friday' },
  { day: 6, label: 'S', name: 'Saturday' },
  { day: 0, label: 'S', name: 'Sunday' }
]

export function DayChips({
  days,
  onChange
}: {
  days: number[]
  onChange: (days: number[]) => void
}): React.JSX.Element {
  return (
    <div className="flex gap-1">
      {WEEK.map((d) => {
        const picked = days.includes(d.day)
        return (
          <button
            key={d.day}
            type="button"
            className={`chip !h-7 !w-7 justify-center !px-0 ${picked ? 'chip-on' : ''}`}
            aria-pressed={picked}
            title={d.name}
            onClick={() =>
              onChange(picked ? days.filter((x) => x !== d.day) : [...days, d.day].sort())
            }
          >
            {d.label}
          </button>
        )
      })}
    </div>
  )
}
