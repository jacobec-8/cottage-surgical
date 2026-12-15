import Link from 'next/link'
import { Clock, MapPin, Phone } from 'lucide-react'
import ShopHeader from '../../../components/shop/ShopHeader'
import ShopFooter from '../../../components/shop/ShopFooter'
import {
  directionsUrl, fullAddress, hoursLines, mapEmbedUrl, priceLines, productHref, telHref,
  type LocationProduct, type WebsiteLocation,
} from '../../../lib/locations'
import { LOCATION_CHOOSER } from '../../../lib/locationChooser'

// /our-locations/<slug>: one pharmacy, the page its Google listing links to (167).
export default function LocationPage({ location: l }: { location: WebsiteLocation }) {
  const tel = telHref(l.phone)
  const hours = hoursLines(l.opening_hours)
  const delivers = l.fulfillment_mode === 'pickup_and_delivery'

  return (
    <div className="font-sans bg-white min-h-screen text-slate-800">
      <ShopHeader />
      <main className="max-w-7xl mx-auto px-4 py-10 sm:py-14">
        <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
          <Link href="/" className="hover:text-navy">Home</Link> <span aria-hidden="true">/</span>{' '}
          <Link href="/our-locations" className="hover:text-navy">Locations</Link> <span aria-hidden="true">/</span>{' '}
          <span className="text-slate-700">{l.name}</span>
        </nav>
        <h1 className="font-heading font-extrabold tracking-tight text-navy text-3xl sm:text-4xl mt-3">{l.name}, {l.address_city}</h1>
        <p className="text-slate-600 text-lg mt-2 max-w-2xl">
          Hospital beds, wheelchairs, walkers and more. {delivers ? 'Pick up here, or we deliver and set up at home.' : 'Pick up here.'}
        </p>

        <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr] mt-8">
          <div className="flex flex-col gap-4 text-[15px]">
            <div className="flex items-start gap-3">
              <MapPin size={18} className="text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
              <span>{fullAddress(l)}</span>
            </div>
            {l.phone && (
              <div className="flex items-start gap-3">
                <Phone size={18} className="text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
                {tel ? <a href={tel} className="hover:text-navy">{l.phone}</a> : <span>{l.phone}</span>}
              </div>
            )}
            {hours.length > 0 && (
              <div className="flex items-start gap-3">
                <Clock size={18} className="text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
                <ul className="text-slate-700 tabular-nums space-y-0.5">{hours.map((h) => <li key={h}>{h}</li>)}</ul>
              </div>
            )}

            <div className={`grid gap-3 ${delivers ? 'sm:grid-cols-2' : ''}`}>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                <div className="font-semibold text-navy text-[15px] mb-0.5">Pick up here</div>
                Order online and collect at the counter.{l.instructions ? ` ${l.instructions}` : ''}
              </div>
              {delivers && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                  <div className="font-semibold text-navy text-[15px] mb-0.5">Delivery and setup</div>
                  Delivered and set up in your home, often the same day.
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2.5">
              {LOCATION_CHOOSER && (
                <Link href={`/?store=${encodeURIComponent(l.slug)}&from=location`} className="inline-flex items-center rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold px-4 py-2.5">Shop this location</Link>
              )}
              {tel && (
                <a href={tel} className={`inline-flex items-center gap-2 rounded-lg font-semibold px-4 py-2.5 ${LOCATION_CHOOSER ? 'border border-slate-300 hover:border-slate-400 text-slate-800' : 'bg-brand-600 hover:bg-brand-700 text-white'}`}>
                  <Phone size={16} aria-hidden="true" /> Call this location
                </a>
              )}
              <a href={directionsUrl(l)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-lg border border-slate-300 hover:border-slate-400 text-slate-800 font-semibold px-4 py-2.5">Directions</a>
            </div>
          </div>

          <iframe
            title={`Map of ${l.name}`}
            src={mapEmbedUrl(l)}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="w-full min-h-[280px] h-full rounded-xl border border-slate-200 bg-slate-100"
          />
        </div>

        <section className="mt-12" aria-labelledby="in-stock">
          <h2 id="in-stock" className="font-heading font-bold text-navy text-xl">In stock here</h2>
          {l.products.length === 0 ? (
            <p className="mt-3 text-slate-600">
              Nothing is in stock at this location right now. <Link href="/" className="font-semibold text-navy underline underline-offset-2">Browse all equipment</Link>
              {tel ? <> or <a href={tel} className="font-semibold text-navy underline underline-offset-2">call {l.phone}</a></> : null}.
            </p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mt-4">
              {l.products.map((p) => <StockCard key={p.id} product={p} />)}
            </ul>
          )}
        </section>

        {l.review_url && (
          <div className="mt-12 pt-6 border-t border-slate-200 flex flex-wrap items-center gap-3 text-[15px]">
            <span className="font-semibold text-navy">Reviews</span>
            <span className="text-slate-600">See what customers say about this location.</span>
            <a href={l.review_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-lg border border-slate-300 hover:border-slate-400 text-slate-800 font-semibold px-3.5 py-2">Google reviews</a>
          </div>
        )}
      </main>
      <ShopFooter />
    </div>
  )
}

function StockCard({ product: p }: { product: LocationProduct }) {
  const prices = priceLines(p)
  return (
    <li className="border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      <Link href={productHref(p)} className="block aspect-[4/3] bg-slate-50">
        {p.image_url
          ? <img src={p.image_url} alt={p.name} className="w-full h-full object-contain p-4" />
          : <span className="w-full h-full grid place-items-center text-slate-300 text-sm">No image</span>}
      </Link>
      <div className="p-4 flex flex-col gap-1 flex-1 text-sm">
        <Link href={productHref(p)} className="font-semibold text-navy leading-snug hover:text-terracotta line-clamp-2">{p.name}</Link>
        {prices.map((line) => <span key={line} className="text-slate-700 tabular-nums">{line}</span>)}
        <span className="mt-auto pt-1 text-emerald-700 font-semibold text-[13px]">In stock here</span>
      </div>
    </li>
  )
}
