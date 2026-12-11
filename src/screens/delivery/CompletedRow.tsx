'use client'

import ItemList from '../../components/ItemList'
import { statusClass, statusLabel, TONE_CARD } from '../../lib/status'
import type { StopContact } from '../../lib/useDriverStopContacts'
import { PaymentBadge } from '../orders/badges'
import ProofPhoto from './ProofPhoto'
import { clickableCard, customerLabel, DetailsHint, stopOpen, type OpenStop } from './cardParts'
import { businessToday, stopTone } from './stopStatus'
import type { Deliv } from './types'

/** A finished stop, with its proof photo. */
export default function CompletedRow({ d, contact, onOpen, selected }: { d: Deliv; contact?: StopContact; onOpen?: OpenStop; selected: boolean }) {
  const photo = d.delivery_photos?.[0]
  const isStorePickup = d.leg_type === 'pickup' && !d.requires_driver
  const card = clickableCard(d, onOpen, selected)
  return (
    <div className={`flex flex-col gap-4 rounded-xl border border-l-4 border-slate-200 p-4 sm:flex-row sm:items-start sm:justify-between ${TONE_CARD[stopTone(d, businessToday())]} ${card.className}`} {...card.props}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium">{customerLabel(d, contact)}</span>
          <span className="text-xs text-slate-400">#{d.order?.order_no}</span>
          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{isStorePickup ? 'IN-STORE PICKUP' : d.leg_type.toUpperCase()}</span>
          <span className={`text-xs px-2 py-0.5 rounded-full capitalize ${statusClass(d.status)}`}>{statusLabel(d.status)}</span>
          {d.order && <PaymentBadge paymentStatus={d.order.payment_status} paymentPreference={d.order.payment_preference} />}
        </div>
        <div className="text-sm text-slate-500 mt-0.5">{[d.address_line1, d.address_city].filter(Boolean).join(', ')}</div>
        <ItemList items={d.order?.rental_line_items ?? []} className="mt-1.5" />
        <div className="text-xs text-slate-400 mt-1">Completed {d.completed_at ? new Date(d.completed_at).toLocaleString() : ''}</div>
        {photo?.notes && <div className="text-sm text-slate-500 mt-1 italic">“{photo.notes}”</div>}
      </div>
      <div className="flex shrink-0 flex-row items-end justify-between gap-2 sm:flex-col sm:justify-start" onClick={stopOpen}>
        {photo ? <ProofPhoto path={photo.storage_path} /> : !isStorePickup && <span className="text-xs text-amber-600">no photo</span>}
        <DetailsHint show={Boolean(onOpen)} />
      </div>
    </div>
  )
}
