'use client'

import type { KeyboardEvent, MouseEvent } from 'react'
import { ChevronRight, MapPin, Phone, Truck, Undo2 } from 'lucide-react'
import ItemThumb from '../../components/ItemThumb'
import ProgressTrack from '../../components/ProgressTrack'
import { isReturnLeg, isStoreCollection } from '../../lib/legs'
import { nextPayment, type NextPaymentTone } from '../../lib/nextPayment'
import { orderProgress } from '../../lib/orderProgress'
import { waitingStepLabel } from '../../lib/requestFlow'
import { HOVER_OUTLINE, orderTone, TONE_CARD } from '../../lib/status'
import { businessToday } from '../delivery/stopStatus'
import { PICKUP_ELIGIBLE, type Order, type OrderDelivery } from './types'
import { addressOf, amountOf, legSummary, lineStatus, unallocatedCount, unitLabel } from './format'
import { NextStepPill, PaymentBadge, SourceBadge, StatusBadge, TypeBadge, UnallocatedBadge } from './badges'

const PAY_LINE: Record<NextPaymentTone, string> = {
  plain: 'text-xs text-slate-500',
  amber: 'text-xs font-medium rounded-full px-2 py-0.5 bg-amber-100 text-amber-900',
  red: 'text-xs font-medium rounded-full px-2 py-0.5 bg-red-100 text-red-900',
}

type Props = {
  o: Order
  selected: boolean
  onOpen: (id: string) => void
  onSchedulePickup: (id: string) => void
  pickupPending: boolean
}

/** Latest non-cancelled matching leg (a cancelled pickup shouldn't hide the button). */
function latestLeg(o: Order, match: (d: OrderDelivery) => boolean) {
  return o.deliveries.filter((d) => match(d) && d.status !== 'cancelled').at(-1)
}

/** Rich, clickable summary card. Inner buttons stop propagation so they don't open the panel. */
export default function OrderCard({ o, selected, onOpen, onSchedulePickup, pickupPending }: Props) {
  const cancelled = o.status === 'cancelled'
  const unalloc = cancelled ? 0 : unallocatedCount(o)
  const address = addressOf(o)
  // Outbound is a driver delivery or an in-store collection; pickup is the return.
  const delivery = latestLeg(o, (d) => !isReturnLeg(d))
  const pickup = latestLeg(o, isReturnLeg)
  const canPickup = o.order_type === 'rental' && PICKUP_ELIGIBLE.has(o.status) && !pickup
  // A yellow row says what is left to do, as request cards do.
  const next = waitingStepLabel(o)
  const stages = orderProgress(o)
  const pay = nextPayment(o, businessToday())

  const open = () => onOpen(o.id)
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // Only when the card itself is focused — a nested button's Enter/Space must stay its own click.
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() }
  }
  const schedule = (e: MouseEvent) => { e.stopPropagation(); onSchedulePickup(o.id) }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Open order #${o.order_no}`}
      aria-expanded={selected}
      onClick={open}
      onKeyDown={onKey}
      // Details | track | price. Narrower than xl, the track takes its own row under the details.
      className={`group border border-l-4 rounded-xl p-4 grid items-start gap-x-7 gap-y-3 grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,470px)_minmax(340px,1fr)_auto] cursor-pointer transition-colors ${TONE_CARD[orderTone(o)]} ${
        selected ? 'border-blue-400 ring-2 ring-blue-100' : `border-slate-200 ${HOVER_OUTLINE}`
      }`}
    >
      <div className="min-w-0 col-start-1 row-start-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium">{o.customer?.full_name ?? 'Customer'}</span>
          <span className="text-xs text-slate-400">#{o.order_no}</span>
          <TypeBadge type={o.order_type} />
          <StatusBadge status={o.status} />
          <PaymentBadge paymentStatus={o.payment_status} paymentPreference={o.payment_preference} />
          <UnallocatedBadge count={unalloc} />
          <SourceBadge source={o.source} />
        </div>

        <div className="mt-1 flex flex-col gap-0.5 text-sm text-slate-500">
          {o.customer?.phone && (
            <span className="flex items-center gap-1"><Phone size={13} className="text-slate-400 shrink-0" />{o.customer.phone}</span>
          )}
          {address && (
            <span className="flex items-start gap-1 min-w-0"><MapPin size={13} className="text-slate-400 shrink-0 mt-[3px]" /><span className="min-w-0">{address}</span></span>
          )}
        </div>

        <div className="mt-2 flex flex-wrap gap-1">
          {o.rental_line_items.map((li, i) => {
            const st = lineStatus(li)
            const tag = unitLabel(li)
            return (
              <span
                key={li.id ?? i}
                className={`inline-flex items-center gap-1.5 rounded py-0.5 pl-0.5 pr-2 text-xs ${
                  st === 'unallocated' && !cancelled ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-slate-100 text-slate-700'
                }`}
              >
                <ItemThumb size="xs" src={li.equipment?.image_url} />
                {li.equipment?.name ?? 'Item'}
                {li.quantity > 1 && <span className="text-slate-500">×{li.quantity}</span>}
                {tag && <span className="font-mono text-[11px] text-slate-500">{tag}</span>}
                {cancelled && st !== 'allocated' ? (
                  <span className="text-[11px] text-slate-400">· released</span>
                ) : (
                  <>
                    {st === 'unallocated' && <span className="text-[11px]">· no unit</span>}
                    {st === 'returned' && <span className="text-[11px] text-slate-400">· {o.order_type === 'purchase' ? 'sold' : 'returned'}</span>}
                  </>
                )}
              </span>
            )
          })}
        </div>

        {(delivery || pickup) && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-500">
            {delivery && (
              <span className="inline-flex items-center gap-1"><Truck size={13} className="text-slate-400" /><span className="text-slate-400">{isStoreCollection(delivery) ? 'In-store pickup:' : 'Delivery:'}</span> {legSummary(delivery)}</span>
            )}
            {pickup && (
              <span className="inline-flex items-center gap-1"><Undo2 size={13} className="text-slate-400" /><span className="text-slate-400">Pickup:</span> {legSummary(pickup)}</span>
            )}
          </div>
        )}

        {o.special_notes && (
          <p className="mt-2 text-xs text-slate-500 italic truncate" title={o.special_notes}>“{o.special_notes}”</p>
        )}
      </div>

      <ProgressTrack
        stages={stages}
        className="min-w-0 col-span-2 row-start-2 border-t border-slate-200 pt-3 xl:col-span-1 xl:col-start-2 xl:row-start-1 xl:self-center xl:border-t-0 xl:pt-0"
      />

      <div className="col-start-2 row-start-1 xl:col-start-3 text-right flex flex-col items-end gap-1.5">
        {next && <NextStepPill label={next} />}
        <div className="font-semibold text-sm">{amountOf(o)}</div>
        {pay && <div className={PAY_LINE[pay.tone]}>{pay.text}</div>}
        {canPickup && (
          <button
            type="button"
            onClick={schedule}
            disabled={pickupPending}
            className="mt-1 text-sm bg-amber-700 hover:bg-amber-800 text-white rounded-lg px-3 py-1.5 disabled:opacity-50"
          >
            {pickupPending ? 'Scheduling…' : 'Schedule pickup'}
          </button>
        )}
        <span className="mt-1 inline-flex items-center gap-0.5 text-xs text-slate-400 group-hover:text-blue-600">
          Details <ChevronRight size={14} />
        </span>
      </div>
    </div>
  )
}
