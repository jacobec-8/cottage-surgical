'use client'

import { Camera, Info, Phone } from 'lucide-react'
import ItemList from '../../components/ItemList'
import { statusClass, TONE_CARD } from '../../lib/status'
import { formatPhone, phoneHref } from '../../lib/phoneDisplay'
import type { StopContact } from '../../lib/useDriverStopContacts'
import { PaymentBadge } from '../orders/badges'
import MissedStop from './MissedStop'
import { addressLabel, customerLabel } from './cardParts'
import { startDayNote, startsLater } from './startDay'
import { shortDate } from './stopDays'
import { driverTimeLabel, stopStatusText } from './stopLabels'
import { businessToday, isLate, latestAttempt, reasonLabel, stopTone } from './stopStatus'
import { useDriverActions } from './useDriverActions'
import { hasAddress, type Deliv } from './types'

type Props = { d: Deliv; contact?: StopContact; activeStop?: Deliv; showLocation: boolean }

const BUTTON = 'flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto'

function PhoneLink({ phone }: { phone: string | null | undefined }) {
  const href = phoneHref(phone)
  if (!href) return null
  return (
    <a href={href} className="mt-1 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline">
      <Phone size={14} /> {formatPhone(phone)}
    </a>
  )
}

function Heading({ d, contact, today }: { d: Deliv; contact?: StopContact; today: string }) {
  const pickup = d.leg_type === 'pickup'
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {pickup && <span className="rounded bg-purple-100 px-1.5 py-0.5 text-xs font-semibold text-purple-700">PICKUP</span>}
          <span className="font-medium">{customerLabel(d, contact)}</span>
        </div>
        <div className="text-xs text-slate-500">{pickup ? `#${d.order?.order_no}` : `Delivery · #${d.order?.order_no}`}</div>
      </div>
      <div className={`shrink-0 text-right text-lg font-semibold tabular-nums ${pickup ? 'text-purple-700' : 'text-slate-900'}`}>
        {driverTimeLabel(d.scheduled_date, d.window_start, today)}
      </div>
    </div>
  )
}

function Flags({ d, today, showLocation }: { d: Deliv; today: string; showLocation: boolean }) {
  const missed = latestAttempt(d.attempts)
  return (
    <>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {d.status !== 'scheduled' && <span className={`rounded-full px-2 py-0.5 text-xs ${statusClass(d.status)}`}>{stopStatusText(d)}</span>}
        {isLate(d, today) && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Late · was {shortDate(d.scheduled_date!)}</span>}
        {d.order && <PaymentBadge paymentStatus={d.order.payment_status} paymentPreference={d.order.payment_preference} />}
        {showLocation && d.location?.name && <span className="text-xs text-slate-500">{d.location.name}</span>}
      </div>
      {missed && (
        <div className="mt-1 text-sm font-medium text-amber-800">
          Missed {new Date(missed.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })}: {reasonLabel(missed.reason)}{missed.note ? ` — “${missed.note}”` : ''}
        </div>
      )}
    </>
  )
}

/** What the driver can do next: wait for the day, finish another stop first, set off, or finish this one. */
function Actions({ d, activeStop, today }: { d: Deliv; activeStop?: Deliv; today: string }) {
  const { start, completeWithPhoto, completing, fileRef, msg } = useDriverActions(d.id)
  const pickup = d.leg_type === 'pickup'
  const waiting = d.status === 'scheduled' && startsLater(d, today)
  return (
    <div className="mt-3">
      {waiting && (
        <div className="flex items-start gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          <Info size={15} className="mt-0.5 shrink-0" /> {startDayNote(d.scheduled_date!)}
        </div>
      )}
      {d.status === 'scheduled' && !waiting && activeStop && (
        <div className="text-xs text-slate-500">Finish #{activeStop.order?.order_no} first</div>
      )}
      {d.status === 'scheduled' && !waiting && !activeStop && (
        <button type="button" onClick={() => start.mutate()} disabled={start.isPending || !d.driver_id}
          title={!d.driver_id ? 'Needs a driver first' : undefined} className={`${BUTTON} bg-blue-600 hover:bg-blue-700`}>
          On my way
        </button>
      )}
      {d.status === 'en_route' && (
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) completeWithPhoto(f) }} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={completing} className={`${BUTTON} bg-emerald-600 hover:bg-emerald-700`}>
            <Camera size={15} /> {completing ? 'Uploading…' : pickup ? 'Picked up · take photo' : 'Delivered · take photo'}
          </button>
          {/* Drivers report a miss at the door (097). */}
          {d.requires_driver && <MissedStop deliveryId={d.id} isPickup={pickup} />}
        </div>
      )}
      {msg && <div role="alert" className="mt-2 text-xs text-red-600">{msg}</div>}
    </div>
  )
}

/** A driver's own open stop: when, who, where, then the next step. */
export default function DriverStopCard({ d, contact, activeStop, showLocation }: Props) {
  const today = businessToday()
  return (
    <div className={`rounded-xl border border-l-4 border-slate-200 p-4 ${TONE_CARD[stopTone(d, today)]}`}>
      <Heading d={d} contact={contact} today={today} />
      {hasAddress(d)
        ? <div className="mt-1 text-sm text-slate-500">{addressLabel(d)}</div>
        : <div className="mt-1 text-sm font-medium text-amber-700">No address on file — contact the store before leaving</div>}
      <ItemList items={d.order?.rental_line_items ?? []} className="mt-1.5" />
      <PhoneLink phone={contact?.phone} />
      <Flags d={d} today={today} showLocation={showLocation} />
      <Actions d={d} activeStop={activeStop} today={today} />
    </div>
  )
}
