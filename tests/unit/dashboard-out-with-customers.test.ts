import { test } from 'node:test'
import assert from 'node:assert/strict'
import { outWithCustomerRows, type OutOrder } from '../../src/screens/dashboard/outWithCustomers.ts'

const TODAY = '2026-12-10'

const order = (over: Partial<OutOrder> = {}): OutOrder => ({
  id: 'o1',
  order_no: 1031,
  status: 'active',
  order_type: 'rental',
  payment_status: 'paid',
  start_date: '2026-11-07',
  end_date: null,
  customer: { full_name: 'Ruth Alvarez', phone: '(704) 555-0187' },
  lines: [{ quantity: 1, equipment: { name: 'Lift chair' } }],
  recurring_charges: [{ status: 'current', next_due_date: '2027-01-07' }],
  ...over,
})

test('a row: customer and order, phone to call, equipment, out since, next payment', () => {
  assert.deepEqual(outWithCustomerRows([order()], TODAY), [{
    orderId: 'o1', orderNo: 1031, name: 'Ruth Alvarez', phone: '704-555-0187', phoneHref: 'tel:+17045550187',
    equipment: 'Lift chair', outSince: 'Nov 7', next: { text: 'Jan 7', tone: 'plain' },
  }])
})

test('the same rows the tile counts: only equipment out with the customer', () => {
  const orders = ['active', 'delivered', 'overdue', 'pickup_scheduled', 'open', 'scheduled', 'closed', 'cancelled']
    .map((status) => order({ id: status, status }))
  assert.deepEqual(outWithCustomerRows(orders, TODAY).map((r) => r.orderId), ['active', 'delivered', 'overdue', 'pickup_scheduled'])
})

test('keeps the order it was given', () => {
  const rows = outWithCustomerRows([order({ id: 'b' }), order({ id: 'a' })], TODAY)
  assert.deepEqual(rows.map((r) => r.orderId), ['b', 'a'])
})

test('next payment due soon or late uses the shared wording and color', () => {
  const soon = outWithCustomerRows([order({ recurring_charges: [{ status: 'current', next_due_date: '2026-12-14' }] })], TODAY)[0]
  assert.deepEqual(soon.next, { text: 'Payment due Dec 14', tone: 'amber' })
  const late = outWithCustomerRows([order({ recurring_charges: [{ status: 'current', next_due_date: '2026-12-07' }] })], TODAY)[0]
  assert.deepEqual(late.next, { text: 'Payment 3 days late', tone: 'red' })
})

test('nothing to collect, no phone, no start date, more than one unit', () => {
  const [row] = outWithCustomerRows([order({
    payment_status: 'unpaid', customer: { full_name: null, phone: null }, start_date: null,
    lines: [{ quantity: 1, equipment: { name: 'Hospital bed' } }, { quantity: 2, equipment: null }],
  })], TODAY)
  assert.equal(row.next, null)
  assert.equal(row.name, 'Customer')
  assert.equal(row.phone, '')
  assert.equal(row.phoneHref, null)
  assert.equal(row.outSince, '—')
  assert.equal(row.equipment, 'Hospital bed +2')
})
