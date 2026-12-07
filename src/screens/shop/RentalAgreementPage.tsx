'use client'

import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'next/navigation'
import ShopHeader from '../../components/shop/ShopHeader'
import ShopFooter from '../../components/shop/ShopFooter'
import { publicSupabase } from '../../lib/publicSupabase'
import { agreementBlocks, uuidOrNull, type AgreementBlock } from '../../lib/rentalAgreement'

type Terms = { text: string; agent: string | null }

/** The stored text, word for word, with the opening line on its own, the renter's promises numbered and one paragraph per sentence. */
function AgreementText({ text }: { text: string }) {
  const blocks = agreementBlocks(text)
  return (
    <div className="grid gap-4 text-[15px] leading-relaxed text-slate-700">
      {blocks.map((block, i) => <Block key={i} block={block} first={i === 0} ruleAfter={block.kind === 'list' && i < blocks.length - 1} />)}
    </div>
  )
}

function Block({ block, first, ruleAfter }: { block: AgreementBlock; first: boolean; ruleAfter: boolean }) {
  if (block.kind === 'paragraph') return <p className={first ? 'font-semibold text-navy' : undefined}>{block.text}</p>
  return (
    <>
      <div className="grid gap-2">
        <p>{block.intro}</p>
        <ol className="grid list-decimal gap-2 pl-6 marker:text-slate-400">
          {block.items.map((item, i) => <li key={i}>{item}</li>)}
        </ol>
      </div>
      {ruleAfter && <hr className="border-slate-200" />}
    </>
  )
}

/** The rental agreement on its own page (159); with ?location=, that pharmacy is the rental agent. */
export default function RentalAgreementPage() {
  const location = uuidOrNull(useSearchParams().get('location'))
  const terms = useQuery({
    queryKey: ['rental_agreement_terms', location],
    queryFn: async () => {
      const { data, error } = await publicSupabase.rpc('rental_agreement_terms', { p_location_id: location })
      if (error) throw error
      return data as Terms
    },
  })
  return (
    <div className="font-poppins bg-cream min-h-screen">
      <ShopHeader />
      <main className="max-w-2xl mx-auto px-4 py-16">
        <h1 className="font-serif font-bold text-navy text-4xl sm:text-5xl">Rental Agreement</h1>
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          {terms.isLoading && <p className="text-slate-500">Loading the agreement…</p>}
          {terms.isError && <p role="alert" className="text-red-700">We couldn’t load the agreement. Check your connection and reload the page, or call us.</p>}
          {terms.data && (
            <>
              {terms.data.agent && <p className="mb-4 text-sm text-slate-500">Rental agent: <span className="font-semibold text-navy">{terms.data.agent}</span></p>}
              <AgreementText text={terms.data.text} />
            </>
          )}
        </div>
      </main>
      <ShopFooter />
    </div>
  )
}
