'use client'

import type { ReactNode } from 'react'
import { RotateCcw, Store, Truck } from 'lucide-react'
import ItemList from '../../components/ItemList'
import { statusClass } from '../../lib/status'
import { orderPaymentState, paymentStateLabel } from '../orders/format'
import { addressLabel, customerLabel } from './cardParts'
import { fmtClock } from './stopProgress'
import { dayHeading, shortDate } from './stopDays'
import { stopStatusText } from './stopLabels'
import { isLate, reasonLabel, type StopAttempt } from './stopStatus'
import { hasAddress, type Deliv } from './types'

const BUSINESS_TZ = 'America/New_York'

/** PICKUP in purple, or a small grey Delivery / In-store pickup tag. */
export function KindTag({ d }: { d: Deliv }) {
  if (!d.requires_driver) {
    return <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500"><Store size={13} /> In-store pickup</span>
  }
  if (d.leg_type === 'pickup') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-purple-100 px-1.5 py-0.5 text-xs font-semibold tracking-wide text-purple-700">
        <RotateCcw size={13} /> PICKUP
      </span>
    )
  }
  return <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500"><Truck size={13} /> Delivery</span>
}

/** The big time and the date under it, top right of the card. */
export function StopWhen({ d, today }: { d: Deliv; today: string }) {
  const pickup = d.leg_type === 'pickup' && d.requires_driver
  return (
    <>
      {d.window_start && (
        <div className={`text-xl font-semibold leading-tight tabular-nums ${pickup ? 'text-purple-700' : 'text-slate-900'}`}>{fmtClock(d.window_start)}</div>
      )}
      <div className="text-xs text-slate-500">{dayHeading(d.scheduled_date, today)}</div>
    </>
  )
}

function missedText(missed: StopAttempt): string {
  const when = new Date(missed.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: BUSINESS_TZ })
  return `Missed ${when}: ${reasonLabel(missed.reason)}${missed.note ? ` (“${missed.note}”)` : ''}`
}

function Payment({ d }: { d: Deliv }) {
  if (!d.order) return null
  const state = orderPaymentState(d.order.payment_status, d.order.payment_preference)
  return <span className={state === 'not_paid' ? 'font-medium text-amber-700' : ''}>{paymentStateLabel(state)}</span>
}

function Meta({ d, today }: { d: Deliv; today: string }) {
  const driverName = d.driver ? `${d.driver.first_name} ${d.driver.last_name}`.trim() : null
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusClass(d.status)}`}>{stopStatusText(d)}</span>
      {isLate(d, today) && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Late · was {shortDate(d.scheduled_date!)}</span>}
      {d.requires_driver && <span>{driverName ?? 'No driver'}</span>}
      {d.leg_type === 'delivery' && <Payment d={d} />}
    </div>
  )
}

/** Left column: who, where, what, and where the stop stands. */
export function StopDetails({ d, today, missed }: { d: Deliv; today: string; missed: StopAttempt | null }) {
  const isStorePickup = d.leg_type === 'pickup' && !d.requires_driver
  return (
    <div className="min-w-0 col-start-1 row-start-1">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-medium text-slate-900">{customerLabel(d)}</span>
        <span className="text-xs text-slate-400">#{d.order?.order_no}</span>
      </div>
      {isStorePickup ? null : hasAddress(d) ? (
        <div className="mt-0.5 text-sm text-slate-500">{addressLabel(d)}</div>
      ) : (
        <div className="mt-0.5 text-sm font-medium text-amber-700">No address on file. Add one below before dispatch.</div>
      )}
      <ItemList items={d.order?.rental_line_items ?? []} className="mt-1.5" />
      <Meta d={d} today={today} />
      {missed && <div className="mt-1 text-sm font-medium text-amber-800">{missedText(missed)}</div>}
    </div>
  )
}

/** Right column: kind tag, big time, date, then the card's actions. */
export function StopSide({ d, today, children }: { d: Deliv; today: string; children: ReactNode }) {
  return (
    <div className="col-start-2 row-start-1 flex flex-col items-end gap-1 text-right xl:col-start-3">
      <KindTag d={d} />
      <StopWhen d={d} today={today} />
      {children}
    </div>
  )
}
