'use client'

import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { DRIVER_LOCATION_FIELDS } from '../../lib/driverLocations'
import type { DriverOption } from './types'

const STOP_FIELDS =
  'id,leg_type,status,scheduled_date,window_start,window_end,started_at,completed_at,address_line1,address_city,address_state,address_zip,driver_id,requires_driver,location_id,location:pickup_locations!deliveries_location_id_fkey(name),' +
  'driver:drivers!deliveries_driver_id_fkey(first_name,last_name)'

const ORDER_FIELDS =
  'id,order_no,payment_status,payment_preference,customer:customers(full_name),rental_line_items(quantity,equipment:equipment_items(name,image_url)),' +
  'rental_agreement:rental_agreements(required,accepted_at,accepted_name,accepted_via,emailed_at,email_count)'

/** What the shared progress track (orderProgress) reads from the stop's order. */
const ORDER_PROGRESS_FIELDS =
  'order_type,status,source,fulfillment_method,created_at,end_date,' +
  'deliveries(leg_type,requires_driver,status,scheduled_date,window_start,window_end,window_label,completed_at,driver:drivers!deliveries_driver_id_fkey(first_name,last_name)),' +
  'order_events(to_status,to_payment_status,changed_at)'

const STOP_EXTRAS = 'delivery_photos(storage_path,captured_at,notes),attempts:stop_attempts(reason,note,created_at)'

/** One stop as the driver's list and the request flow read it (shape: Deliv). */
export const STOP_SELECT = `${STOP_FIELDS},order:rental_orders(${ORDER_FIELDS}),${STOP_EXTRAS}`

/** The staff board's stop: the same, plus what its card's progress track needs. */
export const BOARD_STOP_SELECT = `${STOP_FIELDS},order:rental_orders(${ORDER_FIELDS},${ORDER_PROGRESS_FIELDS}),${STOP_EXTRAS}`

/** Every driver this scope can assign, home or shared; each stop lists only those set up for its location (3LOC-002). */
export function useActiveDrivers(enabled: boolean) {
  return useQuery({
    queryKey: ['drivers', 'active', 'locations'],
    enabled,
    queryFn: async () => {
      const { data } = await supabase
        .from('drivers')
        .select(`id,first_name,last_name,user_id,${DRIVER_LOCATION_FIELDS}`)
        .eq('status', 'active')
        .order('first_name')
      return (data ?? []) as DriverOption[]
    },
  })
}
