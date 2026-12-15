import assert from 'node:assert/strict'
import test from 'node:test'
import {
  directionsUrl,
  fullAddress,
  hoursLines,
  locationHref,
  mapEmbedUrl,
  priceLines,
  productHref,
  telHref,
  type LocationProduct,
  type WebsiteLocation,
} from '../../src/lib/locations.ts'

const cottage: WebsiteLocation = {
  id: '8c0035a4-7083-4d71-9bd9-f4cbd9d064d5',
  slug: 'cottage-surgical-woodbury',
  name: 'Cottage Surgical',
  address_line1: '8285 Jericho Tpke',
  address_line2: null,
  address_city: 'Woodbury',
  address_state: 'NY',
  address_zip: '11797',
  phone: '516-367-9030 ext 4',
  instructions: 'Bring your order confirmation and a photo ID.',
  fulfillment_mode: 'pickup_and_delivery',
  review_url: null,
  opening_hours: 'Mon–Fri 9 AM – 6 PM\nSaturday 10 AM – 5 PM\n\nSunday 9 AM – 12 PM ',
  products: [],
}

const bed: LocationProduct = {
  id: '84563f66-5dae-4193-a63c-12b880432efb',
  name: 'Hospital Bed',
  category: 'bedroom',
  image_url: null,
  shopify_handle: null,
  is_rentable: true,
  is_purchasable: false,
  pickup: false,
  delivery: true,
  pickup_rental_price: 200,
  delivery_rental_price: 200,
  sale_price: null,
}

test('the address reads as one line, with the second line when there is one', () => {
  assert.equal(fullAddress(cottage), '8285 Jericho Tpke, Woodbury, NY 11797')
  assert.equal(fullAddress({ ...cottage, address_line2: 'Suite 2' }), '8285 Jericho Tpke, Suite 2, Woodbury, NY 11797')
})

test('hours come one line per entry, blank lines and spaces dropped', () => {
  assert.deepEqual(hoursLines(cottage.opening_hours), ['Mon–Fri 9 AM – 6 PM', 'Saturday 10 AM – 5 PM', 'Sunday 9 AM – 12 PM'])
  assert.deepEqual(hoursLines(null), [])
  assert.deepEqual(hoursLines('  \n '), [])
})

test('map and directions point at the address', () => {
  assert.equal(directionsUrl(cottage), 'https://www.google.com/maps/dir/?api=1&destination=8285%20Jericho%20Tpke%2C%20Woodbury%2C%20NY%2011797')
  assert.equal(mapEmbedUrl(cottage), 'https://www.google.com/maps?q=8285%20Jericho%20Tpke%2C%20Woodbury%2C%20NY%2011797&output=embed')
})

test('the call link dials the number and its extension', () => {
  assert.equal(telHref('516-367-9030 ext 4'), 'tel:+15163679030,4')
  assert.equal(telHref('(718) 249-0670'), 'tel:+17182490670')
  assert.equal(telHref(null), null)
  assert.equal(telHref('call us'), null)
})

test('links use the slug and the product handle, else the product id', () => {
  assert.equal(locationHref(cottage), '/our-locations/cottage-surgical-woodbury')
  assert.equal(productHref(bed), '/product/84563f66-5dae-4193-a63c-12b880432efb')
  assert.equal(productHref({ ...bed, shopify_handle: 'hospital-bed' }), '/product/hospital-bed')
})

test('prices show what this location charges, exact to the cent', () => {
  assert.deepEqual(priceLines(bed), ['$200/mo delivered'])
  assert.deepEqual(
    priceLines({ ...bed, pickup: true, pickup_rental_price: 199.99, is_purchasable: true, sale_price: 42 }),
    ['$199.99/mo pickup', '$200/mo delivered', '$42 to buy'],
  )
  assert.deepEqual(priceLines({ ...bed, delivery: false, is_rentable: false }), [])
  assert.deepEqual(priceLines({ ...bed, delivery_rental_price: 0 }), [])
})
