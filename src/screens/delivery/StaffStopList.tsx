'use client'

import StaffStopCard from './StaffStopCard'
import { groupByDay } from './stopDays'
import type { OpenStop } from './cardParts'
import type { Deliv, DriverOption } from './types'

type Props = { stops: readonly Deliv[]; today: string; drivers: DriverOption[]; onOpen?: OpenStop; selectedOrderId: string | null }

/** Open stops under one heading per day ("Today · Thu, Dec 10", "Fri, Dec 11"); pass them sorted. */
export default function StaffStopList({ stops, today, drivers, onOpen, selectedOrderId }: Props) {
  return (
    <div className="space-y-6">
      {groupByDay(stops, today).map((group) => (
        <section key={group.key} aria-label={group.heading}>
          <h3 className="mb-2 text-sm font-semibold text-slate-700">{group.heading}</h3>
          <div className="space-y-3">
            {group.stops.map((d) => (
              <StaffStopCard key={d.id} d={d} drivers={drivers} onOpen={onOpen} selected={selectedOrderId === d.order?.id} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
