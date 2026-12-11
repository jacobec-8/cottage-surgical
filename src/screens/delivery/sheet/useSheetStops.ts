'use client'

import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../../lib/supabase'
import type { SheetStopBase } from '../driverSheet'

export type SheetStop = SheetStopBase & {
  id: string
  window_label: string | null
  address_line1: string | null
  address_city: string | null
  address_state: string | null
  address_zip: string | null
  notes: string | null
  order: {
    order_no: number
    payment_status: string | null
    payment_preference: string | null
    customer: { full_name: string; phone: string | null } | null
    rental_line_items: { quantity: number; equipment: { name: string } | null }[]
  } | null
}

// Only what staff already read on the board and the order view (RLS applies as usual).
const SHEET_SELECT =
  'id,leg_type,status,scheduled_date,window_start,window_label,requires_driver,driver_id,notes,' +
  'address_line1,address_city,address_state,address_zip,' +
  'driver:drivers!deliveries_driver_id_fkey(first_name,last_name),' +
  'order:rental_orders(order_no,payment_status,payment_preference,customer:customers(full_name,phone),rental_line_items(quantity,equipment:equipment_items(name)))'

/** Today's driver stops at one location, for the printed sheet. */
export function useSheetStops(locationId: string | null, today: string) {
  return useQuery({
    queryKey: ['deliveries', 'sheet', locationId, today],
    enabled: Boolean(locationId),
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('deliveries').select(SHEET_SELECT)
        .eq('location_id', locationId!)
        .eq('scheduled_date', today)
        .eq('requires_driver', true)
        .neq('status', 'cancelled')
        .overrideTypes<SheetStop[], { merge: false }>()
      if (error) throw new Error('Couldn’t load today’s stops. Please try again.')
      return data
    },
  })
}
