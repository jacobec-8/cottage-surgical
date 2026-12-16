'use client'

import { ShoppingCart, Trash2, Plus, Minus } from 'lucide-react'
import { shopPrice } from '../../../lib/shopPrice'
import { effectiveWay, lineKey, wayKey, type Way } from '../../../lib/cartWays'
import type { CartItem } from '../CartContext'

type Props = {
  item: CartItem
  price: number
  method: 'delivery' | 'pickup'
  onQty: (qty: number) => void
  onRemove: () => void
  /** With the location chooser on: change this line's way (cart per item board). */
  onWay?: (way: Way) => void
}

/** One cart line: picture, rent or buy, price for its way, quantity, and (chooser on) its way. */
export default function CartLine({ item: i, price, method, onQty, onRemove, onWay }: Props) {
  const current = wayKey(effectiveWay(i))
  const options: { key: string; label: string; way: Way }[] = [
    ...(i.delivery_enabled ? [{ key: 'delivery', label: 'Delivery', way: { method: 'delivery' } as Way }] : []),
    ...(i.pickup_enabled ? i.pickup_locations.map((l) => ({
      key: `pickup:${l.id}`, label: `Pick up at ${l.name}`, way: { method: 'pickup', locationId: l.id, locationName: l.name } as Way,
    })) : []),
  ]
  const selectId = `way-${lineKey(i)}`
  return (
    <div className="flex gap-3 border border-slate-200 rounded-xl p-3">
      <div className="w-16 h-16 bg-slate-50 rounded-lg grid place-items-center shrink-0 overflow-hidden">
        {i.image_url ? <img src={i.image_url} alt="" className="w-full h-full object-contain" /> : <ShoppingCart className="text-slate-300" size={20} />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className={`text-[10px] font-semibold rounded px-1.5 py-0.5 ${i.mode === 'rent' ? 'bg-navy text-white' : 'bg-terracotta text-white'}`}>{i.mode === 'rent' ? 'Rent' : 'Buy'}</span>
          <span className="text-sm font-medium text-navy truncate">{i.name}</span>
        </div>
        <div className="text-sm text-slate-500 mt-0.5">{shopPrice(price)}{i.mode === 'rent' ? `/mo ${method === 'pickup' ? 'pickup' : 'delivery + return pickup'}` : ''}</div>
        {onWay ? (
          options.length > 1 && (
            <div className="mt-1.5">
              <label htmlFor={selectId} className="sr-only">How you get {i.name}</label>
              <select id={selectId} value={current} onChange={(e) => { const o = options.find((x) => x.key === e.target.value); if (o) onWay(o.way) }}
                className="max-w-full text-xs rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-slate-700">
                {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                {!options.some((o) => o.key === current) && <option value={current}>{method === 'pickup' ? `Pick up at ${i.pickup_location_name ?? 'pharmacy'}` : 'Delivery'}</option>}
              </select>
            </div>
          )
        ) : (
          <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-medium">
            {i.pickup_enabled && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">Pickup</span>}
            {i.delivery_enabled && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">Delivery</span>}
            {i.same_day_pickup && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">Same-day pickup</span>}
          </div>
        )}
        <div className="flex items-center gap-2 mt-1">
          <button type="button" aria-label="One fewer" onClick={() => onQty(i.qty - 1)} className="w-6 h-6 border border-slate-300 rounded grid place-items-center text-slate-500"><Minus size={12} /></button>
          <span className="text-sm w-5 text-center">{i.qty}</span>
          <button type="button" aria-label="One more" onClick={() => onQty(i.qty + 1)} className="w-6 h-6 border border-slate-300 rounded grid place-items-center text-slate-500"><Plus size={12} /></button>
          <button type="button" aria-label={`Remove ${i.name}`} onClick={onRemove} className="ml-auto text-slate-400 hover:text-red-600"><Trash2 size={15} /></button>
        </div>
      </div>
    </div>
  )
}
