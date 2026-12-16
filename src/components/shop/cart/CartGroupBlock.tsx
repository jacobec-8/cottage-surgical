'use client'

import { useEffect } from 'react'
import { MapPin, Store } from 'lucide-react'
import { lineKey, type CartGroup } from '../../../lib/cartWays'
import { fulfillmentExtras } from '../../../lib/locationChooser'
import { useCart, type CartItem } from '../CartContext'
import { useCartQuote } from '../useCartQuote'
import { useVisitor } from '../visitor/VisitorContext'
import CartLine from './CartLine'

export type GroupTotals = { rent: number; buy: number; problem: string | null }

/** One way of getting things, with its own lines and prices (cart per item board). */
export default function CartGroupBlock({ group, open, onTotals }: { group: CartGroup<CartItem>; open: boolean; onTotals: (key: string, totals: GroupTotals) => void }) {
  const { setLineQty, removeLine, setLineWay } = useCart()
  const { visitor, openChooser } = useVisitor()
  const pickup = group.way.method === 'pickup'
  const { priceOf, rentTotal, buyTotal, problem, filledBy } = useCartQuote({
    items: group.items,
    fulfillment: group.way.method,
    pickupLocationId: group.way.method === 'pickup' ? group.way.locationId : '',
    deliveryZip: pickup ? null : visitor.zip,
    enabled: open,
    extras: fulfillmentExtras(visitor),
  })
  useEffect(() => { onTotals(group.key, { rent: rentTotal, buy: buyTotal, problem }) }, [group.key, rentTotal, buyTotal, problem, onTotals])

  return (
    <section aria-label={pickup ? 'Pickup' : 'Delivery'} className="space-y-2">
      <div className="flex items-center gap-2 text-sm font-semibold text-navy px-0.5">
        {pickup ? <Store size={15} className="text-terracotta shrink-0" /> : <MapPin size={15} className="text-terracotta shrink-0" />}
        <span className="min-w-0">
          {group.way.method === 'pickup'
            ? <>Pick up at {group.way.locationName}</>
            : <>Delivered to {visitor.zip ?? 'your address'}{filledBy ? <span className="font-normal text-slate-500"> · from {filledBy.name}</span> : null}</>}
        </span>
        {!pickup && <button type="button" onClick={openChooser} className="ml-auto shrink-0 text-xs font-semibold text-brand-600 hover:underline">{visitor.zip ? 'Change ZIP' : 'Enter ZIP'}</button>}
      </div>
      {group.items.map((i) => (
        <CartLine key={lineKey(i)} item={i} price={priceOf(i)} method={group.way.method}
          onQty={(qty) => setLineQty(lineKey(i), qty)} onRemove={() => removeLine(lineKey(i))}
          onWay={(way) => setLineWay(lineKey(i), way)} />
      ))}
      {problem && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">{problem}</div>}
    </section>
  )
}
