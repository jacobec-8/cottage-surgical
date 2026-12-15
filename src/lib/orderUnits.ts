// The unit boxes' two lookups (166): the list of free units for one product at
// one pharmacy, and a scanned or typed code.
import { supabase } from './supabase'
import type { ScanResult } from '../screens/orders/unitScan'

export type UnitChoice = {
  unit_id: string
  asset_tag: string | null
  serial_number: string | null
  unit_label: string
  in_since: string | null
  condition_notes: string | null
  held_here: boolean
}

export type FoundUnit = ScanResult & { unit_id?: string; serial_number?: string | null; held_here?: boolean }

const LIST_FAILED = 'Couldn’t load the units. Please try again.'
const LOOKUP_FAILED = 'Couldn’t look up that code. Please try again.'

export const unitChoicesKey = (locationId: string, itemId: string, orderId: string | null) =>
  ['unit_choices', locationId, itemId, orderId] as const

/** Free units of this product at this pharmacy, plus any already held for this order; held first, then oldest. */
export async function fetchUnitChoices(locationId: string, itemId: string, orderId: string | null): Promise<UnitChoice[]> {
  const { data, error } = await supabase.rpc('order_unit_choices', { p_location: locationId, p_item: itemId, p_order: orderId })
  if (error) {
    console.error('order_unit_choices failed', { locationId, itemId, orderId, error })
    throw new Error(LIST_FAILED)
  }
  return (data ?? []) as UnitChoice[]
}

/** The unit a scanned or typed code names for this product here, or why it can't go on the order. */
export async function findOrderUnit(locationId: string, itemId: string, code: string, orderId: string | null): Promise<FoundUnit> {
  const { data, error } = await supabase.rpc('find_order_unit', { p_location: locationId, p_item: itemId, p_code: code, p_order: orderId })
  if (error) {
    console.error('find_order_unit failed', { locationId, itemId, orderId, error })
    throw new Error(LOOKUP_FAILED)
  }
  return (data ?? { ok: false }) as FoundUnit
}
