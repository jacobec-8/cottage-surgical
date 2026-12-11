'use client'

import { ArrowDownNarrowWide } from 'lucide-react'
import { filterChipClass, StaffDateChips } from './DateChips'
import type { DateRange } from './dateFilter'

export type StopKind = 'all' | 'delivery' | 'pickup'

const KINDS: readonly StopKind[] = ['all', 'delivery', 'pickup']
const KIND_LABELS: Record<StopKind, string> = { all: 'All', delivery: 'Deliveries', pickup: 'Pickups' }

type Props = {
  /** Open stops only: the date filter and the sort note. */
  active: boolean
  range: DateRange
  onRange: (range: DateRange) => void
  kind: StopKind
  onKind: (kind: StopKind) => void
}

/** Staff board: Date and Type chips, and how the list is sorted. */
export default function BoardFilters({ active, range, onRange, kind, onKind }: Props) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
      {active && <StaffDateChips value={range} onChange={onRange} />}
      <div role="group" aria-label="Type" className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-500">Type</span>
        {KINDS.map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => onKind(k)} className={filterChipClass(kind === k)}>
            {KIND_LABELS[k]}
          </button>
        ))}
      </div>
      {active && (
        <span className="inline-flex items-center gap-1 text-xs text-slate-500 sm:ml-auto">
          <ArrowDownNarrowWide size={14} /> Earliest first
        </span>
      )}
    </div>
  )
}
