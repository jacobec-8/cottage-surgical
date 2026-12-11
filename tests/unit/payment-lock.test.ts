import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { paidEvent, paymentLock, shortName, type LockOrder } from '../../src/screens/orders/paymentLock.ts'

// Item 9 (owner's board, 2026-12-10): once an order is paid, online or in
// store, its payment status locks. Not paid stays editable.

const order = (over: Partial<LockOrder> = {}): LockOrder => ({
  payment_status: 'paid',
  payment_preference: 'online',
  stripe_session_id: 'cs_test_1',
  order_events: [],
  ...over,
})

// 14:14 UTC is 9:14 AM in New York in December.
const CHECKOUT = { to_payment_status: 'paid', changed_at: '2026-12-10T14:14:00Z', changed_by: null }
const COUNTER = { to_payment_status: 'paid', changed_at: '2026-12-08T17:30:00Z', changed_by: 'staff-1' }

test('not paid stays editable', () => {
  assert.deepEqual(paymentLock(order({ payment_status: 'unpaid' }), null), { locked: false, state: 'not_paid' })
  assert.deepEqual(paymentLock(order({ payment_status: null, payment_preference: null }), null), { locked: false, state: 'not_paid' })
})

test('refunded is not shown as locked here (it has its own label)', () => {
  assert.deepEqual(paymentLock(order({ payment_status: 'refunded' }), null), { locked: false, state: 'refunded' })
})

test('paid online at checkout locks with the day and time', () => {
  const lock = paymentLock(order({ order_events: [CHECKOUT] }), null)
  assert.deepEqual(lock, {
    locked: true,
    state: 'paid_online',
    label: 'Paid Online',
    line: 'Paid by card at checkout, Dec 10, 9:14 AM. Can’t be changed.',
  })
})

test('paid online without a recorded time still locks', () => {
  const lock = paymentLock(order(), null)
  assert.equal(lock.locked, true)
  assert.equal(lock.locked && lock.line, 'Paid by card at checkout. Can’t be changed.')
})

test('paid in store names who recorded it and the day', () => {
  const lock = paymentLock(order({ payment_preference: 'in_store', stripe_session_id: null, order_events: [COUNTER] }), 'Priya S.')
  assert.deepEqual(lock, {
    locked: true,
    state: 'paid_in_store',
    label: 'Paid In Store',
    line: 'Recorded at the counter by Priya S., Dec 8. Can’t be changed.',
  })
})

test('paid in store without a name or a day still locks', () => {
  const noName = paymentLock(order({ payment_preference: 'in_store', order_events: [COUNTER] }), null)
  assert.equal(noName.locked && noName.line, 'Recorded at the counter, Dec 8. Can’t be changed.')
  const nothing = paymentLock(order({ payment_preference: 'in_store' }), null)
  assert.equal(nothing.locked && nothing.line, 'Recorded at the counter. Can’t be changed.')
})

test('old paid orders with no preference read as paid in store', () => {
  const lock = paymentLock(order({ payment_preference: null }), null)
  assert.equal(lock.locked && lock.state, 'paid_in_store')
})

test('online payment staff recorded without a checkout says so', () => {
  const lock = paymentLock(order({ stripe_session_id: null, order_events: [COUNTER] }), 'Priya S.')
  assert.equal(lock.locked && lock.line, 'Marked paid online by Priya S., Dec 8. Can’t be changed.')
})

test('the latest move to paid dates the lock', () => {
  const earlier = { to_payment_status: 'paid', changed_at: '2026-12-01T15:00:00Z', changed_by: 'a' }
  const reversed = { to_payment_status: 'unpaid', changed_at: '2026-12-02T15:00:00Z', changed_by: 'a' }
  const hit = paidEvent([COUNTER, earlier, reversed])
  assert.equal(hit?.changed_at, COUNTER.changed_at)
  assert.equal(paidEvent([reversed]), null)
  assert.equal(paidEvent(null), null)
})

test('short names: first name and last initial', () => {
  assert.equal(shortName('Priya Sharma'), 'Priya S.')
  assert.equal(shortName('  Marcus  Hill  '), 'Marcus H.')
  assert.equal(shortName('Ana María López'), 'Ana L.')
  assert.equal(shortName('Priya'), 'Priya')
  assert.equal(shortName(''), null)
  assert.equal(shortName(null), null)
})

// ── 163: the database refuses the change by every route ──

const ROOT = join(import.meta.dirname, '..', '..')
const MIGRATION = readFileSync(join(ROOT, 'supabase/migrations/163_payment_status_lock.sql'), 'utf8')

test('163 adds a BEFORE UPDATE trigger that fires after the on_delivery clean-up', () => {
  assert.match(MIGRATION, /DROP TRIGGER IF EXISTS zz_payment_status_lock ON public\.rental_orders;/)
  assert.match(MIGRATION, /CREATE TRIGGER zz_payment_status_lock\s+BEFORE UPDATE OF payment_status, payment_preference ON public\.rental_orders/)
  // BEFORE triggers fire by name; enforce_delivery_online_payment (157) runs first.
  assert.ok('zz_payment_status_lock' > 'enforce_delivery_online_payment')
})

test('163 locks paid status and method but lets a refund through', () => {
  assert.match(MIGRATION, /CREATE OR REPLACE FUNCTION public\.lock_paid_payment_status\(\)/)
  assert.match(MIGRATION, /OLD\.payment_status = 'paid'/)
  assert.match(MIGRATION, /NEW\.payment_status IS DISTINCT FROM 'refunded'/)
  assert.match(MIGRATION, /NEW\.payment_preference IS DISTINCT FROM OLD\.payment_preference/)
  assert.match(MIGRATION, /OLD\.payment_status = 'refunded' AND \(\s+NEW\.payment_status IS DISTINCT FROM 'refunded'\s+OR NEW\.payment_preference IS DISTINCT FROM OLD\.payment_preference/)
  assert.match(MIGRATION, /RAISE EXCEPTION 'payment_locked:/)
})

test('163 keeps the search path and is safe to re-run', () => {
  assert.match(MIGRATION, /SET search_path TO 'public', 'auth', 'extensions'/)
  assert.ok(MIGRATION.indexOf('DROP TRIGGER IF EXISTS') < MIGRATION.indexOf('CREATE TRIGGER'))
  assert.doesNotMatch(MIGRATION, /money_records/i)
})
