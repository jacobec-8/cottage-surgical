import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { invalidateOrderWorkflow } from '../../lib/workflowKeys'

type Result = { ok: boolean; delivery_id?: string; already_scheduled?: boolean; reason?: string }

export type ReturnAddress = { line1: string; city: string; state: string; zip: string }
type ScheduleArgs = { orderId: string; address?: ReturnAddress }

const ADDRESS_REQUIRED_MSG = 'This rental has no home address. Enter where the driver should collect it.'

/** schedule_pickup RAISEs rather than returning {ok:false}; translate the known messages. */
export function friendlyError(e: unknown): string {
  const raw = (e as Error)?.message ?? ''
  if (/staff only/i.test(raw)) return 'Only staff can schedule pickups.'
  if (/another store/i.test(raw)) return 'This order belongs to another store.'
  if (/not found/i.test(raw)) return 'Order not found — it may have been removed.'
  if (raw === ADDRESS_REQUIRED_MSG) return raw
  if (/pickup requires/i.test(raw)) return 'Pickup can only be scheduled for active, overdue, or delivered rentals.'
  return 'Could not schedule pickup. Please try again.'
}

/** Queues a pickup leg on the Delivery board for an out-on-rent order. */
export function useSchedulePickup(onMessage: (message: string, tone?: 'error') => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ orderId, address }: ScheduleArgs) => {
      const { data, error } = await supabase.rpc('schedule_pickup', {
        p_order_id: orderId,
        ...(address ? { p_address: address } : {}),
      })
      if (error) throw error
      const res = data as Result | null
      if (res?.reason === 'address_required') throw new Error(ADDRESS_REQUIRED_MSG)
      if (!res?.ok) throw new Error(res?.reason || 'Could not schedule pickup')
      return res
    },
    onMutate: () => onMessage(''),
    onSuccess: (data) => {
      invalidateOrderWorkflow(qc)
      onMessage(
        data.already_scheduled
          ? 'Pickup already on the Delivery board — assign a driver there.'
          : 'Pickup queued on Delivery — assign a driver and window there.',
      )
    },
    onError: (e) => onMessage(friendlyError(e), 'error'),
  })
}
