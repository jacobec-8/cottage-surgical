// Once an order is paid, online or in store, its payment status locks
// (owner's board, 2026-12-10, item 9). Not paid stays editable. The database
// refuses the change by every route (163); this says why on screen.

import { orderPaymentState, paymentStateLabel, type OrderPaymentState } from './format.ts'

export type PaidEvent = { to_payment_status: string | null; changed_at: string; changed_by?: string | null }

export type LockOrder = {
  payment_status: string | null
  payment_preference?: string | null
  stripe_session_id?: string | null
  order_events?: readonly PaidEvent[] | null
}

type PaidState = Extract<OrderPaymentState, 'paid_online' | 'paid_in_store'>

export type PaymentLock =
  | { locked: false; state: OrderPaymentState }
  | { locked: true; state: PaidState; label: string; line: string }

const LOCKED = 'Can’t be changed.'
/** Stores run on Eastern time, as the progress track does. */
const BUSINESS_TZ = 'America/New_York'
const PARTS = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: BUSINESS_TZ,
})

function businessParts(ts: string): Record<string, string> {
  return Object.fromEntries(PARTS.formatToParts(new Date(ts)).map((p) => [p.type, p.value]))
}

/** "Dec 8", on the store's calendar. */
function storeDay(ts: string): string {
  const p = businessParts(ts)
  return `${p.month} ${p.day}`
}

/** "Dec 10, 9:14 AM", built by hand so every runtime prints the same spaces. */
function storeDayTime(ts: string): string {
  const p = businessParts(ts)
  const hours = Number(p.hour) % 24
  const h12 = ((hours + 11) % 12) + 1
  return `${p.month} ${p.day}, ${h12}:${p.minute} ${hours < 12 ? 'AM' : 'PM'}`
}

/** The latest change that made the order paid, or null. */
export function paidEvent(events: readonly PaidEvent[] | null | undefined): PaidEvent | null {
  const paid = (events ?? []).filter((e) => e.to_payment_status === 'paid')
  return [...paid].sort((a, b) => b.changed_at.localeCompare(a.changed_at))[0] ?? null
}

/** "Priya Sharma" → "Priya S."; one word stays as it is; blank → null. */
export function shortName(full: string | null | undefined): string | null {
  const words = (full ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return null
  if (words.length === 1) return words[0]
  return `${words[0]} ${words[words.length - 1].charAt(0).toUpperCase()}.`
}

const withDay = (text: string, day: string | null) => `${day ? `${text}, ${day}` : text}. ${LOCKED}`

function onlineLine(o: LockOrder, event: PaidEvent | null, recorder: string | null): string {
  // Card payments come through checkout; without one, staff recorded it.
  if (o.stripe_session_id) return withDay('Paid by card at checkout', event ? storeDayTime(event.changed_at) : null)
  return withDay(`Marked paid online${recorder ? ` by ${recorder}` : ''}`, event ? storeDay(event.changed_at) : null)
}

function storeLine(event: PaidEvent | null, recorder: string | null): string {
  return withDay(`Recorded at the counter${recorder ? ` by ${recorder}` : ''}`, event ? storeDay(event.changed_at) : null)
}

/** Whether the payment box locks, and the one line that says how it was paid. */
export function paymentLock(o: LockOrder, recorder: string | null): PaymentLock {
  const state = orderPaymentState(o.payment_status, o.payment_preference)
  if (state !== 'paid_online' && state !== 'paid_in_store') return { locked: false, state }
  const event = paidEvent(o.order_events)
  const line = state === 'paid_online' ? onlineLine(o, event, recorder) : storeLine(event, recorder)
  return { locked: true, state, label: paymentStateLabel(state), line }
}
