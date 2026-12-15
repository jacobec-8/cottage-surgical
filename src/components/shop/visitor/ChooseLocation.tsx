'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { distanceText, nearestPharmacy, normalizeZip, servesZip } from '../../../lib/locationChooser'
import { useItemOffer, useVisitor } from './VisitorContext'

const PICKUP_SHOWN = 3

/** "Choose your location": a delivery ZIP, or a pickup pharmacy nearest first (board A2). */
export default function ChooseLocation({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { visitor, setZip, choosePharmacy } = useVisitor()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [applied, setApplied] = useState<string | null>(null)
  const zip = applied ?? visitor.zip
  const offer = useItemOffer(null, zip, visitor.pharmacy?.id ?? null, open)
  const returnTo = useRef<HTMLElement | null>(null)

  // Closing forgets the applied ZIP, so reopening never closes on the last answer.
  const close = useCallback(() => {
    setApplied(null)
    onClose()
    returnTo.current?.focus()
  }, [onClose])

  useEffect(() => {
    if (!open) return
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDraft(visitor.zip ?? '')
    setError('')
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // Reset only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // An applied ZIP that some pharmacy delivers to closes the box; one nobody serves keeps it open to say so.
  useEffect(() => {
    if (open && applied && offer.data && offer.data.zip === applied && servesZip(offer.data)) close()
  }, [open, applied, offer.data, close])

  if (!open) return null

  const apply = (e: FormEvent) => {
    e.preventDefault()
    const next = normalizeZip(draft)
    if (!next) { setError('Enter a 5-digit ZIP code.'); return }
    setError('')
    setZip(next)
    setApplied(next)
  }

  const outOfArea = applied && offer.data?.zip === applied && !servesZip(offer.data)
  const nearest = nearestPharmacy(offer.data)
  const pickups = (offer.data?.pharmacies ?? []).slice(0, PICKUP_SHOWN)
  const total = offer.data?.pharmacies.length ?? 0

  return (
    <div className="fixed inset-0 z-[60] grid place-items-start sm:place-items-center bg-black/45 px-4 pt-20 sm:pt-4 font-sans" onClick={close}>
      <div role="dialog" aria-modal="true" aria-labelledby="choose-location-title" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-5 flex flex-col gap-3 text-slate-700">
        <div className="flex items-center justify-between">
          <h2 id="choose-location-title" className="font-heading font-bold text-navy text-lg">Choose your location</h2>
          <button type="button" onClick={close} aria-label="Close" className="p-1 rounded hover:bg-slate-100"><X size={20} /></button>
        </div>
        <p className="text-sm">Prices and stock depend on where we deliver or where you pick up.</p>
        <form noValidate onSubmit={apply} className="flex flex-col gap-1.5">
          <label htmlFor="visitor-zip" className="text-sm font-semibold text-slate-800">Delivery ZIP code</label>
          <div className="flex gap-2">
            <input id="visitor-zip" autoFocus inputMode="numeric" autoComplete="postal-code" maxLength={10} value={draft}
              onChange={(e) => setDraft(e.target.value)} placeholder="ZIP code"
              className="flex-1 min-w-0 border border-slate-300 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-brand-500" />
            <button type="submit" className="rounded-lg bg-navy hover:bg-navy-800 text-white font-semibold px-4">Apply</button>
          </div>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </form>

        {outOfArea && (
          <div role="status" className="rounded-lg bg-orange-50 border border-orange-200 text-orange-900 text-sm px-3 py-2">
            <b>We don’t deliver to {applied} yet.</b>
            {nearest?.phone && <> Questions? Call {nearest.name}, {nearest.city}, at <a className="font-semibold underline" href={`tel:${nearest.phone.replace(/[^\d+]/g, '')}`}>{nearest.phone}</a>.</>}
          </div>
        )}

        {pickups.length > 0 && (
          <>
            <div className="flex items-center gap-2 text-xs text-slate-500 before:flex-1 before:border-t before:border-slate-200 after:flex-1 after:border-t after:border-slate-200">or pick up at a location</div>
            <ul className="flex flex-col gap-2">
              {pickups.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => { choosePharmacy({ id: p.id, slug: p.slug, name: p.name, phone: p.phone }, 'pickup'); close() }}
                    className="w-full flex justify-between gap-3 text-left text-sm border border-slate-200 hover:border-navy rounded-lg px-3 py-2">
                    <span><b className="text-navy">{p.name}</b> · {p.city}</span>
                    <span className="text-slate-500 tabular-nums whitespace-nowrap">{distanceText(p.distance_mi)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {total > PICKUP_SHOWN && <Link href="/our-locations" onClick={close} className="text-sm font-semibold text-brand-600 hover:underline">See all {total} locations</Link>}
          </>
        )}
      </div>
    </div>
  )
}
