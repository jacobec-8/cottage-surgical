'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Search, Store, X } from 'lucide-react'
import { distanceText, normalizeZip, withinRadius } from '../../../lib/locationChooser'
import { locationHref } from '../../../lib/locations'
import { useItemOffer, useVisitor } from './VisitorContext'

export type FinderItem = { id: string; name: string; image_url: string | null; priceText: string | null }

const RADII = [5, 10, 15, 25, 50] as const
const DEFAULT_RADIUS = 15

/** "Find a pharmacy": the side panel for choosing where to pick up (board W2). */
export default function FindPharmacy({ open, item, onClose }: { open: boolean; item: FinderItem | null; onClose: () => void }) {
  const { visitor, choosePharmacy } = useVisitor()
  const [draft, setDraft] = useState('')
  const [zip, setZipShown] = useState<string | null>(null)
  const [radius, setRadius] = useState<number>(DEFAULT_RADIUS)
  const [error, setError] = useState('')
  const offer = useItemOffer(item?.id ?? null, zip, visitor.pharmacy?.id ?? null, open)

  useEffect(() => {
    if (!open) return
    setDraft(visitor.zip ?? '')
    setZipShown(visitor.zip)
    setError('')
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // Reset only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const search = (e: FormEvent) => {
    e.preventDefault()
    const next = normalizeZip(draft)
    if (!next) { setError('Enter a 5-digit ZIP code.'); return }
    setError('')
    setZipShown(next)
  }

  const rows = withinRadius(offer.data?.pharmacies ?? [], radius)

  if (!open) return null

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-[55]" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-labelledby="find-pharmacy-title"
        className="fixed top-0 right-0 h-full w-full sm:w-[420px] bg-white z-[56] shadow-2xl flex flex-col font-sans">
        <div className="bg-navy text-white px-5 py-4 flex items-center justify-between shrink-0">
          <h2 id="find-pharmacy-title" className="flex items-center gap-2 font-semibold"><Store size={18} /> Find a pharmacy</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 hover:bg-white/10 rounded"><X size={20} /></button>
        </div>
          <div className="flex-1 overflow-auto p-5 flex flex-col gap-3 text-sm text-slate-700">
            {item && (
              <div className="flex gap-3 items-center pb-3 border-b border-slate-200">
                <div className="w-16 h-16 bg-slate-50 rounded-lg grid place-items-center overflow-hidden shrink-0">
                  {item.image_url ? <img src={item.image_url} alt="" className="w-full h-full object-contain" /> : null}
                </div>
                <div><div className="font-semibold text-navy">{item.name}</div>{item.priceText && <div>{item.priceText}</div>}</div>
              </div>
            )}
            <form noValidate onSubmit={search} className="flex flex-col gap-2.5">
              <label className="flex flex-col border border-slate-400 rounded-md px-3 py-1.5 focus-within:ring-2 focus-within:ring-brand-500">
                <span className="text-[11px] text-slate-500">ZIP code</span>
                <input id="finder-zip" autoFocus inputMode="numeric" autoComplete="postal-code" maxLength={10} value={draft}
                  onChange={(e) => setDraft(e.target.value)} className="outline-none text-[15px] text-slate-900" />
              </label>
              <select id="finder-radius" aria-label="Distance" value={radius} onChange={(e) => setRadius(Number(e.target.value))}
                className="border border-slate-400 rounded-md px-3 py-2.5 bg-white text-[15px]">
                {RADII.map((r) => <option key={r} value={r}>Within {r} miles</option>)}
              </select>
              <button type="submit" className="rounded-lg bg-navy hover:bg-navy-800 text-white font-semibold py-2.5 flex items-center justify-center gap-2"><Search size={16} /> Search</button>
              {error && <p role="alert" className="text-red-700">{error}</p>}
            </form>

            <h3 className="font-heading font-bold text-navy text-[15px] border-b border-slate-200 pb-2 mt-1">
              {zip ? `Pharmacies near ${zip}` : 'Our pharmacies'}
            </h3>
            {offer.isLoading && <p className="text-slate-500">Loading…</p>}
            {offer.isError && <p className="text-red-700">Pharmacies can’t be shown right now. Please try again.</p>}
            {offer.data && rows.length === 0 && <p className="text-slate-600">No pharmacies within {radius} miles. Try a larger distance.</p>}
            <ul className="flex flex-col">
              {rows.map((p) => {
                const chosen = visitor.pharmacy?.id === p.id
                const stockLine = item
                  ? (p.in_stock ? 'In stock' : p.stocks ? 'Out of stock' : 'Not carried here')
                  : null
                return (
                  <li key={p.id} className="flex items-center justify-between gap-3 border-b border-slate-200 py-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className={`text-[12.5px] font-semibold ${item ? (p.in_stock ? 'text-emerald-700' : 'text-slate-500') : 'text-slate-500'}`}>
                        {[stockLine, distanceText(p.distance_mi)].filter(Boolean).join(' · ')}
                      </span>
                      <span className="font-semibold text-slate-900">{p.name}, {p.city}</span>
                      <Link href={locationHref(p)} onClick={onClose} className="text-[13px] font-semibold text-brand-600 hover:underline self-start">View details</Link>
                    </div>
                    {(!item || p.pickup) && (
                      <button type="button" disabled={chosen}
                        onClick={() => { choosePharmacy({ id: p.id, slug: p.slug, name: p.name, phone: p.phone }, 'pickup'); onClose() }}
                        className={`shrink-0 rounded-lg px-3 py-1.5 font-semibold ${chosen ? 'bg-navy text-white' : 'border border-slate-300 hover:border-navy text-slate-800'}`}>
                        {chosen ? 'Chosen' : 'Choose'}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
      </aside>
    </>
  )
}
