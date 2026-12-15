import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import LocationPage from '../../../../screens/shop/locations/LocationPage'
import { getWebsiteLocations } from '../../../../lib/shopServer'
import { fullAddress, locationHref, type WebsiteLocation } from '../../../../lib/locations'

const SITE_URL = (process.env.APP_PUBLIC_URL || 'https://cottagesurgical.com').replace(/\/$/, '')

export const dynamic = 'force-static'
export const revalidate = 60

type LocationRouteProps = { params: Promise<{ slug: string }> }

async function findLocation(slug: string): Promise<WebsiteLocation | 'unavailable' | null> {
  const result = await getWebsiteLocations()
  if (result.status === 'unavailable') return 'unavailable'
  return result.locations.find((l) => l.slug === slug) ?? null
}

export async function generateMetadata({ params }: LocationRouteProps): Promise<Metadata> {
  const location = await findLocation((await params).slug)
  if (location === 'unavailable') return { title: 'Location | Cottage Surgical' }
  if (!location) return { title: 'Location not found | Cottage Surgical', robots: { index: false } }
  return {
    title: `${location.name}, ${location.address_city} | Cottage Surgical`,
    description: `Home medical equipment at ${fullAddress(location)}. Pick up in store or get it delivered and set up at home.`,
    alternates: { canonical: locationHref(location) },
  }
}

export default async function LocationRoute({ params }: LocationRouteProps) {
  const location = await findLocation((await params).slug)
  if (location === 'unavailable') {
    return <p className="max-w-3xl mx-auto px-4 py-16 text-slate-600">This location can’t be shown right now. Please call (516) 367-9030.</p>
  }
  if (!location) notFound()

  // Business details for search engines: name, address and phone of this location.
  const businessData = {
    '@context': 'https://schema.org',
    '@type': 'MedicalBusiness',
    name: location.name,
    url: `${SITE_URL}${locationHref(location)}`,
    telephone: location.phone ?? undefined,
    address: {
      '@type': 'PostalAddress',
      streetAddress: [location.address_line1, location.address_line2].filter(Boolean).join(', '),
      addressLocality: location.address_city,
      addressRegion: location.address_state,
      postalCode: location.address_zip,
      addressCountry: 'US',
    },
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(businessData).replace(/</g, '\\u003c') }} />
      <LocationPage location={location} />
    </>
  )
}
