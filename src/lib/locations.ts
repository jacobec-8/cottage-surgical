import { shopPrice } from './shopPrice.ts'

/** The website reads pharmacies only through this view (167); never the table. */
export const WEBSITE_LOCATIONS = 'website_locations'

export const LOCATION_FIELDS =
  'id,slug,name,address_line1,address_line2,address_city,address_state,address_zip,' +
  'phone,instructions,fulfillment_mode,review_url,opening_hours,products'

/** A listed product in stock at one location, at that location's prices. */
export type LocationProduct = {
  id: string
  name: string
  category: string
  image_url: string | null
  shopify_handle: string | null
  is_rentable: boolean
  is_purchasable: boolean
  pickup: boolean
  delivery: boolean
  pickup_rental_price: number | null
  delivery_rental_price: number | null
  sale_price: number | null
}

export type WebsiteLocation = {
  id: string
  slug: string
  name: string
  address_line1: string
  address_line2: string | null
  address_city: string
  address_state: string
  address_zip: string
  phone: string | null
  instructions: string | null
  fulfillment_mode: 'pickup_and_delivery' | 'pickup_only'
  review_url: string | null
  opening_hours: string | null
  products: LocationProduct[]
}

type Address = Pick<WebsiteLocation, 'address_line1' | 'address_line2' | 'address_city' | 'address_state' | 'address_zip'>

export function fullAddress(l: Address): string {
  return [l.address_line1, l.address_line2, l.address_city, `${l.address_state} ${l.address_zip}`]
    .filter((part) => part && part.trim())
    .join(', ')
}

export function hoursLines(hours: string | null): string[] {
  return (hours ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
}

export function directionsUrl(l: Address): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(fullAddress(l))}`
}

/** Google's standard keyless map embed for an address. */
export function mapEmbedUrl(l: Address): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(fullAddress(l))}&output=embed`
}

/** "516-367-9030 ext 4" -> "tel:+15163679030,4" (the comma waits, then dials the extension). */
export function telHref(phone: string | null): string | null {
  if (!phone) return null
  const [main, ext] = phone.split(/\s*(?:ext\.?|x)\s*/i)
  const digits = main.replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (ten.length !== 10) return null
  const extension = ext?.replace(/\D/g, '')
  return `tel:+1${ten}${extension ? `,${extension}` : ''}`
}

export function locationHref(l: Pick<WebsiteLocation, 'slug'>): string {
  return `/our-locations/${encodeURIComponent(l.slug)}`
}

export function productHref(p: Pick<LocationProduct, 'id' | 'shopify_handle'>): string {
  return `/product/${encodeURIComponent(p.shopify_handle ?? p.id)}`
}

const positive = (n: number | null): n is number => n != null && Number(n) > 0

/** What this location charges: pickup and delivered monthly rent, and the purchase price. */
export function priceLines(p: LocationProduct): string[] {
  const lines: string[] = []
  if (p.is_rentable && p.pickup && positive(p.pickup_rental_price)) lines.push(`${shopPrice(Number(p.pickup_rental_price))}/mo pickup`)
  if (p.is_rentable && p.delivery && positive(p.delivery_rental_price)) lines.push(`${shopPrice(Number(p.delivery_rental_price))}/mo delivered`)
  if (p.is_purchasable && positive(p.sale_price)) lines.push(`${shopPrice(Number(p.sale_price))} to buy`)
  return lines
}
