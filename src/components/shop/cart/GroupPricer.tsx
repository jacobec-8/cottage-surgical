'use client'

import { useEffect } from 'react'
import { lineKey, type CartGroup } from '../../../lib/cartWays'
import type { CartItem } from '../CartContext'
import { useCartQuote } from '../useCartQuote'

export type GroupPrices = {
  prices: Record<string, number>
  rent: number
  buy: number
  problem: string | null
  filledBy: { id: string | null; name: string; phone: string | null } | null
}

/** Prices one group of a mixed checkout at the pharmacy that fills it; draws nothing. */
export default function GroupPricer({ group, zip, extras, enabled, onResult }: {
  group: CartGroup<CartItem>
  zip: string | null
  extras: Record<string, string | null> | undefined
  enabled: boolean
  onResult: (key: string, result: GroupPrices) => void
}) {
  const quote = useCartQuote({
    items: group.items,
    fulfillment: group.way.method,
    pickupLocationId: group.way.method === 'pickup' ? group.way.locationId : '',
    deliveryZip: group.way.method === 'delivery' ? zip : null,
    enabled,
    extras,
  })
  const pricesKey = group.items.map((i) => `${lineKey(i)}=${quote.priceOf(i)}`).join(',')
  useEffect(() => {
    onResult(group.key, {
      prices: Object.fromEntries(group.items.map((i) => [lineKey(i), quote.priceOf(i)])),
      rent: quote.rentTotal, buy: quote.buyTotal, problem: quote.problem, filledBy: quote.filledBy,
    })
    // pricesKey stands for the prices; the functions themselves change every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.key, pricesKey, quote.rentTotal, quote.buyTotal, quote.problem, quote.filledBy?.name, onResult])
  return null
}
