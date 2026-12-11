import { daysBetween, DUE_SOON_DAYS } from '../billing/derive.ts'
import { itemLabel, type OrderLines } from './itemLabel.ts'
import { shortDate } from './nextStep.ts'

// What staff need to do, first thing at login (owner, 2026-11-09): the monthly
// payments they have to collect. Nothing is charged automatically, so a due
// payment is a payment someone has to take. Pickups have their own panel (pickups.ts).

type Customer = { full_name: string | null; phone: string | null } | null

export type ToDoRental = {
  id: string
  status: string
  end_date: string | null
  customer: Customer
  rental_line_items: OrderLines
  recurring_charges: { status: string; next_due_date: string | null; amount: number | string }[]
}

export type ToDoRow = {
  orderId: string
  name: string
  phone: string | null
  item: string
  detail: string
  amount: number | null
  late: boolean
  /** Late first, then soonest. */
  sort: string
}

const daysLabel = (days: number, due: string) =>
  days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : days === 0 ? 'Due today' : `Due ${shortDate(due)}`

const sortKey = (late: boolean, date: string | null) => `${late ? 0 : 1}:${date ?? '9999-12-31'}`

/** Monthly payments that are late or due within a week. */
export function paymentsToCollect(rentals: readonly ToDoRental[], today: string): ToDoRow[] {
  return rentals.flatMap((r) => {
    const charge = r.recurring_charges.find((c) => c.status === 'current' || c.status === 'overdue')
    if (!charge?.next_due_date) return []
    const days = daysBetween(today, charge.next_due_date)
    const late = charge.status === 'overdue' || days < 0
    if (!late && days > DUE_SOON_DAYS) return []
    return [{
      orderId: r.id, name: r.customer?.full_name ?? 'Customer', phone: r.customer?.phone ?? null, item: itemLabel(r.rental_line_items),
      detail: late && days >= 0 ? 'Late' : daysLabel(days, charge.next_due_date), amount: Number(charge.amount), late,
      sort: sortKey(late, charge.next_due_date),
    }]
  }).sort((a, b) => a.sort.localeCompare(b.sort))
}
