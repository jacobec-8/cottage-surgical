// The table behind the "Out with customers" tile (owner, 2026-12-10, board item 10):
// who has what, how to reach them, and when they next pay.

import { nextPayment, type NextPayment, type NextPaymentCharge } from '../../lib/nextPayment.ts'
import { formatPhone, phoneHref } from '../../lib/phoneDisplay.ts'
import { itemLabel, type OrderLines } from './itemLabel.ts'
import { shortDate } from './nextStep.ts'

/** Out with a customer: the same set as the "Out with customers" tile. */
export const ACTIVE_RENTAL_STATUSES = ['active', 'delivered', 'overdue', 'pickup_scheduled'] as const
const OUT: ReadonlySet<string> = new Set(ACTIVE_RENTAL_STATUSES)

export type OutOrder = {
  id: string
  order_no: number
  status: string
  order_type: string
  payment_status: string | null
  start_date: string | null
  end_date: string | null
  customer: { full_name: string | null; phone: string | null } | null
  lines: OrderLines
  recurring_charges: readonly NextPaymentCharge[] | null
}

export type OutRow = {
  orderId: string
  orderNo: number
  name: string
  phone: string
  phoneHref: string | null
  equipment: string
  outSince: string
  next: NextPayment | null
}

/** Under a "Next payment" heading a plain date says it all; due soon or late keeps its words. */
function nextCell(o: OutOrder, today: string): NextPayment | null {
  const next = nextPayment(o, today)
  if (next?.tone !== 'plain') return next
  const due = (o.recurring_charges ?? []).find((c) => c.status === 'current')?.next_due_date
  return due ? { text: shortDate(due), tone: 'plain' } : next
}

/** One row per order the tile counts, in the order given. */
export function outWithCustomerRows(orders: readonly OutOrder[], today: string): OutRow[] {
  return orders.filter((o) => OUT.has(o.status)).map((o) => ({
    orderId: o.id,
    orderNo: o.order_no,
    name: o.customer?.full_name ?? 'Customer',
    phone: formatPhone(o.customer?.phone),
    phoneHref: phoneHref(o.customer?.phone),
    equipment: itemLabel(o.lines ?? []),
    outSince: o.start_date ? shortDate(o.start_date) : '—',
    next: nextCell(o, today),
  }))
}
