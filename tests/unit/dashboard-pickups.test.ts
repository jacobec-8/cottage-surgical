import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickupRows, weekRange, type EndingRental, type PickupStop } from '../../src/screens/dashboard/pickups.ts'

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

test('done and cancelled stops, and stops with no order, are left out', () => {
  const stops = [
    stop({ id: 'done', status: 'completed', scheduled_date: '2026-12-08' }),
    stop({ id: 'cancelled', status: 'cancelled' }),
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

const ending = (over: Partial<EndingRental> = {}): EndingRental => ({
  id: 'r1',
  order_no: 1040,
  end_date: '2026-12-12',
  address_line1: '77 Queens Rd W',
  customer: { full_name: 'Grace Lin' },
  rental_line_items: [{ quantity: 1, equipment: { name: 'Knee scooter' } }],
  deliveries: [],
  ...over,
})

test('pickups with no date: in both views, after late rows and before dated ones, amber', () => {
  const stops = [
    stop({ id: 'today' }),
    stop({ id: 'late', scheduled_date: '2026-12-08' }),
    stop({ id: 'no-date', status: 'pending', scheduled_date: null, window_start: null }),
  ]
  for (const range of ['today', 'week'] as const) {
    const rows = pickupRows(stops, range, TODAY)
    assert.deepEqual(rows.map((r) => r.id), ['late', 'no-date', 'today'], range)
    assert.deepEqual(rows[1].pill, { label: 'Needs a date', tone: 'yellow' })
    assert.equal(rows[1].late, false)
    assert.equal(rows[1].time, 'No date')
    assert.equal(rows[1].day, '')
  }
})

test('rentals ending with no pickup booked: book the pickup, when the end date is in range', () => {
  const [row] = pickupRows([], 'week', TODAY, [ending()])
  assert.deepEqual(row, {
    id: 'ends:r1', orderId: 'r1', orderNo: 1040, name: 'Grace Lin', time: 'Rental ends', day: 'Sat, Dec 12',
    detail: 'Knee scooter · 77 Queens Rd W', pill: { label: 'Book the pickup', tone: 'yellow' }, late: false,
  })
  assert.deepEqual(pickupRows([], 'today', TODAY, [ending()]), [])
  assert.equal(pickupRows([], 'today', TODAY, [ending({ end_date: TODAY })])[0].day, 'Today')
  // Next week, or no end date: not yet.
  assert.deepEqual(pickupRows([], 'week', TODAY, [ending({ end_date: '2026-12-14' }), ending({ end_date: null })]), [])
})

test('a rental already past its end date goes with the late rows, in both views', () => {
  for (const range of ['today', 'week'] as const) {
    const rows = pickupRows([stop({ id: 'today' }), stop({ id: 'late', scheduled_date: '2026-12-08' })], range, TODAY,
      [ending({ id: 'was-due', end_date: '2026-12-02' })])
    assert.deepEqual(rows.map((r) => r.id), ['ends:was-due', 'late', 'today'], range)
    assert.equal(rows[0].late, true)
    assert.deepEqual(rows[0].pill, { label: 'Book the pickup', tone: 'yellow' })
  }
})

test('book the pickup only while no return pickup is booked (same rule as before)', () => {
  const booked = { leg_type: 'pickup', requires_driver: true, status: 'scheduled' }
  assert.deepEqual(pickupRows([], 'week', TODAY, [ending({ deliveries: [booked] })]), [])
  // A finished or cancelled return, a delivery, or an in-store collection doesn't count as booked.
  const notBooked = [
    { ...booked, status: 'completed' }, { ...booked, status: 'cancelled' },
    { leg_type: 'delivery', requires_driver: true, status: 'scheduled' }, { ...booked, requires_driver: false },
  ]
  assert.equal(pickupRows([], 'week', TODAY, [ending({ deliveries: notBooked })]).length, 1)
})

test('ending rentals sort by end date among the dated stops', () => {
  const stops = [stop({ id: 'thu' }), stop({ id: 'sun', scheduled_date: '2026-12-13' })]
  const rows = pickupRows(stops, 'week', TODAY, [ending({ id: 'sat' })])
  assert.deepEqual(rows.map((r) => r.id), ['thu', 'ends:sat', 'sun'])
})
