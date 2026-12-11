'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { invalidateOrderWorkflow } from '../../lib/workflowKeys'
import { agreementErrorMessage } from '../../lib/rentalAgreement'
import { lifecycleError } from './cardParts'
import type { Deliv } from './types'

/** Staff finishing a stop: "Mark delivered/picked up (no photo)" and in-store "Mark picked up". */
export function useStaffCompletion(d: Deliv, onError: (message: string) => void, onStart: () => void) {
  const qc = useQueryClient()
  // Completing flips billing and stock, so refresh the whole order workflow.
  const complete = (rpc: 'complete_delivery' | 'complete_store_pickup', args: Record<string, unknown>) => async () => {
    const { data, error } = await supabase.rpc(rpc, args)
    // Nothing is handed over before the customer accepts the rental agreement (159).
    if (error) throw new Error(agreementErrorMessage(error.message, true) ?? error.message)
    if (!data?.ok) throw new Error(lifecycleError(data))
  }
  const handlers = { onMutate: onStart, onSuccess: () => invalidateOrderWorkflow(qc), onError: (e: Error) => onError(e.message) }
  const override = useMutation({ mutationFn: complete('complete_delivery', { p_delivery_id: d.id, p_photo_path: null }), ...handlers })
  const storePickup = useMutation({ mutationFn: complete('complete_store_pickup', { p_delivery_id: d.id }), ...handlers })
  return { override, storePickup }
}
