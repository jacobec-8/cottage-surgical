// The Pickups panel at the top of the staff dashboard (owner, 2026-12-10, board item 21):
// today's pickups first, with a switch to the whole week. Late pickups lead, in red.

import type { Tone } from '../../lib/status.ts'
import { isStoreCollection } from '../../lib/legs.ts'
import { isLate } from '../delivery/stopStatus.ts'
import { fmtClock } from '../delivery/stopProgress.ts'
import { itemLabel, type OrderLines } from './itemLabel.ts'

export type PickupRange = 'today' | 'week'

/** Pickup stops still to do: the statuses fetched for the panel. */
export const OPEN_PICKUP_STATUSES = ['pending', 'scheduled', 'en_route'] as const

export type PickupStop = {
  id: string
  status: string
  requires_driver: boolean | null
  scheduled_date: string | null
  window_start: string | null
  window_label: string | null
  address_line1: string | null
  driver: { first_name: string; last_name: string | null } | null
  order: {
    id: string
    order_no: number
    payment_status: string | null
    address_line1: string | null
    customer: { full_name: string | null } | null
    rental_line_items: OrderLines
  } | null
}

export type PickupRow = {
  id: string
  orderId: string
  orderNo: number
  name: string
  time: string
  day: string
  detail: string
  pill: { label: string; tone: Tone }
  late: boolean
}

const DAY_MS = 86_400_000
const DAY_FMT = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
const OPEN: ReadonlySet<string> = new Set(OPEN_PICKUP_STATUSES)

const noon = (iso: string) => new Date(`${iso}T12:00:00Z`)
const addDays = (iso: string, days: number) => new Date(noon(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10)

/** Monday to Sunday of the week holding `today` (YYYY-MM-DD, store date). */
export function weekRange(today: string): { start: string; end: string } {
  const sinceMonday = (noon(today).getUTCDay() + 6) % 7
  const start = addDays(today, -sinceMonday)
  return { start, end: addDays(start, 6) }
}

function inRange(date: string, range: PickupRange, today: string): boolean {
  if (range === 'today') return date === today
  const week = weekRange(today)
  return date >= week.start && date <= week.end
}

function timeLabel(s: PickupStop): string {
  if (s.window_start) return fmtClock(s.window_start)
  return s.window_label || 'No time set'
}

/** The customer collects at the counter: no address, no driver. */
const inStore = (s: PickupStop) => isStoreCollection({ leg_type: 'pickup', requires_driver: s.requires_driver })

function driverName(d: PickupStop['driver']): string {
  return d ? [d.first_name, d.last_name].filter(Boolean).join(' ') : 'No driver yet'
}

function detailLine(s: PickupStop, order: NonNullable<PickupStop['order']>): string {
  const item = itemLabel(order.rental_line_items)
  if (inStore(s)) {
    return order.payment_status === 'paid' ? item : `${item} · Pays at the counter`
  }
  const address = s.address_line1 ?? order.address_line1
  return [item, address, driverName(s.driver)].filter(Boolean).join(' · ')
}

function pillFor(s: PickupStop, late: boolean): PickupRow['pill'] {
  if (late) return { label: 'Pickup late', tone: 'red' }
  if (inStore(s)) return { label: 'In-store pickup', tone: 'blue' }
  if (s.status === 'en_route') return { label: 'On the way', tone: 'blue' }
  return { label: 'Pickup scheduled', tone: 'blue' }
}

function toRow(s: PickupStop, order: NonNullable<PickupStop['order']>, date: string, today: string): PickupRow {
  const late = isLate({ status: s.status, scheduled_date: date }, today)
  return {
    id: s.id,
    orderId: order.id,
    orderNo: order.order_no,
    name: order.customer?.full_name ?? 'Customer',
    time: timeLabel(s),
    day: date === today ? 'Today' : DAY_FMT.format(noon(date)),
    detail: detailLine(s, order),
    pill: pillFor(s, late),
    late,
  }
}

/** Late first, then by date, then by time; stops with no time end their day. */
function sortKey(row: PickupRow, s: PickupStop): string {
  return `${row.late ? 0 : 1}:${s.scheduled_date}:${s.window_start ?? '99'}`
}

/** The rows for the chosen range: open pickups dated in it, plus every late one. */
export function pickupRows(stops: readonly PickupStop[], range: PickupRange, today: string): PickupRow[] {
  return stops
    .flatMap((s) => {
      const date = s.scheduled_date
      if (!date || !s.order || !OPEN.has(s.status)) return []
      const row = toRow(s, s.order, date, today)
      return row.late || inRange(date, range, today) ? [{ row, key: sortKey(row, s) }] : []
    })
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((x) => x.row)
}
