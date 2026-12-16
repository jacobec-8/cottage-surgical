'use client'

import type { Product } from '../../../lib/shop'
import { distanceText } from '../../../lib/locationChooser'
import type { ProductPlace } from './useProductPlace'
import { useVisitor } from './VisitorContext'

const OPTION = 'flex gap-2.5 items-start rounded-xl border-[1.5px] px-3 py-2.5 leading-snug text-[15px]'

/** Deliver or pick up, in the buy box (board W1). Replaces "Delivering to Nassau & Suffolk". */
export default function PlaceChoice({ p, place, priceText, onPick }: { p: Product; place: ProductPlace; priceText: string | null; onPick: (choice: 'delivery' | 'pickup') => void }) {
  const { visitor, choosePharmacy, openChooser, openFinder } = useVisitor()
  const zip = visitor.zip
  // This product only; choosing its pickup pharmacy also makes it the visitor's pharmacy.
  const pick = (choice: 'delivery' | 'pickup') => {
    onPick(choice)
    const x = place.pickup
    if (choice === 'pickup' && x && x.id !== visitor.pharmacy?.id) choosePharmacy({ id: x.id, slug: x.slug, name: x.name, phone: x.phone })
  }
  const finder = () => openFinder({ id: p.id, name: p.name, image_url: p.image_url, priceText })

  const deliverySub = !zip ? null
    : place.delivery ? `From ${place.delivery.name}, ${place.delivery.city}`
    : place.deliveryReason === 'outside_delivery_area' ? `We don’t deliver to ${zip} yet`
    : place.deliveryReason ? 'Not available for delivery right now'
    : null

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">Delivery or pickup</legend>
      {place.canDeliver && (
        <label className={`${OPTION} ${place.choice === 'delivery' ? 'border-navy bg-[#f5f8fd]' : 'border-slate-200'}`}>
          <input type="radio" name="place-choice" className="mt-1 accent-navy" checked={place.choice === 'delivery'} onChange={() => pick('delivery')} />
          <span>
            <b className="text-slate-900">{zip ? `Deliver to ${zip}` : 'Deliver to your address'}</b>{' '}
            <button type="button" onClick={openChooser} className="text-[13px] font-semibold text-brand-600 hover:underline">{zip ? 'Change' : 'Enter ZIP'}</button>
            {deliverySub && <span className="block text-[13px] text-slate-600">{deliverySub}</span>}
          </span>
        </label>
      )}
      {p.pickup_enabled && (
        <label className={`${OPTION} ${place.choice === 'pickup' ? 'border-navy bg-[#f5f8fd]' : 'border-slate-200'} ${place.canPickUp ? '' : 'opacity-60'}`}>
          <input type="radio" name="place-choice" className="mt-1 accent-navy" disabled={!place.canPickUp} checked={place.choice === 'pickup'} onChange={() => pick('pickup')} />
          <span>
            <b className="text-slate-900">Pick up at a pharmacy</b>
            <span className="block text-[13px] text-slate-600">
              {place.pickup
                ? <>{place.pickup.name}{place.pickup.distance_mi != null ? `, ${distanceText(place.pickup.distance_mi)}` : ''} · </>
                : null}
              <button type="button" onClick={finder} className="font-semibold text-brand-600 hover:underline">{place.pickup ? 'Change' : 'Choose a pharmacy'}</button>
            </span>
          </span>
        </label>
      )}
    </fieldset>
  )
}
