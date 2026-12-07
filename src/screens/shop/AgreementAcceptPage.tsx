'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle } from 'lucide-react'
import ShopHeader from '../../components/shop/ShopHeader'
import ShopFooter from '../../components/shop/ShopFooter'
import { publicSupabase } from '../../lib/publicSupabase'
import { AGREEMENT_UNTICKED_MSG, agreementPageHref, uuidOrNull } from '../../lib/rentalAgreement'

type LinkInfo = {
  ok: boolean
  reason?: string
  order_no?: number
  status?: string
  location_id?: string | null
  agent?: string | null
  monthly_rate?: number | null
  accepted_at?: string | null
  items?: string[]
}

const CLOSED = new Set(['cancelled', 'closed'])
const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

/** The page the emailed link opens (159): the customer accepts the agreement for one order. */
export default function AgreementAcceptPage({ token: rawToken }: { token: string }) {
  const token = uuidOrNull(rawToken)
  const qc = useQueryClient()
  const [agreed, setAgreed] = useState(false)
  const [problem, setProblem] = useState('')
  const info = useQuery({
    queryKey: ['rental_agreement_for_link', token],
    enabled: Boolean(token),
    queryFn: async () => {
      const { data, error } = await publicSupabase.rpc('rental_agreement_for_link', { p_token: token })
      if (error) throw error
      return data as LinkInfo
    },
  })
  const accept = useMutation({
    mutationFn: async () => {
      const { data, error } = await publicSupabase.rpc('accept_rental_agreement', { p_token: token })
      if (error) throw new Error('We couldn’t save your acceptance. Check your connection and try again.')
      if (!data?.ok) throw new Error(data?.reason === 'order_closed' ? 'This order is closed, so there is nothing to accept.' : 'This link isn’t valid any more. Please call the pharmacy.')
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['rental_agreement_for_link', token] }),
    onError: (error) => setProblem((error as Error).message),
  })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (accept.isPending) return
    if (!agreed) { setProblem(AGREEMENT_UNTICKED_MSG); return }
    setProblem('')
    accept.mutate()
  }

  const data = info.data
  const found = Boolean(token) && data?.ok
  return (
    <div className="font-poppins bg-cream min-h-screen">
      <ShopHeader />
      <main className="max-w-xl mx-auto px-4 py-16">
        {token && info.isLoading && <p className="text-slate-500">Loading your agreement…</p>}
        {token && info.isError && <p role="alert" className="text-red-700">We couldn’t load your agreement. Check your connection and reload the page.</p>}
        {(!token || (data && !data.ok)) && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h1 className="font-serif font-bold text-navy text-2xl">This link isn’t valid</h1>
            <p className="mt-2 text-slate-600">Please call the pharmacy and they’ll send you a new one.</p>
          </div>
        )}
        {found && data && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
            <h1 className="font-serif font-bold text-navy text-2xl">Rental agreement · Order #{data.order_no}</h1>
            <p className="text-sm text-slate-500">
              {[(data.items ?? []).join(', ') + (data.monthly_rate != null ? `, $${Number(data.monthly_rate).toFixed(0)}/mo` : ''), data.agent].filter(Boolean).join(' · ')}
            </p>
            {data.accepted_at ? (
              <p role="status" className="flex items-start gap-2 rounded-lg bg-emerald-50 px-4 py-3 text-emerald-900">
                <CheckCircle size={18} className="mt-0.5 shrink-0" /> You accepted the rental agreement on {longDate(data.accepted_at)}. Thank you.
              </p>
            ) : CLOSED.has(data.status ?? '') ? (
              <p className="rounded-lg bg-slate-50 px-4 py-3 text-slate-600">This order is closed, so there is nothing to accept.</p>
            ) : (
              <form noValidate onSubmit={submit} className="space-y-5">
                <div className="flex items-start gap-2.5 text-sm font-semibold text-navy">
                  <input id="accept-agreement" type="checkbox" checked={agreed} aria-invalid={problem === AGREEMENT_UNTICKED_MSG || undefined}
                    onChange={(event) => { setAgreed(event.target.checked); setProblem('') }}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-navy aria-[invalid=true]:outline aria-[invalid=true]:outline-2 aria-[invalid=true]:outline-offset-2 aria-[invalid=true]:outline-red-600" />
                  <span>
                    <label htmlFor="accept-agreement">I have read and agree to the</label>{' '}
                    <Link href={agreementPageHref(data.location_id)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-terracotta">rental agreement</Link>.
                  </span>
                </div>
                {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
                <button type="submit" disabled={accept.isPending}
                  className="w-full rounded-lg bg-terracotta py-3 font-semibold text-white hover:opacity-90 disabled:opacity-50">
                  {accept.isPending ? 'Saving…' : 'Accept agreement'}
                </button>
              </form>
            )}
          </div>
        )}
      </main>
      <ShopFooter />
    </div>
  )
}
