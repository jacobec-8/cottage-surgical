'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { invalidateOrderWorkflow } from '../../lib/workflowKeys'
import { DRIVER_BUSY_MSG, dispatchErrorMessage } from '../../lib/dispatchErrors'
import { ensureChanged } from '../../lib/saveErrors'
import { friendlyError } from '../orders/useSchedulePickup'
import { confirmRequest } from './confirmRequest'
import type { TypedAddress } from './scheduleChecks'

// The step box's actions (item 8): approve and schedule a delivery, book a
// return pickup, decline a request. Each uses the RPCs the Delivery board and
// Requests already use, so every database rule (paid before a driver, the
// rental agreement, driver time conflicts) still applies.

/** Driver (null while the rental agreement holds it), date and start time. */
export type StopPick = { driver: string | null; date: string; time: string }
type Notify = (message: string, tone?: 'error') => void

const DECLINE_FAILED = 'Couldn’t decline. Please try again.'
const CHECK_FAILED = 'Couldn’t check the driver’s other stops. Please try again.'

/** Refuse before anything is saved when the driver already has a stop then. */
async function ensureDriverFree(pick: StopPick): Promise<void> {
  if (!pick.driver) return
  const { data, error } = await supabase.rpc('get_busy_driver_ids', { p_date: pick.date, p_start: pick.time, p_end: null })
  if (error) {
    console.error('get_busy_driver_ids failed', error)
    throw new Error(CHECK_FAILED)
  }
  if (((data ?? []) as string[]).includes(pick.driver)) throw new Error(DRIVER_BUSY_MSG)
}

/** The delivery stop confirm_rental_request just created. */
async function deliveryStopId(orderId: string): Promise<string> {
  const { data, error } = await supabase.from('deliveries').select('id')
    .eq('order_id', orderId).eq('leg_type', 'delivery').neq('status', 'cancelled')
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error(dispatchErrorMessage(error))
  if (!data) throw new Error('The delivery stop wasn’t created.')
  return (data as { id: string }).id
}

/** Driver, date and time on the stop, as the Delivery board's form saves them (no end time: one hour). */
async function scheduleStop(stopId: string, pick: StopPick): Promise<void> {
  const { data, error } = await supabase.from('deliveries')
    .update({ driver_id: pick.driver, scheduled_date: pick.date, window_start: pick.time, window_end: null })
    .eq('id', stopId).select('id')
  if (error) throw new Error(dispatchErrorMessage(error))
  ensureChanged(data)
}

/**
 * Approve a paid delivery request on the units staff set (166) and schedule it. Refusals before approval
 * reject (the form says "Not saved"). If approval worked but the stop couldn't
 * take the driver, the order is approved and the step box offers the stop.
 */
export function useApproveAndSchedule(orderId: string, onMessage: Notify) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (pick: StopPick & { units: readonly string[] }): Promise<string | null> => {
      await ensureDriverFree(pick)
      await confirmRequest(orderId, pick.units)
      try {
        await scheduleStop(await deliveryStopId(orderId), pick)
        return null
      } catch (error) {
        return (error as Error).message || 'Please try again.'
      }
    },
    onSuccess: (problem, pick) => {
      invalidateOrderWorkflow(qc)
      if (problem) onMessage(`Approved, but the delivery wasn’t scheduled. ${problem}`, 'error')
      else onMessage(pick.driver ? 'Approved. Delivery scheduled.' : 'Approved. Date and time saved; assign the driver once the agreement is accepted.')
    },
  })
}

function addressArg(address: TypedAddress | null) {
  if (!address) return {}
  return { p_address: { line1: address.street.trim(), city: address.city.trim(), state: address.state.trim().toUpperCase(), zip: address.zip.trim() } }
}

type PickupResult = { ok?: boolean; reason?: string; already_scheduled?: boolean } | null

/** Book the return pickup with its driver, date and time in one go (schedule_pickup). */
export function useBookPickup(orderId: string, onMessage: Notify) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ pick, address }: { pick: StopPick; address: TypedAddress | null }) => {
      await ensureDriverFree(pick)
      const { data, error } = await supabase.rpc('schedule_pickup', {
        p_order_id: orderId,
        p_driver_id: pick.driver,
        p_scheduled_date: pick.date,
        p_window_start: pick.time,
        p_window_end: null,
        ...addressArg(address),
      })
      if (error) throw new Error(dispatchErrorMessage(error, '') || friendlyError(error))
      const res = data as PickupResult
      if (res?.reason === 'address_required') throw new Error('Enter where the driver should collect it.')
      if (!res?.ok) throw new Error('Couldn’t schedule the pickup. Please try again.')
      return Boolean(res.already_scheduled)
    },
    onSuccess: (already) => {
      invalidateOrderWorkflow(qc)
      onMessage(already ? 'This rental already has a return pickup.' : 'Pickup scheduled.')
    },
  })
}

/** Decline a request: cancel_order, as the Requests list does. */
export function useDeclineRequest(orderId: string, onMessage: Notify) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('cancel_order', { p_order_id: orderId, p_reason: 'Declined from new requests' })
      if (error) {
        console.error('cancel_order failed', error)
        throw new Error(DECLINE_FAILED)
      }
      if (!data?.ok) throw new Error(data?.reason === 'bad_state' ? 'This request was already handled.' : DECLINE_FAILED)
    },
    onMutate: () => onMessage(''),
    onSuccess: () => { invalidateOrderWorkflow(qc); onMessage('Request declined.') },
    onError: (error) => onMessage((error as Error).message || DECLINE_FAILED, 'error'),
  })
}
