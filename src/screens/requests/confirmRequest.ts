import { supabase } from '../../lib/supabase'
import { isUnitRefusal, unitRefusalMessage } from '../../lib/unitPicks'
import { shortageMessage, type Shortage } from './stock'

/** The server refused one of the units; `unitId` names it so its box can be cleared. */
export class UnitRefusedError extends Error {
  readonly unitId: string | null
  constructor(message: string, unitId: string | null) {
    super(message)
    this.name = 'UnitRefusedError'
    this.unitId = unitId
  }
}

/**
 * Accept a request on the units staff set (166), reserving its equipment and
 * creating its delivery or counter pickup (confirm_rental_request). Every
 * refusal rejects and nothing changes.
 */
export async function confirmRequest(orderId: string, units: readonly string[]): Promise<{ unallocated: number }> {
  const { data, error } = await supabase.rpc('confirm_rental_request', { p_order_id: orderId, p_units: units })
  if (error) throw error
  if (!data?.ok) {
    if (data?.reason === 'bad_state') throw new Error('This request was already handled.')
    if (data?.reason === 'out_of_stock') throw new Error(shortageMessage((data.shortages ?? []) as Shortage[]))
    if (isUnitRefusal(data)) throw new UnitRefusedError(unitRefusalMessage(data), data.unit_id ?? null)
    throw new Error(data?.reason || 'Couldn’t get it ready.')
  }
  return data as { unallocated: number }
}
