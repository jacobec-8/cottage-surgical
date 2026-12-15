// The visitor's ZIP and pharmacy on the website (location chooser board v7, 168).
// One switch turns it all on: NEXT_PUBLIC_LOCATION_CHOOSER=on. Off is today's site.

export const LOCATION_CHOOSER = process.env.NEXT_PUBLIC_LOCATION_CHOOSER === 'on'

export type EntrySource = 'organic' | 'pharmacy_link' | 'location_page'
export type FulfillmentChoice = 'delivery' | 'pickup'

export type VisitorPharmacy = { id: string; slug: string; name: string; phone: string | null }

export type Visitor = {
  zip: string | null
  /** false while the ZIP is only our guess from the visitor's connection */
  zipConfirmed: boolean
  promptSeen: boolean
  fulfillment: FulfillmentChoice
  /** The visitor's pharmacy: a preference, never a lock. */
  pharmacy: VisitorPharmacy | null
  entry: EntrySource
  referredId: string | null
}

export const EMPTY_VISITOR: Visitor = {
  zip: null, zipConfirmed: false, promptSeen: false, fulfillment: 'delivery', pharmacy: null, entry: 'organic', referredId: null,
}

/** One pharmacy as website_item_offer returns it (168). */
export type OfferPharmacy = {
  id: string
  slug: string
  name: string
  city: string
  phone: string | null
  distance_mi: number | null
  delivers_here: boolean
  stocks: boolean
  in_stock: boolean
  pickup: boolean
  pickup_price: number | null
  delivery_price: number | null
  sale_price: number | null
}

export type ItemOffer = {
  ok: true
  zip: string | null
  zip_known: boolean
  /** The pharmacy checkout would deliver from, or why none can. Null without a ZIP. */
  delivery: { location_id?: string; reason?: string } | null
  pharmacies: OfferPharmacy[]
}

export function normalizeZip(input: string | null | undefined): string | null {
  const match = /^\s*(\d{5})(?:-\d{4})?\s*$/.exec(input ?? '')
  return match ? match[1] : null
}

/** "?store=<slug>" from a pharmacy's site or Google listing; "&from=location" from our location page. */
export function readStoreParam(search: string): { slug: string; entry: EntrySource } | null {
  const params = new URLSearchParams(search)
  const slug = params.get('store')?.trim()
  if (!slug) return null
  return { slug, entry: params.get('from') === 'location' ? 'location_page' : 'pharmacy_link' }
}

/** The same address without the store link, so a reload or a shared link doesn't re-apply it. */
export function withoutStoreParam(pathname: string, search: string): string {
  const params = new URLSearchParams(search)
  params.delete('store')
  params.delete('from')
  const rest = params.toString()
  return rest ? `${pathname}?${rest}` : pathname
}

export function deliveryPharmacy(offer: ItemOffer | undefined): OfferPharmacy | null {
  const id = offer?.delivery?.location_id
  return (id && offer?.pharmacies.find((p) => p.id === id)) || null
}

/** Pickup: the visitor's pharmacy if it has it, else the nearest that has it, else theirs anyway (out of stock). */
export function pickupPharmacy(offer: ItemOffer | undefined, preferredId: string | null): OfferPharmacy | null {
  const offering = (offer?.pharmacies ?? []).filter((p) => p.pickup)
  const preferred = offering.find((p) => p.id === preferredId)
  if (preferred?.in_stock) return preferred
  return offering.find((p) => p.in_stock) ?? preferred ?? null
}

export function nearestPharmacy(offer: ItemOffer | undefined): OfferPharmacy | null {
  return offer?.pharmacies[0] ?? null
}

/** Some pharmacy delivers to this ZIP. */
export function servesZip(offer: ItemOffer | undefined): boolean {
  return Boolean(offer?.zip_known && offer.pharmacies.some((p) => p.delivers_here))
}

export function withinRadius(pharmacies: OfferPharmacy[], miles: number): OfferPharmacy[] {
  return pharmacies.filter((p) => p.distance_mi == null || p.distance_mi <= miles)
}

export function distanceText(miles: number | null): string {
  if (miles == null) return ''
  return `${Math.round(miles * 10) / 10} mi`
}

/** What checkout and the cart quote are told about the visitor (168). */
export function fulfillmentExtras(visitor: Visitor) {
  return {
    preferred_location_id: visitor.pharmacy?.id ?? null,
    entry_source: visitor.entry,
    referred_location_id: visitor.referredId,
    visitor_zip: visitor.zip,
  }
}
