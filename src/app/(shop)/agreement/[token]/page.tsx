import type { Metadata } from 'next'
import AgreementAcceptPage from '../../../../screens/shop/AgreementAcceptPage'

// One customer's private link (159): never indexed.
export const metadata: Metadata = {
  title: 'Your Rental Agreement | Cottage Surgical',
  robots: { index: false, follow: false },
}

type AgreementRouteProps = { params: Promise<{ token: string }> }

export default async function AgreementRoute({ params }: AgreementRouteProps) {
  const { token } = await params
  return <AgreementAcceptPage token={token} />
}
