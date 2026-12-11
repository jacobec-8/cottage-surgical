'use client'

import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { PaymentBadge } from './badges'
import { paymentStateLabel } from './format'
import { paidEvent, paymentLock, shortName } from './paymentLock'
import type { OrderDetail } from './types'
import type { SettablePaymentState, usePaymentState } from './usePaymentState'

type Payment = ReturnType<typeof usePaymentState>

/** Who recorded the payment, as "Priya S."; null when unknown or not visible to this login. */
function useRecorderName(userId: string | null) {
  return useQuery({
    queryKey: ['profiles', 'name', userId],
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('full_name').eq('id', userId as string).maybeSingle()
      if (error) {
        // The line still reads well without a name.
        console.warn('payment recorder lookup failed', error)
        return null
      }
      return shortName((data as { full_name: string | null } | null)?.full_name)
    },
  })
}

const BOX = 'rounded-lg border border-slate-200 bg-white px-3 py-2.5'

/**
 * The side column's payment box. Paid online or in store locks, with one line
 * saying how and when (163). Not paid keeps its choice of Not Paid, Paid Online
 * or Paid In Store, as before.
 */
export default function PaymentBox({ o, payment, editable }: { o: OrderDetail; payment: Payment; editable: boolean }) {
  const event = paidEvent(o.order_events)
  const recorder = useRecorderName(o.payment_status === 'paid' ? event?.changed_by ?? null : null)
  const lock = paymentLock(o, recorder.data ?? null)
  const badge = <PaymentBadge paymentStatus={o.payment_status} paymentPreference={o.payment_preference} />

  if (lock.locked) {
    return (
      <div className={`${BOX} space-y-1.5`}>
        <div className="flex items-center justify-between gap-2">
          {badge}
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500"><Lock size={13} aria-hidden="true" /> Locked</span>
        </div>
        <p className="text-xs text-slate-500">{lock.line}</p>
      </div>
    )
  }
  // Not paid (and refunded) keep the control they always had.
  return (
    <div className="text-sm text-slate-800">
      {editable ? <PaymentStateSetting payment={payment} /> : paymentStateLabel(lock.state)}
    </div>
  )
}

/** The store takes every payment that isn't online, in person or by phone (129, 157). */
function PaymentStateSetting({ payment }: { payment: Payment }) {
  if (payment.stored === 'refunded') return <span>{paymentStateLabel(payment.stored)}</span>
  return (
    <select
      aria-label="Payment state"
      value={payment.value}
      disabled={payment.pending}
      onChange={(event) => payment.choose(event.target.value as SettablePaymentState)}
      className="w-full min-w-32 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:opacity-60"
    >
      <option value="not_paid">Not Paid</option>
      <option value="paid_online">Paid Online</option>
      <option value="paid_in_store">Paid In Store</option>
    </select>
  )
}
