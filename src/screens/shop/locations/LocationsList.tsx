import Link from 'next/link'
import { MapPin, Phone } from 'lucide-react'
import ShopHeader from '../../../components/shop/ShopHeader'
import ShopFooter from '../../../components/shop/ShopFooter'
import { directionsUrl, fullAddress, locationHref, telHref, type WebsiteLocation } from '../../../lib/locations'

// /our-locations: one card per pharmacy on the website (167).
export default function LocationsList({ locations }: { locations: WebsiteLocation[] | null }) {
  return (
    <div className="font-sans bg-white min-h-screen text-slate-800">
      <ShopHeader />
      <main className="max-w-7xl mx-auto px-4 py-10 sm:py-14">
        <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
          <Link href="/" className="hover:text-navy">Home</Link> <span aria-hidden="true">/</span> <span className="text-slate-700">Locations</span>
        </nav>
        <h1 className="font-heading font-extrabold tracking-tight text-navy text-3xl sm:text-4xl mt-3">Our locations</h1>
        <p className="text-slate-600 text-lg mt-2 max-w-2xl">Pick up equipment at any location, or have it delivered and set up at home.</p>

        {locations === null ? (
          <p className="mt-10 text-slate-600">Locations can’t be shown right now. Please call <a href="tel:+15163679030" className="font-semibold text-navy">(516) 367-9030</a>.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mt-8">
            {locations.map((l) => <LocationCard key={l.id} location={l} />)}
          </ul>
        )}
      </main>
      <ShopFooter />
    </div>
  )
}

function LocationCard({ location: l }: { location: WebsiteLocation }) {
  const tel = telHref(l.phone)
  return (
    <li className="border border-slate-200 rounded-xl p-5 flex flex-col gap-2.5 text-sm">
      <h2 className="font-heading font-bold text-navy text-lg leading-snug">
        <Link href={locationHref(l)} className="hover:text-terracotta">{l.name}</Link>
      </h2>
      <div className="flex items-start gap-2 text-slate-600">
        <MapPin size={16} className="text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
        <span>{fullAddress(l)}</span>
      </div>
      {l.phone && (
        <div className="flex items-center gap-2 text-slate-600">
          <Phone size={16} className="text-terracotta shrink-0" aria-hidden="true" />
          {tel ? <a href={tel} className="hover:text-navy">{l.phone}</a> : <span>{l.phone}</span>}
        </div>
      )}
      <div className="flex flex-wrap gap-2 mt-auto pt-3">
        <Link href={locationHref(l)} className="inline-flex items-center rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold px-3.5 py-2">View location</Link>
        <a href={directionsUrl(l)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-lg border border-slate-300 hover:border-slate-400 text-slate-800 font-semibold px-3.5 py-2">Directions</a>
      </div>
    </li>
  )
}
