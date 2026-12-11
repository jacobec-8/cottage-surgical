import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orderProgress, type ProgressLeg, type ProgressOrder, type Stage } from '../../src/lib/orderProgress.ts'

// Noon UTC keeps every date on the same calendar day in US time zones and in CI (UTC).
const NOW = new Date('2026-12-10T17:00:00Z')

const order = (over: Partial<ProgressOrder> = {}): ProgressOrder => ({
  order_type: 'rental',
  status: 'requested',
  payment_status: 'unpaid',
  source: 'staff',
  fulfillment_method: 'delivery',
  created_at: '2026-12-10T15:00:00Z',
  end_date: null,
  deliveries: [],
  order_events: [],
  ...over,
})

const leg = (over: Partial<ProgressLeg> = {}): ProgressLeg => ({
  leg_type: 'delivery',
  requires_driver: true,
  status: 'pending',
  scheduled_date: null,
  window_start: null,
  window_end: null,
  window_label: null,
  completed_at: null,
  driver: null,
  ...over,
})

const driver = { first_name: 'Cottage', last_name: 'Driver' }
const paidEvent = { to_status: 'open', to_payment_status: 'paid', changed_at: '2026-12-07T17:00:00Z' }

const labels = (stages: Stage[]) => stages.map((s) => s.label)
const states = (stages: Stage[]) => stages.map((s) => s.state)
const current = (stages: Stage[]) => stages.find((s) => s.state === 'now' || s.state === 'stopped')

test('each kind of order gets its own stages', () => {
  assert.deepEqual(labels(orderProgress(order(), NOW)), ['Paid', 'Scheduled', 'Delivered', 'Returned'])
  assert.deepEqual(labels(orderProgress(order({ fulfillment_method: 'pickup' }), NOW)), ['Ready', 'Paid', 'Handed over', 'Returned'])
  assert.deepEqual(labels(orderProgress(order({ order_type: 'purchase' }), NOW)), ['Paid', 'Scheduled', 'Delivered'])
  assert.deepEqual(labels(orderProgress(order({ order_type: 'purchase', fulfillment_method: 'pickup' }), NOW)), ['Ready', 'Paid', 'Handed over'])
})

test('an order with no method set reads its stops, then falls back to delivery', () => {
  const counter = leg({ leg_type: 'pickup', requires_driver: false })
  assert.equal(orderProgress(order({ fulfillment_method: null, deliveries: [counter] }), NOW)[0].label, 'Ready')
  assert.equal(orderProgress(order({ fulfillment_method: null }), NOW)[0].label, 'Paid')
})

test('an unpaid staff order waits on payment, with how long it has waited', () => {
  const stages = orderProgress(order({ status: 'open' }), NOW)
  assert.deepEqual(states(stages), ['now', 'todo', 'todo', 'todo'])
  assert.deepEqual(current(stages), { key: 'paid', label: 'Paid', state: 'now', tone: 'amber', note: 'Take payment · placed 2h ago' })
})

test('an unfinished website checkout says so', () => {
  const stages = orderProgress(order({ status: 'pending_payment', source: 'storefront' }), NOW)
  assert.equal(current(stages)?.note, 'Checkout not finished · 2h ago')
})

test('paid shows the date payment was recorded, then the driver still has to be scheduled', () => {
  const stages = orderProgress(order({ status: 'open', payment_status: 'paid', order_events: [paidEvent], deliveries: [leg()] }), NOW)
  assert.equal(stages[0].state, 'done')
  assert.equal(stages[0].note, 'Dec 7')
  assert.deepEqual(current(stages), { key: 'scheduled', label: 'Scheduled', state: 'now', tone: 'amber', note: 'Schedule a driver' })
})

test('a website request is approved and scheduled in one go', () => {
  const stages = orderProgress(order({ status: 'requested', payment_status: 'paid', order_events: [paidEvent] }), NOW)
  assert.equal(current(stages)?.note, 'Approve and schedule a driver')
})

test('a booked driver fills Scheduled and the ring moves to Delivered', () => {
  const booked = leg({ status: 'scheduled', scheduled_date: '2026-12-12', window_label: '9–12', driver })
  const stages = orderProgress(order({ status: 'scheduled', payment_status: 'paid', deliveries: [booked] }), NOW)
  assert.deepEqual(stages[1], { key: 'scheduled', label: 'Scheduled', state: 'done', note: 'Dec 12 · Cottage Driver' })
  assert.deepEqual(current(stages), { key: 'delivered', label: 'Delivered', state: 'now', tone: 'blue', note: 'Dec 12 · 9–12' })
})

test('a delivery today says Today, on the way says so, and a missed day turns red', () => {
  const today = leg({ status: 'scheduled', scheduled_date: '2026-12-10', window_start: '10:00:00', driver })
  assert.equal(current(orderProgress(order({ status: 'scheduled', payment_status: 'paid', deliveries: [today] }), NOW))?.note, 'Today · 10:00 AM')

  const moving = leg({ status: 'en_route', scheduled_date: '2026-12-10', driver })
  assert.equal(current(orderProgress(order({ status: 'scheduled', payment_status: 'paid', deliveries: [moving] }), NOW))?.note, 'On the way')

  const missed = leg({ status: 'scheduled', scheduled_date: '2026-12-08', driver })
  const late = current(orderProgress(order({ status: 'scheduled', payment_status: 'paid', deliveries: [missed] }), NOW))
  assert.equal(late?.tone, 'red')
  assert.equal(late?.note, 'Was due Dec 8')
})

test('a delivered rental is with the customer: green, since the delivery date', () => {
  const done = leg({ status: 'completed', scheduled_date: '2026-12-09', completed_at: '2026-12-09T17:00:00Z', driver })
  const stages = orderProgress(order({ status: 'active', payment_status: 'paid', order_events: [paidEvent], deliveries: [done] }), NOW)
  assert.deepEqual(states(stages), ['done', 'done', 'done', 'now'])
  assert.match(stages[2].note ?? '', /^Dec 9, /)
  assert.deepEqual(current(stages), { key: 'returned', label: 'Returned', state: 'now', tone: 'green', note: 'With customer since Dec 9' })
})

test('an end date, a booked pickup, and a late return each change the Returned note', () => {
  const done = leg({ status: 'completed', scheduled_date: '2026-12-09', completed_at: '2026-12-09T17:00:00Z', driver })
  const out = { status: 'active', payment_status: 'paid', deliveries: [done] }

  assert.deepEqual(current(orderProgress(order({ ...out, end_date: '2027-01-12' }), NOW)), { key: 'returned', label: 'Returned', state: 'now', tone: 'green', note: 'Ends Jan 12' })

  const pickup = leg({ leg_type: 'pickup', status: 'scheduled', scheduled_date: '2026-12-20', driver })
  assert.deepEqual(current(orderProgress(order({ ...out, status: 'pickup_scheduled', deliveries: [done, pickup] }), NOW)), { key: 'returned', label: 'Returned', state: 'now', tone: 'blue', note: 'Pickup Dec 20 · Cottage Driver' })

  const late = current(orderProgress(order({ ...out, status: 'overdue', end_date: '2026-12-08' }), NOW))
  assert.deepEqual(late, { key: 'returned', label: 'Returned', state: 'now', tone: 'red', note: 'Due Dec 8 · 2 days late' })
})

test('a pickup stop with no driver yet waits on staff', () => {
  const done = leg({ status: 'completed', scheduled_date: '2026-12-09', completed_at: '2026-12-09T17:00:00Z', driver })
  const noDriver = leg({ leg_type: 'pickup', status: 'pending', scheduled_date: '2026-12-20' })
  assert.deepEqual(current(orderProgress(order({ status: 'active', payment_status: 'paid', deliveries: [done, noDriver] }), NOW)), { key: 'returned', label: 'Returned', state: 'now', tone: 'amber', note: 'Pickup Dec 20 · schedule a driver' })
  const noDate = leg({ leg_type: 'pickup', status: 'pending' })
  assert.equal(current(orderProgress(order({ status: 'active', payment_status: 'paid', deliveries: [done, noDate] }), NOW))?.note, 'Pickup · schedule a driver')
})

test('a closed order gets no ring, even on a stage it skipped', () => {
  const stages = orderProgress(order({ status: 'closed', payment_status: 'unpaid' }), NOW)
  assert.equal(current(stages), undefined)
  assert.equal(stages[0].state, 'todo')
  assert.equal(stages[3].state, 'done')
})

test('Delivered never shows a booked day as if it had happened', () => {
  const pending = leg({ status: 'pending', scheduled_date: '2026-12-20' })
  const stages = orderProgress(order({ status: 'active', payment_status: 'paid', deliveries: [pending] }), NOW)
  assert.equal(stages[2].state, 'done')
  assert.equal(stages[2].note, null)
})

test('dates and Today follow store time (Eastern), not the browser', () => {
  // 11:30 PM Eastern on Dec 9 is already Dec 10 in UTC.
  const late = leg({ status: 'completed', scheduled_date: '2026-12-09', completed_at: '2026-12-10T04:30:00Z', driver })
  const stages = orderProgress(order({ status: 'active', payment_status: 'paid', deliveries: [late] }), NOW)
  assert.equal(stages[2].note, 'Dec 9, 11:30 PM')
  // 9 PM Eastern on Dec 10 is Dec 11 in UTC, but today is still Dec 10 at the store.
  const evening = new Date('2026-12-11T02:00:00Z')
  const today = leg({ status: 'scheduled', scheduled_date: '2026-12-10', driver })
  assert.equal(current(orderProgress(order({ status: 'scheduled', payment_status: 'paid', deliveries: [today] }), evening))?.note, 'Today')
})

test('a closed rental has every stage done, with the return date', () => {
  const done = leg({ status: 'completed', scheduled_date: '2026-11-04', completed_at: '2026-11-04T17:00:00Z', driver })
  const back = leg({ leg_type: 'pickup', status: 'completed', scheduled_date: '2026-12-01', completed_at: '2026-12-01T17:00:00Z', driver })
  const stages = orderProgress(order({ status: 'closed', payment_status: 'paid', deliveries: [done, back] }), NOW)
  assert.deepEqual(states(stages), ['done', 'done', 'done', 'done'])
  assert.match(stages[3].note ?? '', /^Dec 1/)
})

test('a sale is finished once it is delivered', () => {
  const done = leg({ status: 'completed', scheduled_date: '2026-12-09', completed_at: '2026-12-09T17:00:00Z', driver })
  const stages = orderProgress(order({ order_type: 'purchase', status: 'closed', payment_status: 'paid', deliveries: [done] }), NOW)
  assert.deepEqual(states(stages), ['done', 'done', 'done'])
  assert.equal(current(stages), undefined)
})

test('in store: get it ready, take payment, hand it over', () => {
  const pickup = { fulfillment_method: 'pickup' }
  const counter = leg({ leg_type: 'pickup', requires_driver: false, status: 'scheduled' })

  assert.deepEqual(current(orderProgress(order({ ...pickup }), NOW)), { key: 'ready', label: 'Ready', state: 'now', tone: 'amber', note: 'Get it ready · placed 2h ago' })

  const ready = orderProgress(order({ ...pickup, status: 'open', deliveries: [counter] }), NOW)
  assert.deepEqual(states(ready), ['done', 'now', 'todo', 'todo'])
  assert.equal(current(ready)?.note, 'Take payment')

  const paid = orderProgress(order({ ...pickup, status: 'open', payment_status: 'paid', deliveries: [counter] }), NOW)
  assert.deepEqual(current(paid), { key: 'handed_over', label: 'Handed over', state: 'now', tone: 'amber', note: 'Hand it over' })
})

test('a stage done out of order still fills, and the ring sits on the first one left', () => {
  const done = leg({ status: 'completed', scheduled_date: '2026-12-09', completed_at: '2026-12-09T17:00:00Z', driver })
  const stages = orderProgress(order({ status: 'active', payment_status: 'unpaid', deliveries: [done] }), NOW)
  assert.deepEqual(states(stages), ['now', 'done', 'done', 'todo'])
  assert.equal(current(stages)?.note, 'Take payment')
})

test('a cancelled order shows how far it got, then stops', () => {
  const cancelled = { to_status: 'cancelled', to_payment_status: 'refunded', changed_at: '2026-12-08T17:00:00Z' }
  const stages = orderProgress(order({ status: 'cancelled', payment_status: 'refunded', order_events: [paidEvent, cancelled], deliveries: [leg({ status: 'cancelled' })] }), NOW)
  assert.deepEqual(labels(stages), ['Paid', 'Cancelled'])
  assert.equal(stages[0].note, 'Dec 7 · refunded')
  assert.deepEqual(stages[1], { key: 'cancelled', label: 'Cancelled', state: 'stopped', note: 'Dec 8' })
})

test('cancelled stops are ignored, so a re-booked delivery counts', () => {
  const old = leg({ status: 'cancelled', scheduled_date: '2026-12-08', driver })
  const fresh = leg({ status: 'scheduled', scheduled_date: '2026-12-12', driver })
  const stages = orderProgress(order({ status: 'scheduled', payment_status: 'paid', deliveries: [old, fresh] }), NOW)
  assert.equal(stages[1].note, 'Dec 12 · Cottage Driver')
})
