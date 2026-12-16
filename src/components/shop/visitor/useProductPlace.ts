'use client'

import { rentalPriceText, type Product } from '../../../lib/shop'
import {
  deliveryPharmacy, nearestPharmacy, pickupPharmacy,
  type FulfillmentChoice, type ItemOffer, type OfferPharmacy,
} from '../../../lib/locationChooser'
import { useItemOffer, useVisitor } from './VisitorContext'

export type ProductPlace = {
  enabled: true
  offer: ItemOffer | undefined
  choice: FulfillmentChoice
  canDeliver: boolean
  canPickUp: boolean
  delivery: OfferPharmacy | null
  /** Why no pharmacy delivers it here (outside_delivery_area, out_of_stock, …), if none does. */
  deliveryReason: string | null
  pickup: OfferPharmacy | null
  /** This pharmacy's prices, once a ZIP or pharmacy is known; null keeps today's ranges. */
  deliveryPrice: string | null
  pickupPrice: string | null
  salePrice: number | null
  /** Out of stock for the chosen way of getting it (null until known). */
  soldOut: boolean | null
  /** Who to call when the site can't: the chosen pharmacy, else the visitor's, else the nearest. */
  contact: { name: string; phone: string } | null
}

/** Where this product would come from for this visitor (board W1). Null when the switch is off. */
export function useProductPlace(p: Product | null | undefined, picked: FulfillmentChoice | null = null): ProductPlace | null {
  const { enabled, visitor } = useVisitor()
  const offer = useItemOffer(p?.id ?? null, visitor.zip, visitor.pharmacy?.id ?? null, enabled && Boolean(p))
  if (!enabled || !p) return null

  const data = offer.data
  const delivery = deliveryPharmacy(data)
  const pickup = pickupPharmacy(data, visitor.pharmacy?.id ?? null)
  const canDeliver = p.delivery_enabled
  const canPickUp = p.pickup_enabled && (data ? Boolean(pickup) : true)
  // Each product starts on delivery; pickup only when picked on this product's page.
  const choice: FulfillmentChoice = picked === 'pickup' && canPickUp ? 'pickup' : canDeliver ? 'delivery' : 'pickup'
  const chosen = choice === 'pickup' ? pickup : delivery
  const deliveryReason = data?.delivery && !data.delivery.location_id ? data.delivery.reason ?? null : null

  const soldOut = !data
    ? null
    : choice === 'pickup'
      ? !pickup?.in_stock
      : deliveryReason === 'out_of_stock' || deliveryReason === 'delivery_unavailable'

  const caller = chosen ?? data?.pharmacies.find((x) => x.id === visitor.pharmacy?.id) ?? nearestPharmacy(data)
  return {
    enabled: true,
    offer: data,
    choice,
    canDeliver,
    canPickUp,
    delivery,
    deliveryReason,
    pickup,
    deliveryPrice: delivery?.delivery_price ? rentalPriceText(null, delivery.delivery_price) : null,
    pickupPrice: pickup?.pickup_price ? rentalPriceText(null, pickup.pickup_price) : null,
    salePrice: chosen?.sale_price ?? null,
    soldOut,
    contact: caller?.phone ? { name: caller.name, phone: caller.phone } : null,
  }
}
