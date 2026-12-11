'use client'

import ProgressTrack from '../../components/ProgressTrack'
import { orderProgress, type ProgressOrder } from '../../lib/orderProgress'
import type { Deliv } from './types'

/** The stop's order as the shared progress track reads it, or null when the board query didn't load it. */
export function progressOrderOf(order: Deliv['order']): ProgressOrder | null {
  if (!order?.order_type || !order.status || !order.created_at || !order.deliveries) return null
  return {
    order_type: order.order_type,
    status: order.status,
    payment_status: order.payment_status,
    source: order.source ?? null,
    fulfillment_method: order.fulfillment_method ?? null,
    created_at: order.created_at,
    end_date: order.end_date ?? null,
    deliveries: order.deliveries,
    order_events: order.order_events ?? [],
  }
}

/** The same stages as the Orders list cards (orderProgress + ProgressTrack). */
export default function StopTrack({ d, className }: { d: Deliv; className: string }) {
  const order = progressOrderOf(d.order)
  if (!order) return null
  return <ProgressTrack stages={orderProgress(order)} className={className} />
}
