// Where an order is in its life, as a row of stages (owner's board, 2026-12-10).
//   Rental, delivery:  Paid → Scheduled → Delivered → Returned
//   Rental, in store:  Ready → Paid → Handed over → Returned
//   Sale, delivery:    Paid → Scheduled → Delivered
//   Sale, in store:    Ready → Paid → Handed over
// Every stage reads what the order already records; staff never move it by hand.
// A stage fills whenever it happens, and the ring sits on the first one not done.
// Shared by the Orders list, the order view and the Delivery board.

import { ageLabel } from '../screens/orders/format.ts'
import { daysBetween } from '../screens/billing/derive.ts'
import { businessToday } from '../screens/delivery/stopStatus.ts'
import { isReturnLeg, isStoreCollection } from './legs.ts'
import { flowMethod } from './requestFlow.ts'

export type StageKey = 'ready' | 'paid' | 'scheduled' | 'delivered' | 'handed_over' | 'returned' | 'cancelled'
export type StageState = 'done' | 'now' | 'todo' | 'stopped'
/** Amber: staff need to act. Blue: booked or under way. Green: nothing needed yet. Red: late. */
export type StageTone = 'amber' | 'blue' | 'green' | 'red'
export type Stage = { key: StageKey; label: string; state: StageState; tone?: StageTone; note: string | null }

export type ProgressLeg = {
  leg_type: string
  requires_driver: boolean | null
  status: string
  scheduled_date: string | null
  window_start: string | null
  window_end?: string | null
  window_label: string | null
  completed_at?: string | null
  driver: { first_name: string; last_name: string } | null
}

export type ProgressEvent = { to_status: string | null; to_payment_status: string | null; changed_at: string }

export type ProgressOrder = {
  order_type: string
  status: string
  payment_status: string | null
  source?: string | null
  fulfillment_method?: string | null
  created_at: string
  end_date: string | null
  deliveries: readonly ProgressLeg[]
  order_events?: readonly ProgressEvent[] | null
}

type Ctx = {
  o: ProgressOrder
  now: Date
  today: string
  events: readonly ProgressEvent[]
  outbound?: ProgressLeg
  counter?: ProgressLeg
  back?: ProgressLeg
}

type Def = {
  key: Exclude<StageKey, 'cancelled'>
  label: string
  done: (c: Ctx) => boolean
  doneNote: (c: Ctx) => string | null
  nowNote: (c: Ctx, nothingDone: boolean) => { tone: StageTone; note: string }
}

/** Statuses that mean the equipment has gone out to the customer. */
const GONE_OUT: ReadonlySet<string> = new Set(['delivered', 'active', 'overdue', 'pickup_scheduled', 'closed'])
const NOT_READY: ReadonlySet<string> = new Set(['requested', 'pending_payment', 'cancelled'])
const LEG_BOOKED: ReadonlySet<string> = new Set(['scheduled', 'en_route', 'completed'])

/** Stores run on Eastern time, as the dashboard and Delivery board do (businessToday). */
const BUSINESS_TZ = 'America/New_York'
const DAY_FMT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const BUSINESS_PARTS = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: BUSINESS_TZ,
})

/** "2026-12-12" → "Dec 12", read as a calendar date so it never shifts a day. */
function shortDay(iso: string): string {
  return DAY_FMT.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`))
}

/** "9:05 AM", built by hand so every runtime prints the same spaces. */
function clock(hours: number, minutes: number): string {
  const h12 = ((hours + 11) % 12) + 1
  return `${h12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}

function businessParts(ts: string): Record<string, string> {
  return Object.fromEntries(BUSINESS_PARTS.formatToParts(new Date(ts)).map((p) => [p.type, p.value]))
}

/** A timestamp's store day, "Dec 9". */
function localDay(ts: string): string {
  const p = businessParts(ts)
  return `${p.month} ${p.day}`
}

/** A timestamp's store day and time, "Dec 9, 12:21 PM". */
function localDayTime(ts: string): string {
  const p = businessParts(ts)
  return `${p.month} ${p.day}, ${clock(Number(p.hour) % 24, Number(p.minute))}`
}

function dayWord(iso: string, today: string): string {
  return iso.slice(0, 10) === today ? 'Today' : shortDay(iso)
}

function windowText(leg: ProgressLeg): string | null {
  if (leg.window_label) return leg.window_label
  if (!leg.window_start) return null
  const [h, m] = leg.window_start.split(':').map(Number)
  return Number.isNaN(h) ? leg.window_start : clock(h, m || 0)
}

function driverName(leg: ProgressLeg | undefined): string | null {
  const d = leg?.driver
  return d ? [d.first_name, d.last_name].filter(Boolean).join(' ') || null : null
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ')

/** When a finished leg was done: its completion time, else its booked day. Blank if it isn't finished. */
function finishedOn(leg: ProgressLeg | undefined, withTime: boolean): string | null {
  if (leg?.status !== 'completed') return null
  if (leg.completed_at) return withTime ? localDayTime(leg.completed_at) : localDay(leg.completed_at)
  return leg.scheduled_date ? shortDay(leg.scheduled_date) : null
}

function firstEvent(c: Ctx, match: (e: ProgressEvent) => boolean): string | null {
  const hit = [...c.events].sort((a, b) => a.changed_at.localeCompare(b.changed_at)).find(match)
  return hit ? localDay(hit.changed_at) : null
}

/** The latest stop of a kind that wasn't cancelled. */
function latestLeg(o: ProgressOrder, match: (leg: ProgressLeg) => boolean): ProgressLeg | undefined {
  return o.deliveries.filter((leg) => match(leg) && leg.status !== 'cancelled').at(-1)
}

const placed = (c: Ctx, nothingDone: boolean) => (nothingDone ? ` · placed ${ageLabel(c.o.created_at, c.now.getTime())}` : '')

const READY: Def = {
  key: 'ready',
  label: 'Ready',
  done: (c) => !NOT_READY.has(c.o.status) || firstEvent(c, (e) => !!e.to_status && !NOT_READY.has(e.to_status)) !== null,
  doneNote: (c) => firstEvent(c, (e) => !!e.to_status && !NOT_READY.has(e.to_status)),
  nowNote: (c, nothingDone) => ({ tone: 'amber', note: `Get it ready${placed(c, nothingDone)}` }),
}

const PAID: Def = {
  key: 'paid',
  label: 'Paid',
  done: (c) => c.o.payment_status === 'paid' || c.o.payment_status === 'refunded' || c.events.some((e) => e.to_payment_status === 'paid'),
  doneNote: (c) => {
    const refunded = c.o.payment_status === 'refunded' ? 'refunded' : null
    return join(firstEvent(c, (e) => e.to_payment_status === 'paid'), refunded) || null
  },
  nowNote: (c, nothingDone) => {
    if (c.o.status === 'pending_payment' && c.o.source === 'storefront') {
      return { tone: 'amber', note: `Checkout not finished · ${ageLabel(c.o.created_at, c.now.getTime())}` }
    }
    return { tone: 'amber', note: `Take payment${placed(c, nothingDone)}` }
  },
}

const SCHEDULED: Def = {
  key: 'scheduled',
  label: 'Scheduled',
  done: (c) => (c.outbound ? LEG_BOOKED.has(c.outbound.status) : false) || GONE_OUT.has(c.o.status),
  doneNote: (c) => join(c.outbound?.scheduled_date ? shortDay(c.outbound.scheduled_date) : null, driverName(c.outbound)) || null,
  nowNote: (c) => ({ tone: 'amber', note: c.o.status === 'requested' ? 'Approve and schedule a driver' : 'Schedule a driver' }),
}

const DELIVERED: Def = {
  key: 'delivered',
  label: 'Delivered',
  done: (c) => c.outbound?.status === 'completed' || GONE_OUT.has(c.o.status),
  doneNote: (c) => finishedOn(c.outbound, true),
  nowNote: (c) => {
    const leg = c.outbound
    if (leg?.status === 'en_route') return { tone: 'blue', note: 'On the way' }
    if (!leg?.scheduled_date) return { tone: 'blue', note: 'Driver booked' }
    if (daysBetween(c.today, leg.scheduled_date) < 0) return { tone: 'red', note: `Was due ${shortDay(leg.scheduled_date)}` }
    return { tone: 'blue', note: join(dayWord(leg.scheduled_date, c.today), windowText(leg)) }
  },
}

const HANDED_OVER: Def = {
  key: 'handed_over',
  label: 'Handed over',
  done: (c) => c.counter?.status === 'completed' || GONE_OUT.has(c.o.status),
  doneNote: (c) => finishedOn(c.counter, true),
  nowNote: () => ({ tone: 'amber', note: 'Hand it over' }),
}

/** The ring on Returned: a booked pickup, a late return, an end date, or simply out. */
function returnNote(c: Ctx): { tone: StageTone; note: string } {
  const pickup = c.back
  if (pickup) {
    const day = pickup.scheduled_date
    if (pickup.status === 'en_route') return { tone: 'blue', note: 'Pickup on the way' }
    if (day && daysBetween(c.today, day) < 0) return { tone: 'red', note: `Pickup was due ${shortDay(day)}` }
    const when = day ? `Pickup ${dayWord(day, c.today)}` : 'Pickup'
    // A pickup stop without a driver yet is still waiting on staff.
    if (pickup.status === 'pending') return { tone: 'amber', note: join(when, 'schedule a driver') }
    return { tone: 'blue', note: join(day ? when : 'Pickup booked', driverName(pickup)) }
  }
  const end = c.o.end_date
  if (end && daysBetween(c.today, end) < 0) {
    const late = -daysBetween(c.today, end)
    return { tone: 'red', note: `Due ${shortDay(end)} · ${late} day${late === 1 ? '' : 's'} late` }
  }
  if (c.o.status === 'overdue') return { tone: 'red', note: 'Overdue' }
  if (end) return { tone: 'green', note: `Ends ${shortDay(end)}` }
  const since = c.outbound ? finishedOn(c.outbound, false) : finishedOn(c.counter, false)
  return { tone: 'green', note: since ? `With customer since ${since}` : 'With customer' }
}

const RETURNED: Def = {
  key: 'returned',
  label: 'Returned',
  done: (c) => c.o.status === 'closed' || c.back?.status === 'completed',
  doneNote: (c) => (c.back?.status === 'completed' ? finishedOn(c.back, false) : firstEvent(c, (e) => e.to_status === 'closed')),
  nowNote: (c) => returnNote(c),
}

function stagesFor(o: ProgressOrder): Def[] {
  const inStore = (flowMethod(o) ?? 'delivery') === 'pickup'
  const out = inStore ? [READY, PAID, HANDED_OVER] : [PAID, SCHEDULED, DELIVERED]
  return o.order_type === 'rental' ? [...out, RETURNED] : out
}

function context(o: ProgressOrder, now: Date): Ctx {
  return {
    o,
    now,
    today: businessToday(now),
    events: o.order_events ?? [],
    outbound: latestLeg(o, (leg) => leg.leg_type === 'delivery'),
    counter: latestLeg(o, isStoreCollection),
    back: latestLeg(o, isReturnLeg),
  }
}

/** A cancelled order keeps the stages it reached, then stops at the cancellation. */
function cancelledStages(defs: Def[], c: Ctx): Stage[] {
  const reached: Stage[] = defs
    .filter((d) => d.done(c))
    .map((d) => ({ key: d.key, label: d.label, state: 'done', note: d.doneNote(c) }))
  return [...reached, { key: 'cancelled', label: 'Cancelled', state: 'stopped', note: firstEvent(c, (e) => e.to_status === 'cancelled') }]
}

export function orderProgress(o: ProgressOrder, now: Date = new Date()): Stage[] {
  const c = context(o, now)
  const defs = stagesFor(o)
  if (o.status === 'cancelled') return cancelledStages(defs, c)

  const done = defs.map((d) => d.done(c))
  // A closed order is finished: nothing left gets a ring, even a stage it skipped.
  const nowAt = o.status === 'closed' ? -1 : done.indexOf(false)
  const nothingDone = !done.some(Boolean)
  return defs.map((d, i): Stage => {
    if (done[i]) return { key: d.key, label: d.label, state: 'done', note: d.doneNote(c) }
    if (i !== nowAt) return { key: d.key, label: d.label, state: 'todo', note: null }
    const { tone, note } = d.nowNote(c, nothingDone)
    return { key: d.key, label: d.label, state: 'now', tone, note }
  })
}
