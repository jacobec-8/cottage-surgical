'use client'

import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { ORDER_LIST_SELECT, type Order } from './types'

const LIVE = { staleTime: 0, refetchInterval: 15_000, refetchIntervalInBackground: true } as const

/**
 * The two lists behind the Orders tabs at the chosen pharmacy: confirmed work
 * (everything but requests and unpaid checkouts) and the unpaid checkouts.
 */
export function useOrderLists(locationId: string | null, enabled: boolean) {
  const work = useQuery({
    queryKey: ['orders', locationId],
    enabled,
    ...LIVE,
    queryFn: async () => {
      let query = supabase
        .from('rental_orders')
        .select(ORDER_LIST_SELECT)
        .not('status', 'in', '(requested,pending_payment)')
        .order('created_at', { ascending: false })
      if (locationId) query = query.eq('location_id', locationId)
      const { data, error } = await query.overrideTypes<Order[], { merge: false }>()
      if (error) throw error
      return data
    },
  })

  const unpaid = useQuery({
    queryKey: ['pending_payments', locationId],
    enabled,
    ...LIVE,
    queryFn: async () => {
      let query = supabase
        .from('rental_orders')
        .select(ORDER_LIST_SELECT)
        .eq('status', 'pending_payment')
        .order('created_at', { ascending: false })
      if (locationId) query = query.eq('location_id', locationId)
      const { data, error } = await query.overrideTypes<Order[], { merge: false }>()
      if (error) throw error
      return data
    },
  })

  return { work, unpaid }
}
