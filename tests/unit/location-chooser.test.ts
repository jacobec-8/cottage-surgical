import assert from 'node:assert/strict'
import test from 'node:test'
import {
  deliveryPharmacy,
  distanceText,
  fulfillmentExtras,
  nearestPharmacy,
  normalizeZip,
  pickupPharmacy,
  readStoreParam,
  servesZip,
  withinRadius,
  withoutStoreParam,
  type ItemOffer,
  type OfferPharmacy,
  type Visitor,
} from '../../src/lib/locationChooser.ts'

const pharmacy = (over: Partial<OfferPharmacy>): OfferPharmacy => ({
  id: 'x', slug: 'x', name: 'X', city: 'Town', phone: '(516) 000-0000', distance_mi: 1,
  delivers_here: true, stocks: true, in_stock: true, pickup: true,
  pickup_price: 75, delivery_price: 75, sale_price: null, ...over,
})

const arlo = pharmacy({ id: 'arlo', slug: 'arlo-drug-1', name: 'Arlo Drug', city: 'Massapequa Park', phone: '(516) 798-9444', distance_mi: 0 })
const moby = pharmacy({ id: 'moby', slug: 'moby-drugs-1', name: 'Moby Drugs', city: 'Farmingdale', distance_mi: 3.5, in_stock: false })
const cottage = pharmacy({ id: 'cottage', slug: 'cottage-surgical-woodbury', name: 'Cottage Surgical', city: 'Woodbury', distance_mi: 9.6, pickup_price: 70 })

const offer = (over: Partial<ItemOffer> = {}): ItemOffer => ({
  ok: true, zip: '11762', zip_known: true, delivery: { location_id: 'cottage' }, pharmacies: [arlo, moby, cottage], ...over,
})

test('a ZIP is five digits, a ZIP+4 keeps the first five, anything else is no ZIP', () => {
  assert.equal(normalizeZip(' 11762 '), '11762')
  assert.equal(normalizeZip('11762-2784'), '11762')
  assert.equal(normalizeZip('1176'), null)
  assert.equal(normalizeZip('abcde'), null)
  assert.equal(normalizeZip(null), null)
})

test('a pharmacy link reads ?store= and says whether it came from a location page', () => {
  assert.deepEqual(readStoreParam('?store=arlo-drug-1'), { slug: 'arlo-drug-1', entry: 'pharmacy_link' })
  assert.deepEqual(readStoreParam('?q=bed&store=arlo-drug-1&from=location'), { slug: 'arlo-drug-1', entry: 'location_page' })
  assert.equal(readStoreParam('?store='), null)
  assert.equal(readStoreParam(''), null)
  assert.equal(withoutStoreParam('/product/bed', '?store=arlo&from=location&q=bed'), '/product/bed?q=bed')
  assert.equal(withoutStoreParam('/', '?store=arlo'), '/')
})

test('delivery names the pharmacy checkout would use', () => {
  assert.equal(deliveryPharmacy(offer())?.name, 'Cottage Surgical')
  assert.equal(deliveryPharmacy(offer({ delivery: { reason: 'outside_delivery_area' } })), null)
  assert.equal(deliveryPharmacy(offer({ delivery: null })), null)
})

test('pickup: your pharmacy if it has it, else the nearest that has it, else your pharmacy anyway', () => {
  assert.equal(pickupPharmacy(offer(), 'arlo')?.name, 'Arlo Drug')
  assert.equal(pickupPharmacy(offer(), 'moby')?.name, 'Arlo Drug', 'Moby is out of stock, Arlo is nearest with stock')
  assert.equal(pickupPharmacy(offer(), null)?.name, 'Arlo Drug')
  const none = offer({ pharmacies: [{ ...arlo, in_stock: false }, moby] })
  assert.equal(pickupPharmacy(none, 'moby')?.name, 'Moby Drugs')
  assert.equal(pickupPharmacy(offer({ pharmacies: [{ ...arlo, pickup: false }] }), 'arlo'), null)
})

test('the nearest pharmacy and whether anyone serves the ZIP', () => {
  assert.equal(nearestPharmacy(offer())?.name, 'Arlo Drug')
  assert.equal(nearestPharmacy(offer({ pharmacies: [] })), null)
  assert.equal(servesZip(offer()), true)
  assert.equal(servesZip(offer({ pharmacies: [{ ...arlo, delivers_here: false }] })), false)
  assert.equal(servesZip(offer({ zip_known: false })), false)
})

test('the panel keeps pharmacies within the chosen distance; an unknown distance stays', () => {
  const unknown = { ...cottage, distance_mi: null }
  assert.deepEqual(withinRadius([arlo, moby, cottage, unknown], 5).map((p) => p.id), ['arlo', 'moby', 'cottage'])
  assert.equal(distanceText(0), '0 mi')
  assert.equal(distanceText(3.46), '3.5 mi')
  assert.equal(distanceText(null), '')
})

test('checkout is told the visitor ZIP, their pharmacy and where they came from', () => {
  const visitor: Visitor = {
    zip: '11762', zipConfirmed: true, promptSeen: true, fulfillment: 'delivery',
    pharmacy: { id: 'arlo', slug: 'arlo-drug-1', name: 'Arlo Drug', phone: null }, entry: 'pharmacy_link', referredId: 'arlo',
  }
  assert.deepEqual(fulfillmentExtras(visitor), {
    preferred_location_id: 'arlo', entry_source: 'pharmacy_link', referred_location_id: 'arlo', visitor_zip: '11762',
  })
  assert.deepEqual(fulfillmentExtras({ ...visitor, pharmacy: null, entry: 'organic', referredId: null, zip: null }), {
    preferred_location_id: null, entry_source: 'organic', referred_location_id: null, visitor_zip: null,
  })
})
