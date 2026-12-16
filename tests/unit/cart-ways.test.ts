import assert from 'node:assert/strict'
import test from 'node:test'
import { addLine, cartGroups, effectiveWay, lineKey, removeLine, setLineQty, setLineWay, type WayItem } from '../../src/lib/cartWays.ts'

const base = (over: Partial<WayItem> = {}): WayItem => ({
  id: 'chair', mode: 'rent', qty: 1, delivery_enabled: true,
  pickup_locations: [{ id: 'cottage', name: 'Cottage Surgical' }, { id: 'arlo', name: 'Arlo Drug' }], ...over,
})

test('an item keeps its own way; without one it is delivered, or picked up when it can only be picked up', () => {
  assert.deepEqual(effectiveWay(base()), { method: 'delivery' })
  assert.deepEqual(effectiveWay(base({ way: 'pickup', pickup_location_id: 'arlo', pickup_location_name: 'Arlo Drug' })),
    { method: 'pickup', locationId: 'arlo', locationName: 'Arlo Drug' })
  assert.deepEqual(effectiveWay(base({ delivery_enabled: false })), { method: 'pickup', locationId: 'cottage', locationName: 'Cottage Surgical' })
  assert.deepEqual(effectiveWay(base({ way: 'pickup' })), { method: 'delivery' }, 'pickup without a pharmacy falls back to delivery')
})

test('the same product picked up and delivered stays two lines; the same way adds to the line', () => {
  let items: WayItem[] = []
  items = addLine(items, base())
  items = addLine(items, base({ way: 'pickup', pickup_location_id: 'cottage', pickup_location_name: 'Cottage Surgical' }))
  items = addLine(items, base())
  assert.equal(items.length, 2)
  assert.deepEqual(items.map((i) => [lineKey(i), i.qty]), [['chair|rent|delivery', 2], ['chair|rent|pickup:cottage', 1]])
})

test('changing a line\'s way moves only that line, and joins a matching line', () => {
  const start = [base({ qty: 2 }), base({ way: 'pickup', pickup_location_id: 'cottage', pickup_location_name: 'Cottage Surgical' })]
  const moved = setLineWay(start, 'chair|rent|delivery', { method: 'pickup', locationId: 'arlo', locationName: 'Arlo Drug' })
  assert.deepEqual(moved.map((i) => [lineKey(i), i.qty]), [['chair|rent|pickup:arlo', 2], ['chair|rent|pickup:cottage', 1]])
  const joined = setLineWay(moved, 'chair|rent|pickup:arlo', { method: 'pickup', locationId: 'cottage', locationName: 'Cottage Surgical' })
  assert.deepEqual(joined.map((i) => [lineKey(i), i.qty]), [['chair|rent|pickup:cottage', 3]])
  assert.equal(start[0].qty, 2, 'the old list is untouched')
})

test('quantity and removal act on one line only', () => {
  const items = [base(), base({ way: 'pickup', pickup_location_id: 'cottage', pickup_location_name: 'Cottage Surgical' })]
  assert.deepEqual(setLineQty(items, 'chair|rent|pickup:cottage', 25).map((i) => i.qty), [1, 20])
  assert.deepEqual(removeLine(items, 'chair|rent|delivery').map(lineKey), ['chair|rent|pickup:cottage'])
})

test('groups: delivery first, then each pickup pharmacy by name; one group when everything goes one way', () => {
  const items = [
    base({ id: 'bed', way: 'pickup', pickup_location_id: 'cottage', pickup_location_name: 'Cottage Surgical' }),
    base({ id: 'oxygen' }),
    base({ id: 'scooter', way: 'pickup', pickup_location_id: 'arlo', pickup_location_name: 'Arlo Drug' }),
  ]
  assert.deepEqual(cartGroups(items).map((g) => [g.key, g.items.map((i) => i.id)]),
    [['delivery', ['oxygen']], ['pickup:arlo', ['scooter']], ['pickup:cottage', ['bed']]])
  assert.deepEqual(cartGroups([base({ id: 'a' }), base({ id: 'b' })]).map((g) => g.key), ['delivery'])
  assert.deepEqual(cartGroups([]), [])
})
