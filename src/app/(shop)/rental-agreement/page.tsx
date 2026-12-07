import type { Metadata } from 'next'
import { Suspense } from 'react'
import RentalAgreementPage from '../../../screens/shop/RentalAgreementPage'

export const metadata: Metadata = {
  title: 'Rental Agreement | Cottage Surgical',
  description: 'The rental agreement every Cottage Surgical equipment rental is made under.',
}

export default function RentalAgreementRoute() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-cream grid place-items-center px-4 text-slate-500">Loading the agreement…</main>}>
      <RentalAgreementPage />
    </Suspense>
  )
}
