'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { invalidateOrderWorkflow } from '../../lib/workflowKeys'
import { acceptedViaLabel, agreementOf, SEND_AGREEMENT_REASONS } from '../../lib/rentalAgreement'
import type { OrderDetail } from './types'
import { Section } from './DetailSections'

const PILL = 'inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold'
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** The card's "Rental agreement" box (159): accepted, or waiting with a way to email it again. */
export default function AgreementSection({ o }: { o: OrderDetail }) {
  const agreement = agreementOf(o.rental_agreement)
  const qc = useQueryClient()
  const [message, setMessage] = useState('')
  const send = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('send_rental_agreement', { p_order_id: o.id })
      if (error) throw new Error('Couldn’t send the agreement. Check your connection and try again.')
      if (!data?.ok) throw new Error(SEND_AGREEMENT_REASONS[data?.reason] ?? 'Couldn’t send the agreement. Please try again.')
    },
    onSuccess: () => { setMessage('Agreement emailed.'); invalidateOrderWorkflow(qc) },
    onError: (error) => setMessage((error as Error).message),
  })
  if (!agreement?.required) return null

  if (agreement.accepted_at) {
    return (
      <Section title="Rental agreement">
        <span className={`${PILL} bg-emerald-50 text-emerald-800`}>Accepted</span>
        <div className="mt-1.5 text-xs text-slate-500">
          {[agreement.accepted_name && `By ${agreement.accepted_name}`, when(agreement.accepted_at), acceptedViaLabel(agreement.accepted_via)].filter(Boolean).join(' · ')}
        </div>
      </Section>
    )
  }

  const email = o.customer?.email?.trim()
  return (
    <Section title="Rental agreement">
      <span className={`${PILL} bg-amber-50 text-amber-800`}>Not accepted yet</span>
      <div className="mt-1.5 text-xs text-slate-500">
        {!email
          ? 'No email on file. Add the customer’s email, then send the agreement.'
          : agreement.emailed_at ? `Emailed to ${agreement.emailed_to ?? email} · ${when(agreement.emailed_at)}` : `Not emailed yet · ${email}`}
      </div>
      <button type="button" disabled={!email || send.isPending} onClick={() => { setMessage(''); send.mutate() }}
        className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-slate-50 disabled:opacity-50">
        {send.isPending ? 'Sending…' : agreement.emailed_at ? 'Email again' : 'Email agreement'}
      </button>
      {message && <div role="status" className="mt-1.5 text-xs text-slate-600">{message}</div>}
    </Section>
  )
}
