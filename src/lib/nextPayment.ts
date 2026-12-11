// The next monthly payment on a rental, for the line under the price on an order card.
// Same window and wording as Payments to collect on the staff dashboard.

import { daysBetween, DUE_SOON_DAYS } from '../screens/billing/derive.ts'

export type NextPaymentCharge = { status: string; next_due_date: string | null }

export type NextPaymentOrder = {
  order_type: string
  status: string
  payment_status: string | null
  end_date: string | null
  recurring_charges?: readonly NextPaymentCharge[] | null
}

export type NextPaymentTone = 'plain' | 'amber' | 'red'
export type NextPayment = { text: string; tone: NextPaymentTone }

/** Equipment is with the customer: the statuses the dashboard collects payments for. */
const OUT_WITH_CUSTOMER: ReadonlySet<string> = new Set(['active', 'delivered', 'overdue', 'pickup_scheduled'])
const DATE_FMT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** "2026-12-17" → "Dec 17", read as a calendar date so it never shifts a day. */
function shortDay(iso: string): string {
  return DATE_FMT.format(new Date(`${iso}T12:00:00Z`))
}

/** The charge still billing; ended or paused charges don't come due. */
function liveCharge(charges: readonly NextPaymentCharge[]): NextPaymentCharge | undefined {
  return charges.find((c) => c.status === 'current' || c.status === 'overdue')
}

/**
 * Null when there is nothing to collect: sales, rentals not out with the customer,
 * unpaid orders (the first payment is the order's own), and rentals that end before the next bill.
 */
export function nextPayment(o: NextPaymentOrder, today: string): NextPayment | null {
  if (o.order_type !== 'rental' || !OUT_WITH_CUSTOMER.has(o.status) || o.payment_status !== 'paid') return null
  const charge = liveCharge(o.recurring_charges ?? [])
  const due = charge?.next_due_date
  if (!charge || !due) return null

  const days = daysBetween(today, due)
  if (charge.status === 'overdue' || days < 0) {
    if (days >= 0) return { text: 'Payment late', tone: 'red' }
    const late = -days
    return { text: `Payment ${late} day${late === 1 ? '' : 's'} late`, tone: 'red' }
  }
  // It comes back on or before the due date, so that bill never comes.
  if (o.end_date && o.end_date <= due) return null
  if (days === 0) return { text: 'Payment due today', tone: 'amber' }
  if (days <= DUE_SOON_DAYS) return { text: `Payment due ${shortDay(due)}`, tone: 'amber' }
  return { text: `Next payment ${shortDay(due)}`, tone: 'plain' }
}
