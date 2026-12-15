'use client'

import { MapPin, X } from 'lucide-react'
import { servesZip } from '../../../lib/locationChooser'
import { useItemOffer, useVisitor } from './VisitorContext'

/** The top bar's "Delivering to" spot (desktop). Switch off: exactly today's text. */
export function DeliverySlot() {
  const { enabled, visitor, openChooser } = useVisitor()
  if (!enabled) {
    return (
      <div className="hidden lg:flex items-end gap-1.5 shrink-0 px-2 py-1.5">
        <MapPin size={20} className="mb-0.5" />
        <span className="leading-tight">
          <span className="block text-[13px] text-blue-100/80">Delivering to</span>
          <span className="block font-bold">Nassau &amp; Suffolk</span>
        </span>
      </div>
    )
  }
  return (
    <div className="hidden lg:block relative shrink-0">
      <button type="button" onClick={openChooser} className="flex items-end gap-1.5 px-2 py-1.5 rounded-md hover:bg-white/10 transition-colors text-left">
        <MapPin size={20} className="mb-0.5" />
        <span className="leading-tight">
          <span className="block text-[13px] text-blue-100/80">Delivering to</span>
          <span className="block font-bold">{visitor.zip ?? 'Enter your ZIP'}</span>
        </span>
      </button>
      <FirstVisitPrompt />
    </div>
  )
}

/** The phone strip under the top bar. Switch off: exactly today's text. */
export function DeliveryStrip() {
  const { enabled, visitor, openChooser } = useVisitor()
  if (!enabled) {
    return <span className="truncate">Delivering to <strong className="text-white">Nassau &amp; Suffolk</strong> · order by 2 PM</span>
  }
  return (
    <button type="button" onClick={openChooser} className="truncate text-left">
      Delivering to <strong className="text-white underline underline-offset-2">{visitor.zip ?? 'enter your ZIP'}</strong> · order by 2 PM
    </button>
  )
}

/** Once, under the spot they'll use later: confirm the guessed ZIP (board A1). */
function FirstVisitPrompt() {
  const { loaded, visitor, confirmZip, dismissPrompt, openChooser } = useVisitor()
  const show = loaded && !visitor.promptSeen && !visitor.zipConfirmed
  const offer = useItemOffer(null, visitor.zip, visitor.pharmacy?.id ?? null, show && Boolean(visitor.zip))
  if (!show) return null
  const serving = offer.data?.pharmacies.find((p) => p.delivers_here) ?? null
  // A ZIP no pharmacy delivers to says so, instead of naming a pharmacy far away.
  const outside = Boolean(visitor.zip && offer.data && !servesZip(offer.data))
  return (
    <div role="region" aria-label="Your location" className="absolute left-0 top-full mt-2 z-40 w-72 rounded-xl bg-white text-slate-800 shadow-2xl border border-slate-200 p-4 text-sm font-sans">
      <span aria-hidden="true" className="absolute -top-1.5 left-6 w-3 h-3 rotate-45 bg-white border-l border-t border-slate-200" />
      <button type="button" onClick={dismissPrompt} aria-label="Dismiss" className="absolute top-2 right-2 p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={16} /></button>
      {visitor.zip && outside ? (
        <p className="pr-5">We don’t deliver to <b>{visitor.zip}</b> yet. Enter your ZIP if you’re somewhere else, or pick up at one of our locations.</p>
      ) : visitor.zip ? (
        <p className="pr-5">We’re showing prices and stock for <b>{visitor.zip}</b>{serving ? <>, from our {serving.name} location</> : null}.</p>
      ) : (
        <p className="pr-5">Enter your ZIP to see prices and stock near you.</p>
      )}
      <div className="flex gap-2 mt-3">
        <button type="button" onClick={() => { dismissPrompt(); openChooser() }} className="flex-1 rounded-lg border border-slate-300 hover:border-navy font-semibold py-1.5">{visitor.zip ? 'Change ZIP' : 'Enter ZIP'}</button>
        {visitor.zip && !outside && <button type="button" onClick={confirmZip} className="flex-1 rounded-lg bg-navy hover:bg-navy-800 text-white font-semibold py-1.5">Looks right</button>}
      </div>
    </div>
  )
}
