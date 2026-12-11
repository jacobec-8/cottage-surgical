'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { invalidateOrderWorkflow } from '../../lib/workflowKeys'
import { agreementOf, agreementPending, driverLockMessage } from '../../lib/rentalAgreement'
import ScheduleForm from '../delivery/ScheduleForm'
import { STOP_SELECT, useActiveDrivers } from '../delivery/stopData'
import type { Deliv } from '../delivery/types'
import type { OrderDetail } from '../orders/types'

type Props = {
  o: OrderDetail
  /** The outbound delivery, or the driver's return pickup. */
  leg: 'delivery' | 'return'
  onMessage: (message: string, tone?: 'error') => void
}

/** The live stop of that kind, as the Delivery board reads it. */
function useStop(orderId: string, leg: Props['leg']) {
  return useQuery({
    queryKey: ['deliveries', 'flow', orderId, leg],
    queryFn: async () => {
      const base = supabase.from('deliveries').select(STOP_SELECT).eq('order_id', orderId)
      const query = leg === 'delivery'
        ? base.eq('leg_type', 'delivery').neq('status', 'cancelled')
        : base.eq('leg_type', 'pickup').eq('requires_driver', true).not('status', 'in', '(cancelled,completed)')
      const { data, error } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (error) throw error
      return data as unknown as Deliv | null
    },
  })
}

/** A stop that exists but has no driver yet: the Delivery board's own form, right in the order. */
export default function StopStep({ o, leg, onMessage }: Props) {
  const qc = useQueryClient()
  const drivers = useActiveDrivers(true)
  const stop = useStop(o.id, leg)
  if (stop.isLoading) return <p className="text-sm text-slate-500">Loading…</p>
  if (stop.error) return <p role="alert" className="text-sm text-red-700">Couldn’t load the stop. Please try again.</p>
  if (!stop.data) return <p className="text-sm text-slate-600">This order has no {leg === 'delivery' ? 'delivery' : 'pickup'} stop yet. Reload the page and try again.</p>
  // Nothing goes out before the customer accepts the rental agreement (159); a return is already out.
  const lock = leg === 'delivery' && agreementPending(agreementOf(o.rental_agreement)) ? driverLockMessage(o.customer?.full_name) : null
  return (
    <ScheduleForm d={stop.data} drivers={drivers.data ?? []} driverLock={lock}
      onSaved={(message) => { onMessage(message); invalidateOrderWorkflow(qc) }} />
  )
}
