import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterByDate, inDateRange, weekBounds } from '../../src/screens/delivery/dateFilter.ts'
import { dayHeading, groupByDay, longDate, shortDate } from '../../src/screens/delivery/stopDays.ts'
import { startDayNote, startsLater } from '../../src/screens/delivery/startDay.ts'
import { driverTimeLabel, stopStatusText } from '../../src/screens/delivery/stopLabels.ts'
import { sortStops } from '../../src/screens/delivery/stopStatus.ts'

// Thursday, December 10, 2026 (store time). Its week runs Mon Dec 7 to Sun Dec 13.
const TODAY = '2026-12-10'

type Stop = { id: string; status: string; scheduled_date: string | null; window_start: string | null }
const stop = (id: string, scheduled_date: string | null, over: Partial<Stop> = {}): Stop =>
  ({ id, status: 'scheduled', scheduled_date, window_start: null, ...over })

const ids = (stops: readonly Stop[]) => stops.map((s) => s.id)

const STOPS: readonly Stop[] = [
  stop('late', '2026-12-08'),
  stop('undated', null, { status: 'pending' }),
  stop('today', TODAY),
  stop('friday', '2026-12-11'),
  stop('sunday', '2026-12-13'),
  stop('next-monday', '2026-12-14'),
  stop('far', '2027-01-04'),
]

test('a week runs Monday to Sunday around the given day', () => {
  assert.deepEqual(weekBounds(TODAY), { start: '2026-12-07', end: '2026-12-13' })
  assert.deepEqual(weekBounds('2026-12-07'), { start: '2026-12-07', end: '2026-12-13' })
  assert.deepEqual(weekBounds('2026-12-13'), { start: '2026-12-07', end: '2026-12-13' })
  // Across a month and a year end.
  assert.deepEqual(weekBounds('2027-01-01'), { start: '2026-12-28', end: '2027-01-03' })
})

test('Today is today, anything late, and stops still needing a date', () => {
  assert.deepEqual(ids(filterByDate(STOPS, 'today', TODAY)), ['late', 'undated', 'today'])
})

test('This week adds the rest of the week to Sunday, still with late and undated stops', () => {
  assert.deepEqual(ids(filterByDate(STOPS, 'week', TODAY)), ['late', 'undated', 'today', 'friday', 'sunday'])
})

test('All dates is every open stop', () => {
  assert.deepEqual(ids(filterByDate(STOPS, 'all', TODAY)), ids(STOPS))
})

test('a finished stop from an earlier day is not late, so Today leaves it out', () => {
  assert.equal(inDateRange(stop('done', '2026-12-08', { status: 'completed' }), 'today', TODAY), false)
  assert.equal(inDateRange(stop('later-this-week', '2026-12-12'), 'today', TODAY), false)
})

test('filtering returns a new list and leaves the input alone', () => {
  const input = [...STOPS]
  const out = filterByDate(input, 'today', TODAY)
  assert.notEqual(out, input)
  assert.deepEqual(ids(input), ids(STOPS))
})

test('stops run late first, then undated, then earliest date and time', () => {
  const sorted = sortStops([
    stop('fri-late-morning', '2026-12-11', { window_start: '11:30:00' }),
    stop('today-pm', TODAY, { window_start: '16:00:00' }),
    stop('undated', null, { status: 'pending' }),
    stop('today-am', TODAY, { window_start: '10:00:00' }),
    stop('late', '2026-12-09'),
  ], TODAY)
  assert.deepEqual(ids(sorted), ['late', 'undated', 'today-am', 'today-pm', 'fri-late-morning'])
})

test('day headings name today, then each date', () => {
  assert.equal(dayHeading(TODAY, TODAY), 'Today · Thu, Dec 10')
  assert.equal(dayHeading('2026-12-11', TODAY), 'Fri, Dec 11')
  assert.equal(dayHeading(null, TODAY), 'No date set')
  assert.equal(shortDate('2026-12-12'), 'Sat, Dec 12')
  assert.equal(longDate(TODAY), 'Thursday, December 10, 2026')
})

test('sorted stops are grouped under one heading per day, in order', () => {
  const sorted = sortStops(filterByDate(STOPS, 'week', TODAY), TODAY)
  const groups = groupByDay(sorted, TODAY)
  assert.deepEqual(groups.map((g) => g.heading), ['Tue, Dec 8', 'No date set', 'Today · Thu, Dec 10', 'Fri, Dec 11', 'Sun, Dec 13'])
  assert.deepEqual(groups.map((g) => ids(g.stops)), [['late'], ['undated'], ['today'], ['friday'], ['sunday']])
})

test('stops on the same day share a group', () => {
  const groups = groupByDay([stop('a', TODAY), stop('b', TODAY), stop('c', '2026-12-11')], TODAY)
  assert.deepEqual(groups.map((g) => ids(g.stops)), [['a', 'b'], ['c']])
  assert.deepEqual(groupByDay([], TODAY), [])
})

test('a driver can start a stop on its day or after it, never before', () => {
  assert.equal(startsLater({ scheduled_date: '2026-12-11' }, TODAY), true)
  assert.equal(startsLater({ scheduled_date: TODAY }, TODAY), false)
  assert.equal(startsLater({ scheduled_date: '2026-12-09' }, TODAY), false)
  assert.equal(startsLater({ scheduled_date: null }, TODAY), false)
  assert.equal(startDayNote('2026-12-11'), 'Starts on Fri, Dec 11. If it\'s going today, ask the store to move it.')
})

test('stop statuses read plainly, pickups say Pickup scheduled', () => {
  assert.equal(stopStatusText({ status: 'scheduled', leg_type: 'pickup', requires_driver: true }), 'Pickup scheduled')
  assert.equal(stopStatusText({ status: 'scheduled', leg_type: 'delivery', requires_driver: true }), 'Scheduled')
  assert.equal(stopStatusText({ status: 'scheduled', leg_type: 'pickup', requires_driver: false }), 'Scheduled')
  assert.equal(stopStatusText({ status: 'en_route', leg_type: 'delivery', requires_driver: true }), 'On the way')
  assert.equal(stopStatusText({ status: 'pending', leg_type: 'delivery', requires_driver: true }), 'Needs scheduling')
  assert.equal(stopStatusText({ status: 'completed', leg_type: 'delivery', requires_driver: true }), 'Completed')
})

test('a driver sees the time today, the weekday this week, the date beyond it', () => {
  assert.equal(driverTimeLabel(TODAY, '10:00:00', TODAY), '10:00 AM')
  assert.equal(driverTimeLabel('2026-12-11', '11:30:00', TODAY), 'Fri 11:30 AM')
  assert.equal(driverTimeLabel('2026-12-21', '09:00:00', TODAY), 'Dec 21 · 9:00 AM')
  assert.equal(driverTimeLabel(TODAY, null, TODAY), 'Today')
  assert.equal(driverTimeLabel('2026-12-11', null, TODAY), 'Fri')
  assert.equal(driverTimeLabel(null, null, TODAY), 'No date set')
})
