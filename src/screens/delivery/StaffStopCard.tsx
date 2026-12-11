'use client'

import { useEffect, useRef, useState } from 'react'
import { TONE_CARD } from '../../lib/status'
import { revealSoon } from '../../lib/reveal'
import { MissedStopForm } from './MissedStop'
import ScheduleForm from './ScheduleForm'
import StopMenu, { type StopMenuItem } from './StopMenu'
import StopTrack from './StopTrack'
import { StopDetails, StopSide } from './staffCardParts'
import { useStaffCompletion } from './useStaffCompletion'
import { businessToday, latestAttempt, stopTone } from './stopStatus'
import { clickableCard, DetailsHint, stopOpen, type OpenStop } from './cardParts'
import type { Deliv, DriverOption } from './types'
import { agreementOf, agreementPending, driverLockMessage } from '../../lib/rentalAgreement'

const SAVED_MESSAGE_MS = 4000

// Details | track | time, as the Orders cards. Narrower than xl, the track takes its own row under the details.
const GRID = 'grid items-start gap-x-7 gap-y-3 grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,470px)_minmax(340px,1fr)_auto]'
const TRACK = 'min-w-0 col-span-2 row-start-2 border-t border-slate-200 pt-3 xl:col-span-1 xl:col-start-2 xl:row-start-1 xl:self-center xl:border-t-0 xl:pt-0'
const FULL_ROW = 'col-span-2 xl:col-span-3 cursor-default'

function menuFor(d: Deliv, override: () => void, overriding: boolean, report: () => void): StopMenuItem[] {
  const isPickup = d.leg_type === 'pickup'
  const canMiss = d.requires_driver && (d.status === 'scheduled' || d.status === 'en_route')
  return [
    ...(d.status === 'en_route'
      ? [{ label: isPickup ? 'Mark picked up (no photo)' : 'Mark delivered (no photo)', onSelect: override, disabled: overriding }]
      : []),
    ...(canMiss ? [{ label: isPickup ? 'Report missed pickup' : 'Report missed delivery', onSelect: report }] : []),
  ]
}

/** Staff view of one open stop: details, the order's progress, and when it happens. */
export default function StaffStopCard({ d, drivers, onOpen, selected }: { d: Deliv; drivers: DriverOption[]; onOpen?: OpenStop; selected: boolean }) {
  const today = businessToday()
  const isStorePickup = d.leg_type === 'pickup' && !d.requires_driver
  const missed = latestAttempt(d.attempts)
  const card = clickableCard(d, onOpen, selected)
  const [editing, setEditing] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const scheduleBox = useRef<HTMLDivElement>(null)
  const { override, storePickup } = useStaffCompletion(d, (text) => setMsg({ text, ok: false }), () => setMsg(null))

  useEffect(() => {
    if (!msg?.ok) return
    const t = setTimeout(() => setMsg(null), SAVED_MESSAGE_MS)
    return () => clearTimeout(t)
  }, [msg])

  const showForm = d.status === 'pending' || editing
  const menu = menuFor(d, () => override.mutate(), override.isPending, () => setReporting(true))

  return (
    <div className={`rounded-xl border border-l-4 border-slate-200 p-4 ${GRID} ${TONE_CARD[stopTone(d, today)]} ${card.className}`} {...card.props}>
      <StopDetails d={d} today={today} missed={missed} />
      <StopTrack d={d} className={TRACK} />
      <StopSide d={d} today={today}>
        <div className="mt-1 flex flex-wrap items-center justify-end gap-2" onClick={stopOpen}>
          {isStorePickup && (
            <button type="button" onClick={() => storePickup.mutate()} disabled={storePickup.isPending}
              className="rounded-lg bg-purple-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-purple-700 disabled:opacity-50">
              {storePickup.isPending ? 'Saving…' : 'Mark picked up'}
            </button>
          )}
          {!showForm && (
            <button type="button" onClick={() => { setMsg(null); setEditing(true); revealSoon(() => scheduleBox.current) }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
              {isStorePickup ? 'Change date' : 'Change'}
            </button>
          )}
          <StopMenu items={menu} />
        </div>
        {msg && <span role={msg.ok ? 'status' : 'alert'} className={`max-w-64 text-xs ${msg.ok ? 'text-emerald-600' : 'text-red-600'}`}>{msg.text}</span>}
        <DetailsHint show={Boolean(onOpen)} />
      </StopSide>

      {showForm && (
        <div ref={scheduleBox} className={FULL_ROW} onClick={stopOpen}>
          <ScheduleForm d={d} drivers={drivers}
            driverLock={d.leg_type === 'delivery' && agreementPending(agreementOf(d.order?.rental_agreement)) ? driverLockMessage(d.order?.customer?.full_name) : null}
            onSaved={(text) => { setEditing(false); setMsg({ text, ok: true }) }}
            onCancel={d.status === 'pending' ? undefined : () => setEditing(false)} />
        </div>
      )}
      {reporting && (
        <div className={FULL_ROW} onClick={stopOpen}>
          <MissedStopForm deliveryId={d.id} isPickup={d.leg_type === 'pickup'} onClose={() => setReporting(false)} />
        </div>
      )}
    </div>
  )
}
