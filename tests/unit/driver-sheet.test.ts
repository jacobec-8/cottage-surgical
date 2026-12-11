import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDriverSheets, sheetPayment, sheetTime, type SheetStopBase } from '../../src/screens/delivery/driverSheet.ts'

const TODAY = '2026-12-10'
const MARCUS = { first_name: 'Marcus', last_name: 'Hill' }
const ANNA = { first_name: 'Anna', last_name: 'Bell' }

type Stop = SheetStopBase & { id: string }
const stop = (id: string, over: Partial<Stop> = {}): Stop => ({
  id,
  leg_type: 'delivery',
  status: 'scheduled',
  scheduled_date: TODAY,
  window_start: null,
  requires_driver: true,
  driver_id: 'marcus',
  driver: MARCUS,
  ...over,
})

const ids = (stops: readonly Stop[]) => stops.map((s) => s.id)

test('one sheet per driver: deliveries then pickups, each in time order', () => {
  const sheets = buildDriverSheets([
    stop('pm-delivery', { window_start: '16:00:00' }),
    stop('pickup', { leg_type: 'pickup', window_start: '13:00:00' }),
    stop('am-delivery', { window_start: '10:00:00' }),
    stop('anna', { driver_id: 'anna', driver: ANNA, window_start: '09:00:00' }),
  ], TODAY)
  assert.deepEqual(sheets.map((s) => s.driverName), ['Anna Bell', 'Marcus Hill'])
  const marcus = sheets[1]
  assert.deepEqual(ids(marcus.deliveries), ['am-delivery', 'pm-delivery'])
  assert.deepEqual(ids(marcus.pickups), ['pickup'])
  assert.deepEqual(ids(sheets[0].deliveries), ['anna'])
})

test('only today\'s driver stops that are not cancelled; untimed stops go last', () => {
  const sheets = buildDriverSheets([
    stop('tomorrow', { scheduled_date: '2026-12-11' }),
    stop('cancelled', { status: 'cancelled' }),
    stop('in-store', { leg_type: 'pickup', requires_driver: false }),
    stop('untimed'),
    stop('timed', { window_start: '08:00:00' }),
    stop('done', { status: 'completed', window_start: '09:00:00' }),
  ], TODAY)
  assert.equal(sheets.length, 1)
  assert.deepEqual(ids(sheets[0].deliveries), ['timed', 'done', 'untimed'])
  assert.deepEqual(sheets[0].pickups, [])
})

test('stops without a driver get their own sheet, last', () => {
  const sheets = buildDriverSheets([
    stop('none', { driver_id: null, driver: null }),
    stop('marcus'),
  ], TODAY)
  assert.deepEqual(sheets.map((s) => [s.driverId, s.driverName]), [['marcus', 'Marcus Hill'], [null, 'Not assigned']])
})

test('a driver whose name could not be read still gets their own sheet', () => {
  const sheets = buildDriverSheets([stop('hidden', { driver_id: 'x', driver: null })], TODAY)
  assert.deepEqual(sheets.map((s) => [s.driverId, s.driverName]), [['x', 'Driver']])
})

test('nothing today means no sheets', () => {
  assert.deepEqual(buildDriverSheets([stop('later', { scheduled_date: '2026-12-12' })], TODAY), [])
})

test('the sheet reads payment and time plainly', () => {
  assert.equal(sheetPayment('paid', 'online'), 'Paid online')
  assert.equal(sheetPayment('paid', 'in_store'), 'Paid in store')
  assert.equal(sheetPayment('unpaid', 'online'), 'Not paid')
  assert.equal(sheetTime({ window_start: '13:00:00', window_label: null }), '1:00 PM')
  assert.equal(sheetTime({ window_start: null, window_label: 'Morning' }), 'Morning')
  assert.equal(sheetTime({ window_start: null, window_label: null }), 'No time')
})
