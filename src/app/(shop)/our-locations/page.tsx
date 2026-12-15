import type { Metadata } from 'next'
import LocationsList from '../../../screens/shop/locations/LocationsList'
import { getWebsiteLocations } from '../../../lib/shopServer'

// Same one-minute freshness as the catalog: a pharmacy switched onto the
// website shows up at the next rebuild.
export const dynamic = 'force-static'
export const revalidate = 60

export const metadata: Metadata = {
  title: 'Locations | Cottage Surgical',
  description: 'Pick up home medical equipment at a location near you, or have it delivered and set up at home.',
  alternates: { canonical: '/our-locations' },
}

export default async function LocationsRoute() {
  const result = await getWebsiteLocations()
  return <LocationsList locations={result.status === 'found' ? result.locations : null} />
}
