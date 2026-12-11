import { test } from 'node:test'
import assert from 'node:assert/strict'
import { declinesInStepBox, hasPickupAction, stepAction, stepActions, type StepOrder } from '../../src/screens/requests/stepAction.ts'
import { inlineScheduleProblems, type InlineScheduleValues } from '../../src/screens/requests/scheduleChecks.ts'

// Items 8 (owner's board, 2026-12-10): under the order's progress track, the
// step staff finish right there.

const order = (over: Partial<StepOrder> = {}): StepOrder => ({
  order_type: 'rental',
  status: 'requested',
  payment_status: 'paid',
  fulfillment_method: 'delivery',
  deliveries: [],
  ...over,
})

const leg = (leg_type: string, status: string, requires_driver = true) => ({ leg_type, status, requires_driver })

test('an unpaid delivery request takes payment first', () => {
  assert.equal(stepAction(order({ payment_status: 'unpaid' })), 'pay')
})

test('a paid delivery request is approved and scheduled in one step, with Decline beside it', () => {
  assert.equal(stepAction(order()), 'approve')
  assert.equal(declinesInStepBox(order()), true)
  assert.equal(declinesInStepBox(order({ payment_status: 'unpaid' })), false)
  assert.equal(declinesInStepBox(order({ fulfillment_method: 'pickup' })), false)
})

test('an approved delivery whose stop has no driver yet opens that stop', () => {
  assert.equal(stepAction(order({ status: 'open', deliveries: [leg('delivery', 'pending')] })), 'delivery_stop')
  assert.equal(stepAction(order({ status: 'open', deliveries: [leg('delivery', 'scheduled')] })), null)
})

test('in-store orders keep their steps: ready, take payment, hand over', () => {
  const pickup = { fulfillment_method: 'pickup' as const }
  assert.equal(stepAction(order({ ...pickup })), 'ready')
  assert.equal(stepAction(order({ ...pickup, status: 'open', payment_status: 'unpaid', deliveries: [leg('pickup', 'pending', false)] })), 'pay')
  assert.equal(stepAction(order({ ...pickup, status: 'open', deliveries: [leg('pickup', 'pending', false)] })), 'handover')
})

test('a rental out with the customer books its return pickup', () => {
  for (const status of ['delivered', 'active', 'overdue']) {
    assert.equal(stepAction(order({ status, deliveries: [leg('delivery', 'completed')] })), 'pickup_new', status)
  }
})

test('an unpaid rental out with the customer takes payment and can still book its pickup', () => {
  const out = leg('delivery', 'completed')
  for (const status of ['active', 'overdue', 'delivered']) {
    const unpaid = order({ status, payment_status: 'unpaid', deliveries: [out] })
    assert.equal(stepAction(unpaid), 'pay', status)
    assert.deepEqual(stepActions(unpaid), ['pay', 'pickup_new'], status)
  }
  // Its return pickup exists without a driver: payment, then that stop.
  const pending = order({ status: 'pickup_scheduled', payment_status: 'unpaid', deliveries: [out, leg('pickup', 'pending')] })
  assert.deepEqual(stepActions(pending), ['pay', 'pickup_stop'])
  // A booked pickup needs nothing more.
  const booked = order({ status: 'pickup_scheduled', payment_status: 'unpaid', deliveries: [out, leg('pickup', 'scheduled')] })
  assert.deepEqual(stepActions(booked), ['pay'])
})

test('the footer reaches the pickup step from other tabs whenever one is offered', () => {
  const out = leg('delivery', 'completed')
  assert.equal(hasPickupAction(order({ status: 'active', deliveries: [out] })), true)
  assert.equal(hasPickupAction(order({ status: 'active', payment_status: 'unpaid', deliveries: [out] })), true)
  assert.equal(hasPickupAction(order({ status: 'pickup_scheduled', deliveries: [out, leg('pickup', 'pending')] })), true)
  assert.equal(hasPickupAction(order({ status: 'pickup_scheduled', deliveries: [out, leg('pickup', 'scheduled')] })), false)
  assert.equal(hasPickupAction(order()), false)
  assert.equal(hasPickupAction(order({ order_type: 'purchase', status: 'delivered', deliveries: [out] })), false)
})

test('one action, or none, everywhere else', () => {
  assert.deepEqual(stepActions(order()), ['approve'])
  assert.deepEqual(stepActions(order({ status: 'active', deliveries: [leg('delivery', 'completed')] })), ['pickup_new'])
  assert.deepEqual(stepActions(order({ payment_status: 'unpaid' })), ['pay'])
  assert.deepEqual(stepActions(order({ status: 'closed' })), [])
})

test('a return pickup still without a driver opens that stop; a booked one needs nothing', () => {
  const out = leg('delivery', 'completed')
  assert.equal(stepAction(order({ status: 'pickup_scheduled', deliveries: [out, leg('pickup', 'pending')] })), 'pickup_stop')
  assert.equal(stepAction(order({ status: 'pickup_scheduled', deliveries: [out, leg('pickup', 'scheduled')] })), null)
  // A cancelled pickup doesn't count: book a new one.
  assert.equal(stepAction(order({ status: 'active', deliveries: [out, leg('pickup', 'cancelled')] })), 'pickup_new')
})

test('sales, closed and cancelled orders have nothing to book', () => {
  assert.equal(stepAction(order({ order_type: 'purchase', status: 'delivered', deliveries: [leg('delivery', 'completed')] })), null)
  assert.equal(stepAction(order({ status: 'closed' })), null)
  assert.equal(stepAction(order({ status: 'cancelled' })), null)
})

// ── The inline driver, date and time ──

const values = (over: Partial<InlineScheduleValues> = {}): InlineScheduleValues => ({
  driverNeeded: true, driver: 'd1', date: '2026-12-12', time: '12:00', missingAddress: false, address: null, ...over,
})

test('driver, date and time are all needed', () => {
  assert.deepEqual(inlineScheduleProblems(values()), [])
  assert.deepEqual(inlineScheduleProblems(values({ driver: '', date: '', time: '' })).map((p) => p.field), ['driver', 'date', 'time'])
})

test('no driver is asked for while the rental agreement holds it', () => {
  assert.deepEqual(inlineScheduleProblems(values({ driverNeeded: false, driver: '' })), [])
})

test('a driver needs an address to drive to', () => {
  const found = inlineScheduleProblems(values({ missingAddress: true }))
  assert.deepEqual(found, [{ field: null, message: 'Add the street and city before assigning a driver.' }])
})

test('an address typed in the step is checked like the Delivery board does', () => {
  const address = { street: '', city: '', state: 'N', zip: '123' }
  assert.deepEqual(inlineScheduleProblems(values({ missingAddress: true, address })).map((p) => p.field), ['street', 'city', 'state', 'zip'])
  const good = { street: '418 Providence Rd', city: 'Charlotte', state: 'NC', zip: '28207' }
  assert.deepEqual(inlineScheduleProblems(values({ missingAddress: true, address: good })), [])
})
