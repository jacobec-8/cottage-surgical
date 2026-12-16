'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { X, ShoppingCart } from 'lucide-react'
import type { Fulfillment } from '../../lib/checkoutPlan'
import { commonPickupLocations, pickupLocationSelection } from '../../lib/fulfillment'
import { cartGroups } from '../../lib/cartWays'
import { shopPrice } from '../../lib/shopPrice'
import { useCart } from './CartContext'
import { useCartQuote } from './useCartQuote'
import GoesWellWith from './GoesWellWith'
import { useVisitor } from './visitor/VisitorContext'
import CartLine from './cart/CartLine'
import CartGroupBlock, { type GroupTotals } from './cart/CartGroupBlock'

export default function CartDrawer() {
  const { items, open, setOpen, count } = useCart()
  const { enabled: located } = useVisitor()
  const close = () => setOpen(false)

  return (
    <>
      {open && <div className="fixed inset-0 bg-black/40 z-40" onClick={close} />}
      <aside className={`fixed top-0 right-0 h-full w-full sm:w-[380px] bg-white z-50 shadow-2xl flex flex-col font-poppins transition-transform duration-300 ${open ? 'translate-x-0' : 'translate-x-full'}`}>
        <div className="bg-navy text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-semibold"><ShoppingCart size={18} /> Your Cart</div>
          <button onClick={close} aria-label="Close cart" className="p-1 hover:bg-white/10 rounded"><X size={20} /></button>
        </div>

        {items.length === 0 ? (
          <div className="flex-1 grid place-items-center p-8 text-center">
            <div>
              <ShoppingCart className="mx-auto text-slate-300 mb-3" size={42} />
              <div className="font-semibold text-navy">Your cart is empty</div>
              <p className="text-slate-500 text-sm mt-1">Browse our equipment and click <b>Rent Now</b> to request delivery across Long Island.</p>
              <Link href="/" onClick={close} className="inline-block mt-4 text-terracotta font-semibold text-sm">Browse Equipment →</Link>
            </div>
          </div>
        ) : located
          ? <GroupedCart open={open} count={count} close={close} />
          : <SingleCart open={open} count={count} close={close} />}
      </aside>
    </>
  )
}

type BodyProps = { open: boolean; count: number; close: () => void }

/** Today's cart (chooser off): pickup or delivery is chosen at checkout; delivery prices until then. */
function SingleCart({ open, count, close }: BodyProps) {
  const { items, setQty, remove } = useCart()
  const fulfillment: Fulfillment = items.every((item) => item.delivery_enabled) ? 'delivery' : 'pickup'
  const pickupLocationId = fulfillment === 'pickup' ? pickupLocationSelection(commonPickupLocations(items), '') : ''
  const { priceOf, rentTotal, buyTotal, problem } = useCartQuote({ items, fulfillment, pickupLocationId, deliveryZip: null, enabled: open })
  return (
    <>
      <div className="flex-1 overflow-auto p-4 space-y-3">
        {items.map((i) => (
          <CartLine key={`${i.id}:${i.mode}`} item={i} price={priceOf(i)} method={fulfillment}
            onQty={(qty) => setQty(i.id, i.mode, qty)} onRemove={() => remove(i.id, i.mode)} />
        ))}
        <GoesWellWith productIds={items.map((i) => i.id)} variant="cart" onNavigate={close} />
      </div>
      <CartFooter rentTotal={rentTotal} buyTotal={buyTotal} problem={problem} count={count} close={close}
        note="You’ll choose pickup or delivery and confirm payment next." />
    </>
  )
}

/** Chooser on: each line keeps its own way, grouped by way, each group priced at its pharmacy. */
function GroupedCart({ open, count, close }: BodyProps) {
  const { items } = useCart()
  const groups = cartGroups(items)
  const [totals, setTotals] = useState<Record<string, GroupTotals>>({})
  const onTotals = useCallback((key: string, value: GroupTotals) => {
    setTotals((current) => {
      const before = current[key]
      if (before && before.rent === value.rent && before.buy === value.buy && before.problem === value.problem) return current
      return { ...current, [key]: value }
    })
  }, [])
  const live = groups.map((g) => totals[g.key]).filter((t): t is GroupTotals => Boolean(t))
  const rentTotal = live.reduce((sum, t) => sum + t.rent, 0)
  const buyTotal = live.reduce((sum, t) => sum + t.buy, 0)
  return (
    <>
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {groups.map((g) => <CartGroupBlock key={g.key} group={g} open={open} onTotals={onTotals} />)}
        <GoesWellWith productIds={items.map((i) => i.id)} variant="cart" onNavigate={close} />
      </div>
      <CartFooter rentTotal={rentTotal} buyTotal={buyTotal} problem={null} count={count} close={close}
        note="Delivery and pickup are confirmed at checkout." />
    </>
  )
}

function CartFooter({ rentTotal, buyTotal, problem, count, close, note }: { rentTotal: number; buyTotal: number; problem: string | null; count: number; close: () => void; note: string }) {
  return (
    <div className="border-t border-slate-200 p-5 shrink-0">
      {rentTotal > 0 && <div className="flex justify-between text-sm mb-1"><span className="text-slate-500">Rental / month</span><span className="font-semibold text-navy">{shopPrice(rentTotal)}/mo</span></div>}
      {buyTotal > 0 && <div className="flex justify-between text-sm mb-1"><span className="text-slate-500">Purchase</span><span className="font-semibold text-navy">{shopPrice(buyTotal)}</span></div>}
      {problem && <div role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">{problem}</div>}
      <Link href="/checkout" onClick={close} className="block w-full mt-2 bg-navy hover:bg-navy-800 text-white text-center rounded-lg py-3 font-semibold">
        Continue to checkout ({count})
      </Link>
      <p className="text-xs text-slate-400 text-center pt-2">{note}</p>
    </div>
  )
}
