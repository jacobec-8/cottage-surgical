import assert from 'node:assert/strict'
import test from 'node:test'
import { buildIntentPrompt, cleanQuestion, parseIntent, UNKNOWN_INTENT, type StaffIntent } from '../../src/lib/staffAsk/intent.ts'
import { answerIntent, storeToday, type AskOrder } from '../../src/lib/staffAsk/answer.ts'

const TODAY = '2026-12-08'
const opts = { today: TODAY, showMoney: true, storeName: 'Cottage Surgical' }
const ask = (intent: Partial<StaffIntent> & Pick<StaffIntent, 'intent'>): StaffIntent => ({ order_no: null, customer: null, days: null, uses_focus: false, ...intent })

function order(p: Partial<AskOrder> & Pick<AskOrder, 'id' | 'order_no' | 'status'>): AskOrder {
  return {
    order_type: 'rental', payment_status: 'paid', created_at: '2026-11-01T10:00:00Z',
    customer: { id: 'c-tom', full_name: 'Tom Reyes', phone: '516-555-0101', address_city: 'Woodbury' },
    rental_line_items: [{ quantity: 1, is_active: true, equipment: { name: 'Hospital Bed' } }],
    deliveries: [], recurring_charges: [], rental_agreement: null, ...p,
  }
}

const orders: AskOrder[] = [
  order({ id: 'o44', order_no: 1044, status: 'scheduled', payment_status: 'paid',
    deliveries: [{ leg_type: 'delivery', status: 'scheduled', scheduled_date: TODAY, window_label: '2–4 PM', completed_at: null, driver: { first_name: 'Luis', last_name: 'M' } }],
    rental_agreement: { required: true, accepted_at: '2026-12-07T15:00:00Z' } }),
  order({ id: 'o40', order_no: 1040, status: 'active', payment_status: 'paid', created_at: '2026-11-15T10:00:00Z',
    customer: { id: 'c-mar', full_name: 'Margaret Alvarez', phone: '516-555-0202', address_city: 'Syosset' },
    rental_line_items: [{ quantity: 1, is_active: true, equipment: { name: 'Hoyer Lift' } }],
    deliveries: [{ leg_type: 'delivery', status: 'completed', scheduled_date: '2026-11-15', window_label: null, completed_at: '2026-11-15T19:14:00Z', driver: { first_name: 'Luis', last_name: 'M' } }],
    recurring_charges: [{ amount: 150, status: 'active', next_due_date: '2026-12-15', last_billed_on: '2026-11-15' }] }),
  order({ id: 'o31', order_no: 1031, status: 'overdue', payment_status: 'unpaid',
    customer: { id: 'c-sam', full_name: 'Sam Okafor', phone: null, address_city: null } }),
  order({ id: 'o46', order_no: 1046, status: 'requested', payment_status: null,
    customer: { id: 'c-dana', full_name: 'Dana Whitfield', phone: null, address_city: null } }),
  order({ id: 'o39', order_no: 1039, status: 'active', created_at: '2026-11-20T10:00:00Z',
    customer: { id: 'c-ml2', full_name: 'Maria Lopez', phone: '516-555-0912', address_city: 'Syosset' } }),
  order({ id: 'o12', order_no: 912, status: 'closed', created_at: '2026-08-02T10:00:00Z',
    customer: { id: 'c-ml2', full_name: 'Maria Lopez', phone: '516-555-0912', address_city: 'Syosset' } }),
  order({ id: 'o50', order_no: 950, status: 'closed', created_at: '2026-09-02T10:00:00Z',
    customer: { id: 'c-ml1', full_name: 'Maria Lopez', phone: '516-555-4471', address_city: 'Hicksville' } }),
]

test('the classifier reply is checked field by field', () => {
  assert.deepEqual(parseIntent('{"intent":"payment","order_no":1040,"customer":null,"days":null}'), ask({ intent: 'payment', order_no: 1040 }))
  assert.deepEqual(parseIntent('<think>hmm</think> {"intent":"renewals_due","days":400}'), ask({ intent: 'renewals_due', days: 60 }))
  assert.deepEqual(parseIntent('{"intent":"delivery","order_no":"#1044"}'), ask({ intent: 'delivery', order_no: 1044 }))
  assert.deepEqual(parseIntent('{"intent":"drop_tables","customer":"x"}').intent, 'unknown')
  assert.deepEqual(parseIntent('no json here'), UNKNOWN_INTENT)
  assert.deepEqual(parseIntent('<think>cut off mid'), UNKNOWN_INTENT)
  // "it" is flagged, never filled in by the model; a named order wins over it
  assert.equal(parseIntent('{"intent":"renewal","uses_focus":true}').uses_focus, true)
  assert.equal(parseIntent('{"intent":"renewal","order_no":5,"uses_focus":true}').uses_focus, false)
})

test('questions are cleaned at the boundary', () => {
  assert.equal(cleanQuestion('  did 1040 pay  '), 'did 1040 pay')
  assert.equal(cleanQuestion(''), null)
  assert.equal(cleanQuestion('x'.repeat(301)), null)
})

test('the classifier instructions carry no customer data at all', () => {
  assert.match(buildIntentPrompt(true), /uses_focus: true if the question refers back/)
  assert.match(buildIntentPrompt(false), /uses_focus: always false/)
  for (const p of [buildIntentPrompt(true), buildIntentPrompt(false)]) assert.doesNotMatch(p, /Alvarez|Reyes|516-|Hoyer/)
})

test('today is the store’s day, whatever the device’s timezone', () => {
  // 03:30 UTC on Dec 9 is still Dec 8 in New York
  assert.equal(storeToday(new Date('2026-12-09T03:30:00Z')), '2026-12-08')
})

test('what needs you today: requests, today’s stops and overdue', () => {
  const a = answerIntent(ask({ intent: 'needs_today' }), orders, opts)
  assert.equal(a.text, '3 need you today: 1 request to approve, 1 stop today, 1 overdue.')
  assert.deepEqual(a.rows.map((r) => r.title), ['#1031 Sam Okafor', '#1044 Tom Reyes', '#1046 Dana Whitfield'])
  assert.equal(a.rows[0].tone, 'red')
  assert.match(a.rows[1].detail, /Delivery today, 2–4 PM/)
})

test('a quiet day still lists what is open', () => {
  const quiet = orders.filter((o) => ['o40', 'o39'].includes(o.id))
  const a = answerIntent(ask({ intent: 'needs_today' }), quiet, opts)
  assert.equal(a.text, 'Nothing is due today. 2 orders are open:')
  assert.deepEqual(a.rows.map((r) => r.title), ['#1039 Maria Lopez', '#1040 Margaret Alvarez'])
  assert.match(answerIntent(ask({ intent: 'needs_today' }), [], opts).text, /no orders are open/)
})

test('did they pay, by name or number, with money only for those who see it', () => {
  const byName = answerIntent(ask({ intent: 'payment', customer: 'margaret alvarez' }), orders, opts)
  assert.equal(byName.text, '#1040 Hoyer Lift: Yes, paid. Last billed Nov 15. Next due Dec 15 ($150).')
  assert.deepEqual(byName.focus, { order_id: 'o40', order_no: 1040, customer_id: 'c-mar', customer: 'Margaret Alvarez' })
  const noMoney = answerIntent(ask({ intent: 'payment', order_no: 1040 }), orders, { ...opts, showMoney: false })
  assert.doesNotMatch(noMoney.text, /\$/)
  assert.match(answerIntent(ask({ intent: 'payment', order_no: 1031 }), orders, opts).text, /Not yet: payment is unpaid/)
})

test('renewals for one order and for the week', () => {
  assert.equal(answerIntent(ask({ intent: 'renewal', order_no: 1040 }), orders, opts).text, '#1040 renews Dec 15 for $150. Last billed Nov 15.')
  assert.match(answerIntent(ask({ intent: 'renewal', order_no: 1044 }), orders, opts).text, /no monthly billing/)
  const week = answerIntent(ask({ intent: 'renewals_due' }), orders, opts)
  assert.equal(week.text, '1 renews this week:')
  assert.match(week.rows[0].detail, /renews Dec 15 · \$150/)
  assert.equal(answerIntent(ask({ intent: 'renewals_due', days: 3 }), orders, opts).text, 'Nothing renews in the next 3 days.')
})

test('was it delivered: done, scheduled, and the agreement', () => {
  assert.equal(answerIntent(ask({ intent: 'delivery', order_no: 1040 }), orders, opts).text, '#1040 Hoyer Lift: Yes. Delivered Nov 15 at 2:14 PM by Luis.')
  assert.equal(answerIntent(ask({ intent: 'delivery', order_no: 1044 }), orders, opts).text, '#1044 Hospital Bed: Not yet. Scheduled Dec 8, 2–4 PM with Luis. Agreement signed.')
})

test('a scheduled order whose stop has no date says exactly that', () => {
  const o = order({ id: 'o27', order_no: 1227, status: 'scheduled', deliveries: [{ leg_type: 'delivery', status: 'pending', scheduled_date: null, window_label: null, completed_at: null, driver: null }] })
  assert.equal(answerIntent(ask({ intent: 'delivery', order_no: 1227 }), [o], opts).text, '#1227 Hospital Bed: Not yet. It’s scheduled, but the stop has no date yet.')
})

test('the same order number at two stores answers for each, labelled', () => {
  const a = order({ id: 'w1', order_no: 77, status: 'active', payment_status: 'paid', location: { name: 'Woodbury' } })
  const b = order({ id: 's1', order_no: 77, status: 'active', payment_status: 'unpaid', location: { name: 'Syosset' } })
  const r = answerIntent(ask({ intent: 'payment', order_no: 77 }), [a, b], { ...opts, allStores: true })
  assert.match(r.text, /^#77 is at 2 stores\. Woodbury: .*Yes, paid\..* Syosset: .*Not yet/)
  assert.equal(r.rows.length, 2)
  assert.match(r.rows[0].detail, /Woodbury|Syosset/)
})

test('an overdue order with a stop today is counted once', () => {
  const o = order({ id: 'x', order_no: 5, status: 'overdue', deliveries: [{ leg_type: 'pickup', status: 'scheduled', scheduled_date: TODAY, window_label: null, completed_at: null, driver: null }] })
  const a = answerIntent(ask({ intent: 'needs_today' }), [o], opts)
  assert.equal(a.text, '1 needs you today: 1 overdue.')
  assert.equal(a.rows.length, 1)
})

test('long lists say how many there are', () => {
  const many = Array.from({ length: 9 }, (_, i) => order({ id: `m${i}`, order_no: 100 + i, status: 'active' }))
  assert.match(answerIntent(ask({ intent: 'open_orders' }), many, opts).text, /9 open orders .* Showing 6 of 9\.$/)
})

test('billing past due is shown, not hidden', () => {
  const o = order({ id: 'p', order_no: 6, status: 'active', recurring_charges: [{ amount: 90, status: 'active', next_due_date: '2026-12-01', last_billed_on: '2026-11-01' }] })
  assert.equal(answerIntent(ask({ intent: 'renewal', order_no: 6 }), [o], opts).text, '#6 billing is past due since Dec 1 for $90. Last billed Nov 1.')
  const week = answerIntent(ask({ intent: 'renewals_due' }), [o], opts)
  assert.equal(week.text, 'Nothing renews this week. But 1 is past due:')
})

test('deliveries: a failed stop is named, and a new stop wins over an old completed one', () => {
  const failed = order({ id: 'f', order_no: 8, status: 'scheduled', deliveries: [{ leg_type: 'delivery', status: 'failed', scheduled_date: '2026-12-03', window_label: null, completed_at: null, driver: null }] })
  assert.match(answerIntent(ask({ intent: 'delivery', order_no: 8 }), [failed], opts).text, /No\. The delivery on Dec 3 was marked failed\./)
  const redo = order({ id: 'r', order_no: 9, status: 'scheduled', deliveries: [
    { leg_type: 'delivery', status: 'completed', scheduled_date: '2026-11-01', window_label: null, completed_at: '2026-11-01T15:00:00Z', driver: null },
    { leg_type: 'delivery', status: 'scheduled', scheduled_date: '2026-12-10', window_label: '9–11 AM', completed_at: null, driver: null },
  ] })
  assert.match(answerIntent(ask({ intent: 'delivery', order_no: 9 }), [redo], opts).text, /Not yet\. Scheduled Dec 10, 9–11 AM\./)
})

test('a picked customer with no orders here says so instead of failing', () => {
  assert.match(answerIntent(ask({ intent: 'order_history' }), orders, { ...opts, customerId: 'gone' }).text, /That customer has no orders/)
})

test('two customers with one name: ask which, then answer for the one picked', () => {
  const which = answerIntent(ask({ intent: 'order_history', customer: 'Maria Lopez' }), orders, opts)
  assert.equal(which.text, '2 customers are named Maria Lopez. Which one?')
  assert.deepEqual(which.choices.map((c) => c.label).sort(), ['Maria Lopez · Hicksville · …4471', 'Maria Lopez · Syosset · …0912'])
  const picked = answerIntent(ask({ intent: 'order_history', customer: 'Maria Lopez' }), orders, { ...opts, customerId: 'c-ml2' })
  assert.equal(picked.text, '2 orders for Maria Lopez, newest first:')
  assert.deepEqual(picked.rows.map((r) => r.title), ['#1039 Maria Lopez', '#912 Maria Lopez'])
})

test('not found and unclear questions say so plainly', () => {
  assert.equal(answerIntent(ask({ intent: 'payment', order_no: 9999 }), orders, opts).text, 'I can’t find #9999 at Cottage Surgical.'.replace('’', "'"))
  assert.match(answerIntent(ask({ intent: 'payment', customer: 'Nobody Here' }), orders, opts).text, /No customer named Nobody Here/)
  assert.match(answerIntent(ask({ intent: 'payment' }), orders, opts).text, /order number or a name/)
  assert.match(answerIntent(UNKNOWN_INTENT, orders, opts).text, /what renews this week/)
})

test('open and overdue lists', () => {
  assert.match(answerIntent(ask({ intent: 'open_orders' }), orders, opts).text, /^4 open orders/)
  const late = answerIntent(ask({ intent: 'overdue_pickups' }), orders, opts)
  assert.deepEqual(late.rows.map((r) => r.title), ['#1031 Sam Okafor'])
})
