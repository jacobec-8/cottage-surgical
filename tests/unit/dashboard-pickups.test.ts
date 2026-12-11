import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickupRows, weekRange, type PickupStop } from '../../src/screens/dashboard/pickups.ts'

// Thursday, as on the board.
const TODAY = '2026-12-10'

const stop = (over: Partial<PickupStop> = {}): PickupStop => ({
  id: 's1',
  status: 'scheduled',
  requires_driver: true,
  scheduled_date: TODAY,
  window_start: '13:00:00',
  window_label: null,
  address_line1: '418 Providence Rd',
  driver: { first_name: 'Marcus', last_name: 'Hill' },
  order: {
    id: 'o1',
    order_no: 1031,
    payment_status: 'paid',
    address_line1: '9 Order St',
    customer: { full_name: 'Ruth Alvarez' },
    rental_line_items: [{ quantity: 1, equipment: { name: 'Lift chair' } }],
  },
  ...over,
})

test('this week runs Monday to Sunday', () => {
  assert.deepEqual(weekRange('2026-12-10'), { start: '2026-12-07', end: '2026-12-13' })
  assert.deepEqual(weekRange('2026-12-07'), { start: '2026-12-07', end: '2026-12-13' })
  assert.deepEqual(weekRange('2026-12-13'), { start: '2026-12-07', end: '2026-12-13' })
  // Across a month and a year.
  assert.deepEqual(weekRange('2027-01-01'), { start: '2026-12-28', end: '2027-01-03' })
})

test('a row: time and day, customer and order, equipment · address · driver, status', () => {
  const [row] = pickupRows([stop()], 'today', TODAY)
  assert.deepEqual(row, {
    id: 's1', orderId: 'o1', orderNo: 1031, name: 'Ruth Alvarez', time: '1:00 PM', day: 'Today',
    detail: 'Lift chair · 418 Providence Rd · Marcus Hill', pill: { label: 'Pickup scheduled', tone: 'blue' }, late: false,
  })
})

test('today shows only today; this week adds the rest of Monday to Sunday', () => {
  const stops = [
    stop({ id: 'today' }),
    stop({ id: 'sat', scheduled_date: '2026-12-12', window_start: '16:00:00' }),
    stop({ id: 'sun', scheduled_date: '2026-12-13' }),
    stop({ id: 'next-mon', scheduled_date: '2026-12-14' }),
  ]
  assert.deepEqual(pickupRows(stops, 'today', TODAY).map((r) => r.id), ['today'])
  const week = pickupRows(stops, 'week', TODAY)
  assert.deepEqual(week.map((r) => r.id), ['today', 'sat', 'sun'])
  assert.equal(week[1].day, 'Sat, Dec 12')
  assert.equal(week[1].time, '4:00 PM')
})

test('late pickups come first, flagged red, in both views', () => {
  const stops = [
    stop({ id: 'today' }),
    stop({ id: 'late-tue', scheduled_date: '2026-12-08' }),
    stop({ id: 'late-last-week', scheduled_date: '2026-12-01' }),
  ]
  for (const range of ['today', 'week'] as const) {
    const rows = pickupRows(stops, range, TODAY)
    assert.deepEqual(rows.map((r) => r.id), ['late-last-week', 'late-tue', 'today'], range)
    assert.equal(rows[0].late, true)
    assert.deepEqual(rows[0].pill, { label: 'Pickup late', tone: 'red' })
    assert.equal(rows[1].day, 'Tue, Dec 8')
    assert.equal(rows[2].late, false)
  }
})

test('done, cancelled and undated stops are left out', () => {
  const stops = [
    stop({ id: 'done', status: 'completed', scheduled_date: '2026-12-08' }),
    stop({ id: 'cancelled', status: 'cancelled' }),
    stop({ id: 'no-date', status: 'pending', scheduled_date: null }),
    stop({ id: 'no-order', order: null }),
  ]
  assert.deepEqual(pickupRows(stops, 'week', TODAY), [])
})

test('time order within a day; stops with no time go last', () => {
  const stops = [
    stop({ id: 'none', window_start: null }),
    stop({ id: 'pm', window_start: '15:30:00' }),
    stop({ id: 'am', window_start: '09:00:00' }),
  ]
  const rows = pickupRows(stops, 'today', TODAY)
  assert.deepEqual(rows.map((r) => r.id), ['am', 'pm', 'none'])
  assert.equal(rows[2].time, 'No time set')
})

test('falls back to the order address, a named window, and no driver yet', () => {
  const [row] = pickupRows([stop({ address_line1: null, driver: null, window_start: null, window_label: 'Morning' })], 'today', TODAY)
  assert.equal(row.detail, 'Lift chair · 9 Order St · No driver yet')
  assert.equal(row.time, 'Morning')
})

test('on the way keeps its own status', () => {
  const [row] = pickupRows([stop({ status: 'en_route' })], 'today', TODAY)
  assert.deepEqual(row.pill, { label: 'On the way', tone: 'blue' })
})

test('a customer collecting in store: no address or driver, and unpaid pays at the counter', () => {
  const order = { ...stop().order!, payment_status: 'unpaid', rental_line_items: [{ quantity: 2, equipment: { name: 'Walker' } }] }
  const [row] = pickupRows([stop({ requires_driver: false, driver: null, order })], 'today', TODAY)
  assert.equal(row.detail, 'Walker +1 · Pays at the counter')
  assert.deepEqual(row.pill, { label: 'In-store pickup', tone: 'blue' })
  const [paid] = pickupRows([stop({ requires_driver: false, driver: null })], 'today', TODAY)
  assert.equal(paid.detail, 'Lift chair')
})
