'use client'

import { DATE_RANGES, type DateRange } from './dateFilter'

const STAFF_LABELS: Record<DateRange, string> = { today: 'Today', week: 'This week', all: 'All dates' }
const DRIVER_LABELS: Record<DateRange, string> = { today: 'Today', week: 'This week', all: 'All' }

type Props = { value: DateRange; onChange: (range: DateRange) => void }

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${on ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`

/** Staff board: Today / This week / All dates chips, beside the Type chips. */
export function StaffDateChips({ value, onChange }: Props) {
  return (
    <div role="group" aria-label="Date" className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-slate-500">Date</span>
      {DATE_RANGES.map((range) => (
        <button key={range} type="button" aria-pressed={value === range} onClick={() => onChange(range)} className={chip(value === range)}>
          {STAFF_LABELS[range]}
        </button>
      ))}
    </div>
  )
}

/** Driver's phone: one full-width Today / This week / All switch. */
export function DriverDateSwitch({ value, onChange }: Props) {
  return (
    <div role="group" aria-label="Date" className="mb-4 grid w-full grid-cols-3 rounded-xl border border-slate-200 bg-white p-1 sm:inline-grid sm:w-auto">
      {DATE_RANGES.map((range) => (
        <button key={range} type="button" aria-pressed={value === range} onClick={() => onChange(range)}
          className={`min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${value === range ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
          {DRIVER_LABELS[range]}
        </button>
      ))}
    </div>
  )
}

export { chip as filterChipClass }
