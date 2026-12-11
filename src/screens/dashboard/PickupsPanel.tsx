'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { TONE_PILL } from '../../lib/status'
import { businessToday } from '../delivery/stopStatus'
import { ACTIVE_RENTAL_STATUSES } from './outWithCustomers'
import {
  OPEN_PICKUP_STATUSES, pickupRows, weekRange, type EndingRental, type PickupRange, type PickupRow, type PickupStop,
} from './pickups'

const SELECT =
  'id,status,requires_driver,scheduled_date,window_start,window_label,address_line1,' +
  'driver:drivers!deliveries_driver_id_fkey(first_name,last_name),' +
  'order:rental_orders(id,order_no,payment_status,address_line1,customer:customers(full_name),' +
  'rental_line_items(quantity,equipment:equipment_items(name)))'

const ENDING_SELECT =
  'id,order_no,end_date,address_line1,customer:customers(full_name),' +
  'rental_line_items(quantity,equipment:equipment_items(name)),deliveries(leg_type,requires_driver,status)'

const RANGES: readonly { key: PickupRange; label: string; empty: string }[] = [
  { key: 'today', label: 'Today', empty: 'No pickups today.' },
  { key: 'week', label: 'This week', empty: 'No pickups this week.' },
]

/**
 * At the chosen location, up to the end of this week (late ones included): open pickup
 * stops, dated or not, and rentals out with the customer that end by then.
 */
function usePickups(locationId: string | null, weekEnd: string) {
  return useQuery({
    queryKey: ['dashboard', 'pickups', locationId, weekEnd],
    refetchInterval: 30_000, // fallback behind app realtime
    queryFn: async () => {
      let stops = supabase
        .from('deliveries')
        .select(SELECT)
        .eq('leg_type', 'pickup')
        .in('status', [...OPEN_PICKUP_STATUSES])
        .or(`scheduled_date.is.null,scheduled_date.lte.${weekEnd}`)
      let endings = supabase
        .from('rental_orders')
        .select(ENDING_SELECT)
        .eq('order_type', 'rental')
        .in('status', [...ACTIVE_RENTAL_STATUSES])
        .lte('end_date', weekEnd)
      if (locationId) { stops = stops.eq('location_id', locationId); endings = endings.eq('location_id', locationId) }
      const [s, e] = await Promise.all([stops, endings])
      if (s.error) throw s.error
      if (e.error) throw e.error
      return { stops: (s.data ?? []) as unknown as PickupStop[], endings: (e.data ?? []) as unknown as EndingRental[] }
    },
  })
}

/** Today's pickups at the top of the dashboard, with a switch to the whole week. Rows open the order. */
export default function PickupsPanel({ locationId, onOpen }: { locationId: string | null; onOpen: (orderId: string) => void }) {
  const [range, setRange] = useState<PickupRange>('today')
  const today = businessToday()
  const pickups = usePickups(locationId, weekRange(today).end)
  const rows = pickups.data ? pickupRows(pickups.data.stops, range, today, pickups.data.endings) : []
  const empty = RANGES.find((r) => r.key === range)?.empty

  return (
    <section aria-labelledby="pickups-heading" className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
        <h2 id="pickups-heading" className="text-sm font-semibold text-slate-900">Pickups</h2>
        <div role="group" aria-label="Pickups date range" className="inline-flex gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5">
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}
              className={`rounded-md px-3 py-1 text-xs font-semibold ${range === r.key ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      {pickups.isLoading && <p className="px-4 py-3 text-sm text-slate-500">Loading…</p>}
      {pickups.error && <p role="alert" className="px-4 py-3 text-sm text-red-600">Couldn’t load pickups. Please refresh.</p>}
      {pickups.data && rows.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">{empty}</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {rows.map((row) => <PickupItem key={row.id} row={row} onOpen={() => onOpen(row.orderId)} />)}
        </ul>
      )}
    </section>
  )
}

function PickupItem({ row, onOpen }: { row: PickupRow; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} aria-label={`Open order #${row.orderNo} for ${row.name}`}
        className="grid w-full grid-cols-[5.5rem_1fr] items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left hover:bg-slate-50 sm:grid-cols-[6rem_1fr_auto]">
        <span className={`font-bold tabular-nums ${row.late ? 'text-red-700' : 'text-slate-900'}`}>
          {row.time}
          {row.day && <small className={`block text-xs font-medium ${row.late ? 'text-red-700' : 'text-slate-500'}`}>{row.day}</small>}
        </span>
        <span className="min-w-0">
          <span className="font-semibold text-slate-900">{row.name}</span>{' '}
          <span className="font-mono text-xs text-slate-500">#{row.orderNo}</span>
          <span className="block truncate text-sm text-slate-500">{row.detail}</span>
        </span>
        <span className={`col-start-2 justify-self-start rounded-full px-2 py-0.5 text-xs font-semibold sm:col-start-auto sm:justify-self-end ${TONE_PILL[row.pill.tone]}`}>
          {row.pill.label}
        </span>
      </button>
    </li>
  )
}
