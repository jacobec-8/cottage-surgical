'use client'

import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useStaffModuleAccess } from '../../lib/useStaffModuleAccess'
import { PaymentBadge } from './badges'
import { paidEvent, paymentLock, shortName } from './paymentLock'
import type { OrderDetail } from './types'
import type { usePaymentState } from './usePaymentState'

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
 * saying how and when (163). Not paid stays editable through Mark paid.
 */
export default function PaymentBox({ o, payment, editable }: { o: OrderDetail; payment: Payment; editable: boolean }) {
  const access = useStaffModuleAccess()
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
  const canMarkPaid = editable && lock.state === 'not_paid' && access.canAccess('billing') && !payment.confirming
  return (
    <div className={`${BOX} flex items-center justify-between gap-2`}>
      {badge}
      {canMarkPaid && (
        <button type="button" disabled={payment.pending} onClick={() => payment.choose('paid_in_store')}
          className="inline-flex min-h-7 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          Mark paid
        </button>
      )}
    </div>
  )
}
