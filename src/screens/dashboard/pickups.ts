// The Pickups panel at the top of the staff dashboard (owner, 2026-12-10, board item 21):
// today's pickups first, with a switch to the whole week. Late pickups lead, in red.
// It also carries what the old Pickups list had: pickups still needing a date, and
// rentals ending with no pickup booked yet ("Book the pickup").

import type { Tone } from '../../lib/status.ts'
import { isReturnLeg, isStoreCollection } from '../../lib/legs.ts'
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

/** A rental out with the customer that has an end date; it needs a pickup booked once none is. */
export type EndingRental = {
  id: string
  order_no: number
  end_date: string | null
  address_line1: string | null
  customer: { full_name: string | null } | null
  rental_line_items: OrderLines
  deliveries: readonly { leg_type: string; requires_driver?: boolean | null; status: string }[]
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

function pillFor(s: PickupStop, date: string | null, late: boolean): PickupRow['pill'] {
  if (!date) return { label: 'Needs a date', tone: 'yellow' }
  if (late) return { label: 'Pickup late', tone: 'red' }
  if (inStore(s)) return { label: 'In-store pickup', tone: 'blue' }
  if (s.status === 'en_route') return { label: 'On the way', tone: 'blue' }
  return { label: 'Pickup scheduled', tone: 'blue' }
}

const dayLabel = (date: string, today: string) => (date === today ? 'Today' : DAY_FMT.format(noon(date)))

/** Late first (stops and rentals past their end), then stops with no date, then by date and time. */
const sortKey = (late: boolean, date: string | null, time: string | null) =>
  `${late ? 0 : date ? 2 : 1}:${date ?? ''}:${time ?? '99'}`

type Sorted = { row: PickupRow; key: string }

/** An open stop dated in the range, late, or still needing a date (shown in both views, as on the Delivery board). */
function stopRow(s: PickupStop, range: PickupRange, today: string): Sorted[] {
  const order = s.order
  const date = s.scheduled_date
  if (!order || !OPEN.has(s.status)) return []
  const late = date != null && isLate({ status: s.status, scheduled_date: date }, today)
  if (date && !late && !inRange(date, range, today)) return []
  const row: PickupRow = {
    id: s.id,
    orderId: order.id,
    orderNo: order.order_no,
    name: order.customer?.full_name ?? 'Customer',
    time: date ? timeLabel(s) : 'No date',
    day: date ? dayLabel(date, today) : '',
    detail: detailLine(s, order),
    pill: pillFor(s, date, late),
    late,
  }
  return [{ row, key: sortKey(late, date, s.window_start) }]
}

/** A return pickup is already on the board (same rule as the old Pickups list). */
const returnBooked = (r: EndingRental) =>
  r.deliveries.some((d) => isReturnLeg(d) && d.status !== 'cancelled' && d.status !== 'completed')

/** A rental ending in the range, or already past its end, with no pickup booked yet. */
function endingRow(r: EndingRental, range: PickupRange, today: string): Sorted[] {
  const date = r.end_date
  if (!date || returnBooked(r)) return []
  const late = date < today
  if (!late && !inRange(date, range, today)) return []
  const row: PickupRow = {
    id: `ends:${r.id}`,
    orderId: r.id,
    orderNo: r.order_no,
    name: r.customer?.full_name ?? 'Customer',
    time: 'Rental ends',
    day: dayLabel(date, today),
    detail: [itemLabel(r.rental_line_items), r.address_line1].filter(Boolean).join(' · '),
    pill: { label: 'Book the pickup', tone: 'yellow' },
    late,
  }
  return [{ row, key: sortKey(late, date, null) }]
}

/** The rows for the chosen range: open pickups, undated ones, rentals to book a pickup for, and every late one. */
export function pickupRows(
  stops: readonly PickupStop[],
  range: PickupRange,
  today: string,
  endings: readonly EndingRental[] = [],
): PickupRow[] {
  return [...stops.flatMap((s) => stopRow(s, range, today)), ...endings.flatMap((r) => endingRow(r, range, today))]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((x) => x.row)
}
