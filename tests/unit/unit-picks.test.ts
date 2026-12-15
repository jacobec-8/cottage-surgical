import assert from 'node:assert/strict'
import test from 'node:test'
import {
  allUnitIds, choiceDetail, choiceNote, isUnitRefusal, keepChosen, missingUnitProblems, pieceHolding, piecesFor,
  takenElsewhere, unitFieldName, unitIdsFor, unitRefusalMessage, withChoice, withoutUnit, type ChosenUnit,
} from '../../src/lib/unitPicks.ts'
import { pieceItems, requestPieces } from '../../src/screens/requests/requestPieces.ts'

const chair = { key: 'chair', itemId: 'chair', itemName: 'Wheelchair', quantity: 2, serialized: true }
const pads = { key: 'pads', itemId: 'pads', itemName: 'Bed Rail Pads', quantity: 3, serialized: false }
const unit = (id: string, how: ChosenUnit['how'] = 'list'): ChosenUnit => ({ unitId: id, label: id.toUpperCase(), serial: null, how })

test('each piece of a unit-tracked item needs a unit; bulk items need none', () => {
  const pieces = piecesFor([chair, pads])
  assert.deepEqual(pieces.map((p) => [p.key, p.index, p.count]), [['chair:1', 1, 2], ['chair:2', 2, 2]])
})

test('pieces are numbered per product across lines', () => {
  const pieces = piecesFor([{ ...chair, key: 'a', quantity: 1 }, { ...chair, key: 'b', quantity: 1 }])
  assert.deepEqual(pieces.map((p) => `${p.itemName} ${p.index} of ${p.count}`), ['Wheelchair 1 of 2', 'Wheelchair 2 of 2'])
})

test('saving is blocked while any piece has no unit, naming the piece', () => {
  const pieces = piecesFor([chair])
  const found = missingUnitProblems(pieces, { 'chair:1': unit('wc-3') })
  assert.equal(found.length, 1)
  assert.equal(found[0].field, unitFieldName('chair:2'))
  assert.equal(found[0].message, 'Wheelchair (unit 2 of 2) has no unit. Scan it or choose it from the list.')
  assert.deepEqual(missingUnitProblems(pieces, { 'chair:1': unit('wc-3'), 'chair:2': unit('wc-2') }), [])
})

test('a lower quantity drops the unit of the piece that went away', () => {
  const chosen = { 'chair:1': unit('wc-3'), 'chair:2': unit('wc-2') }
  const kept = keepChosen(chosen, piecesFor([{ ...chair, quantity: 1 }]))
  assert.deepEqual(Object.keys(kept), ['chair:1'])
  const same = keepChosen(chosen, piecesFor([chair]))
  assert.equal(same, chosen, 'nothing dropped keeps the same object, so no re-render loop')
})

test('setting and clearing a unit returns new choices and leaves the old ones alone', () => {
  const before = { 'chair:1': unit('wc-3') }
  const after = withChoice(before, 'chair:2', unit('wc-2'))
  assert.deepEqual(Object.keys(after).sort(), ['chair:1', 'chair:2'])
  assert.deepEqual(Object.keys(before), ['chair:1'])
  assert.deepEqual(Object.keys(withChoice(after, 'chair:1', null)), ['chair:2'])
})

test('one unit cannot be set on two pieces, and the list leaves out units set elsewhere', () => {
  const pieces = piecesFor([chair])
  const chosen = { 'chair:1': unit('wc-3') }
  assert.equal(pieceHolding(chosen, pieces, 'wc-3', 'chair:2')?.index, 1)
  assert.equal(pieceHolding(chosen, pieces, 'wc-3', 'chair:1'), null)
  assert.deepEqual([...takenElsewhere(chosen, 'chair:2')], ['wc-3'])
  assert.deepEqual([...takenElsewhere(chosen, 'chair:1')], [])
})

test('the server gets the chosen unit ids in piece order', () => {
  const pieces = piecesFor([chair, { ...chair, key: 'bed', itemId: 'bed', itemName: 'Bed', quantity: 1 }])
  const chosen = { 'chair:2': unit('wc-2'), 'chair:1': unit('wc-3'), 'bed:1': unit('bed-1') }
  assert.deepEqual(unitIdsFor('chair', pieces, chosen), ['wc-3', 'wc-2'])
  assert.deepEqual(allUnitIds(pieces, chosen), ['wc-3', 'wc-2', 'bed-1'])
})

test('unit refusals read plainly', () => {
  assert.ok(isUnitRefusal({ reason: 'unit_needed' }))
  assert.ok(!isUnitRefusal({ reason: 'out_of_stock' }))
  assert.equal(unitRefusalMessage({ reason: 'unit_needed', name: 'Wheelchair' }),
    'Set the unit for every Wheelchair first. Scan it or choose it from the list.')
  assert.equal(unitRefusalMessage({ reason: 'unit_unavailable', unit_label: 'WC-3', order_no: 1214 }),
    'WC-3 is already on order #1214. Choose another unit.')
  assert.equal(unitRefusalMessage({ reason: 'unit_unavailable', unit_label: 'WC-3', status: 'maintenance', order_no: null }),
    'WC-3 is maintenance, so it can’t go on an order. Choose another unit.')
  assert.equal(unitRefusalMessage({ reason: 'wrong_product', unit_label: 'BED-1', product: 'Hospital Bed' }),
    'BED-1 is a Hospital Bed, not the item it was chosen for.')
  assert.match(unitRefusalMessage({ reason: 'unit_repeated' }), /chosen twice/)
})

test('a list choice shows when it came in, or that the order already holds it', () => {
  assert.equal(choiceNote({ in_since: '2025-02-14', held_here: false }), 'In since Feb 2025')
  assert.equal(choiceNote({ in_since: '2025-02-14', held_here: true }), 'Held for this order')
  assert.equal(choiceNote({ in_since: null, held_here: false }), '')
  assert.equal(choiceDetail({ asset_tag: 'WC-3', serial_number: '3920-A', condition_notes: 'Footrests replaced' }), 'SN 3920-A · Footrests replaced')
  assert.equal(choiceDetail({ asset_tag: 'WC-14', serial_number: null, condition_notes: null }), 'No serial recorded')
})

test('a request needs a unit for every piece of its unit-tracked lines', () => {
  const lines = [
    { id: 'l1', quantity: 2, equipment_item_id: 'chair', equipment: { name: 'Wheelchair', is_serialized: true } },
    { id: 'l2', quantity: 1, equipment_item_id: 'pads', equipment: { name: 'Pads', is_serialized: false } },
    { id: 'l3', quantity: 1, equipment_item_id: 'bed', equipment: { name: 'Bed', is_serialized: true } },
  ]
  const pieces = requestPieces(lines)
  assert.deepEqual(pieces.map((p) => p.key), ['l1:1', 'l1:2', 'l3:1'])
  assert.deepEqual(pieceItems(pieces), [{ itemId: 'chair', itemName: 'Wheelchair' }, { itemId: 'bed', itemName: 'Bed' }])
})

test('a unit the server refused is cleared from its box so staff choose again', () => {
  const chosen = { 'chair:1': unit('wc-3'), 'chair:2': unit('wc-2') }
  assert.deepEqual(Object.keys(withoutUnit(chosen, 'wc-3')), ['chair:2'])
  assert.equal(withoutUnit(chosen, null), chosen)
  assert.equal(withoutUnit(chosen, 'wc-9'), chosen)
})
