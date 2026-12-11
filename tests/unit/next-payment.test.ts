import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextPayment, type NextPaymentOrder } from '../../src/lib/nextPayment.ts'

const TODAY = '2026-12-10'

const rental = (over: Partial<NextPaymentOrder> = {}): NextPaymentOrder => ({
  order_type: 'rental',
  status: 'active',
  payment_status: 'paid',
  end_date: null,
  recurring_charges: [{ status: 'current', next_due_date: '2027-01-10' }],
  ...over,
})

test('more than a week away: plain', () => {
  assert.deepEqual(nextPayment(rental(), TODAY), { text: 'Next payment Jan 10', tone: 'plain' })
})

test('within 7 days or today: amber, same window as the dashboard', () => {
  assert.deepEqual(nextPayment(rental({ recurring_charges: [{ status: 'current', next_due_date: '2026-12-17' }] }), TODAY), { text: 'Payment due Dec 17', tone: 'amber' })
  assert.deepEqual(nextPayment(rental({ recurring_charges: [{ status: 'current', next_due_date: '2026-12-10' }] }), TODAY), { text: 'Payment due today', tone: 'amber' })
  assert.equal(nextPayment(rental({ recurring_charges: [{ status: 'current', next_due_date: '2026-12-18' }] }), TODAY)?.tone, 'plain')
})

test('missed: red, with how many days late', () => {
  assert.deepEqual(nextPayment(rental({ recurring_charges: [{ status: 'current', next_due_date: '2026-12-07' }] }), TODAY), { text: 'Payment 3 days late', tone: 'red' })
  assert.deepEqual(nextPayment(rental({ recurring_charges: [{ status: 'current', next_due_date: '2026-12-09' }] }), TODAY), { text: 'Payment 1 day late', tone: 'red' })
  assert.deepEqual(nextPayment(rental({ recurring_charges: [{ status: 'overdue', next_due_date: '2026-12-12' }] }), TODAY), { text: 'Payment late', tone: 'red' })
})

test('nothing to show: sales, not yet out, unpaid, finished, ended or paused charges, no date', () => {
  assert.equal(nextPayment(rental({ order_type: 'purchase' }), TODAY), null)
  assert.equal(nextPayment(rental({ status: 'scheduled' }), TODAY), null)
  assert.equal(nextPayment(rental({ status: 'requested' }), TODAY), null)
  for (const status of ['active', 'delivered', 'overdue', 'pickup_scheduled']) {
    assert.notEqual(nextPayment(rental({ status }), TODAY), null, status)
  }
  assert.equal(nextPayment(rental({ payment_status: 'unpaid' }), TODAY), null)
  assert.equal(nextPayment(rental({ status: 'closed' }), TODAY), null)
  assert.equal(nextPayment(rental({ status: 'cancelled' }), TODAY), null)
  assert.equal(nextPayment(rental({ recurring_charges: [{ status: 'ended', next_due_date: '2027-01-10' }] }), TODAY), null)
  assert.equal(nextPayment(rental({ recurring_charges: [{ status: 'current', next_due_date: null }] }), TODAY), null)
  assert.equal(nextPayment(rental({ recurring_charges: [] }), TODAY), null)
  assert.equal(nextPayment(rental({ recurring_charges: undefined }), TODAY), null)
})

test('a rental that ends before its next payment shows nothing, unless a payment is already late', () => {
  assert.equal(nextPayment(rental({ end_date: '2027-01-05' }), TODAY), null)
  assert.equal(nextPayment(rental({ end_date: '2027-01-10' }), TODAY), null)
  assert.deepEqual(nextPayment(rental({ end_date: '2027-02-01' }), TODAY), { text: 'Next payment Jan 10', tone: 'plain' })
  assert.equal(nextPayment(rental({ end_date: '2026-12-01', recurring_charges: [{ status: 'overdue', next_due_date: '2026-12-07' }] }), TODAY)?.tone, 'red')
})
