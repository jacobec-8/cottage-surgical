import type { Tone } from '../status.ts'
import { orderTone, statusLabel } from '../status.ts'
import type { StaffFocus, StaffIntent } from './intent.ts'

// Turns a classified question plus the orders this staff member can see into
// the reply. Every fact comes from these rows; nothing is made up.

export type AskCustomer = { id: string; full_name: string; phone: string | null; address_city: string | null }
export type AskDelivery = {
  leg_type: string
  status: string
  scheduled_date: string | null
  window_label: string | null
  completed_at: string | null
  driver: { first_name: string; last_name: string } | null
}
export type AskCharge = { amount: number; status: string; next_due_date: string | null; last_billed_on: string | null }
type AskAgreement = { required: boolean; accepted_at: string | null }
export type AskOrder = {
  id: string
  order_no: number
  order_type: string
  status: string
  payment_status: string | null
  created_at: string
  closed_at?: string | null
  location?: { name: string } | null
  customer: AskCustomer | null
  rental_line_items: { quantity: number; is_active: boolean; equipment: { name: string } | null }[]
  deliveries: AskDelivery[]
  recurring_charges?: AskCharge[] | null
  rental_agreement?: AskAgreement | AskAgreement[] | null
}

export type AnswerRow = { id: string; title: string; detail: string; tone: Tone }
export type CustomerChoice = { id: string; label: string }
export type StaffAnswer = {
  readonly text: string
  readonly rows: readonly AnswerRow[]
  readonly choices: readonly CustomerChoice[]
  readonly focus: StaffFocus | null
}
export type AnswerOptions = {
  /** Today in the store's timezone, YYYY-MM-DD. */
  today: string
  showMoney: boolean
  storeName: string
  /** True when looking across several stores (order numbers repeat per store). */
  allStores?: boolean
  customerId?: string | null
  orderId?: string | null
}

export const STORE_TIMEZONE = 'America/New_York'
const MAX_ROWS = 6
const NOT_WORK = new Set(['closed', 'cancelled', 'requested', 'pending_payment'])
const STOPPED_CHARGE = new Set(['ended', 'paused', 'cancelled'])
const LEG_DONE = new Set(['completed', 'cancelled'])

const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`
/** A date-only value (YYYY-MM-DD) as "Dec 15". */
function day(date: string): string {
  return new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}
/** A moment in time as the store's calendar day, "Dec 15". */
function storeDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: STORE_TIMEZONE })
}
function storeDayTime(iso: string): string {
  const time = new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: STORE_TIMEZONE })
  return `${storeDay(iso)} at ${time}`
}
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
/** Today in the store's timezone, whatever the device's own zone. */
export function storeToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: STORE_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

const customerName = (o: AskOrder) => o.customer?.full_name ?? 'No customer'
function itemName(o: AskOrder): string {
  const names = o.rental_line_items.filter((l) => l.is_active !== false).map((l) => l.equipment?.name).filter(Boolean) as string[]
  if (names.length === 0) return o.order_type === 'purchase' ? 'Purchase' : 'Rental'
  return names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`
}
/** The live monthly charge billed soonest. */
function liveCharge(o: AskOrder): AskCharge | null {
  return (o.recurring_charges ?? [])
    .filter((c) => !STOPPED_CHARGE.has(c.status) && c.next_due_date)
    .sort((a, b) => a.next_due_date!.localeCompare(b.next_due_date!))[0] ?? null
}
function agreement(o: AskOrder): AskAgreement | null {
  const a = o.rental_agreement
  return Array.isArray(a) ? a[0] ?? null : a ?? null
}
const legDone = (d: AskDelivery) => Boolean(d.completed_at) || LEG_DONE.has(d.status)
/** The stop that matters: the next unfinished one, else the most recently completed. */
function leg(o: AskOrder, type: 'delivery' | 'pickup'): AskDelivery | null {
  const legs = o.deliveries.filter((d) => d.leg_type === type && d.status !== 'cancelled')
  const open = legs.filter((d) => !legDone(d)).sort((a, b) => (a.scheduled_date ?? '9999').localeCompare(b.scheduled_date ?? '9999'))
  if (open.length) return open[0]
  return legs.filter((d) => d.completed_at).sort((a, b) => b.completed_at!.localeCompare(a.completed_at!))[0] ?? legs[0] ?? null
}
const todayStop = (d: AskDelivery, today: string) => d.scheduled_date === today && !legDone(d) && d.status !== 'failed'
const driverName = (d: AskDelivery) => (d.driver ? d.driver.first_name : null)
const when = (d: AskDelivery) => [d.scheduled_date ? day(d.scheduled_date) : null, d.window_label].filter(Boolean).join(', ')

function row(o: AskOrder, detail: string, opts: AnswerOptions): AnswerRow {
  const store = opts.allStores && o.location?.name ? ` · ${o.location.name}` : ''
  return { id: o.id, title: `#${o.order_no} ${customerName(o)}`, detail: `${detail}${store}`, tone: orderTone(o) }
}
const statusLine = (o: AskOrder) => `${itemName(o)} · ${statusLabel(o.status)}`
function answer(text: string, rows: AnswerRow[] = [], focus: StaffFocus | null = null, choices: CustomerChoice[] = []): StaffAnswer {
  const more = rows.length > MAX_ROWS ? ` Showing ${MAX_ROWS} of ${rows.length}.` : ''
  return { text: `${text}${more}`, rows: rows.slice(0, MAX_ROWS), choices, focus }
}
const focusOn = (o: AskOrder): StaffFocus => ({ order_id: o.id, order_no: o.order_no, customer_id: o.customer?.id ?? null, customer: o.customer?.full_name ?? null })
const newestFirst = (a: AskOrder, b: AskOrder) => b.created_at.localeCompare(a.created_at)
const uniqueById = (list: AskOrder[]) => [...new Map(list.map((o) => [o.id, o])).values()]

function matchCustomers(orders: readonly AskOrder[], name: string): AskCustomer[] {
  const words = name.toLowerCase().split(/\s+/).filter(Boolean)
  const byId = new Map<string, AskCustomer>()
  for (const o of orders) {
    const c = o.customer
    if (c && words.every((w) => c.full_name.toLowerCase().includes(w))) byId.set(c.id, c)
  }
  return [...byId.values()]
}
function choiceLabel(c: AskCustomer): string {
  return [c.full_name, c.address_city, c.phone ? `…${c.phone.replace(/\D/g, '').slice(-4)}` : null].filter(Boolean).join(' · ')
}

type Target = { orders: AskOrder[] } | { reply: StaffAnswer }

/** The orders a question is about: one order (by id or number), or one customer's orders, newest first. */
function target(intent: StaffIntent, orders: readonly AskOrder[], opts: AnswerOptions): Target {
  if (opts.orderId) {
    const found = orders.filter((o) => o.id === opts.orderId)
    if (found.length) return { orders: found }
  }
  if (intent.order_no) {
    const found = orders.filter((o) => o.order_no === intent.order_no).sort(newestFirst)
    return found.length ? { orders: found } : { reply: answer(`I can't find #${intent.order_no} at ${opts.storeName}.`) }
  }
  if (opts.customerId) {
    const found = orders.filter((o) => o.customer?.id === opts.customerId).sort(newestFirst)
    return found.length ? { orders: found } : { reply: answer(`That customer has no orders at ${opts.storeName}.`) }
  }
  if (!intent.customer) return { reply: answer('Which order or customer? Give me an order number or a name.') }
  const matches = matchCustomers(orders, intent.customer)
  if (matches.length === 0) return { reply: answer(`No customer named ${intent.customer} has orders at ${opts.storeName}.`) }
  if (matches.length > 1) {
    return { reply: answer(`${matches.length} customers are named ${intent.customer}. Which one?`, [], null, matches.map((c) => ({ id: c.id, label: choiceLabel(c) }))) }
  }
  return { orders: orders.filter((o) => o.customer?.id === matches[0].id).sort(newestFirst) }
}
/** For a customer's orders, the one that matters now: the newest still in progress, else the newest. */
const current = (list: AskOrder[]) => list.find((o) => !['closed', 'cancelled'].includes(o.status)) ?? list[0]

function paymentAnswer(o: AskOrder, opts: AnswerOptions): StaffAnswer {
  const charge = liveCharge(o)
  const due = charge?.next_due_date
  const next = due ? ` ${due < opts.today ? 'Billing past due since' : 'Next due'} ${day(due)}${opts.showMoney ? ` (${money(charge!.amount)})` : ''}.` : ''
  const last = charge?.last_billed_on ? ` Last billed ${day(charge.last_billed_on)}.` : ''
  const head = o.payment_status === 'paid' ? 'Yes, paid.'
    : o.payment_status === 'refunded' ? 'Refunded.'
    : `Not yet: payment is ${o.payment_status ? o.payment_status.replace(/_/g, ' ') : 'not recorded'}.`
  return answer(`#${o.order_no} ${itemName(o)}: ${head}${last}${next}`, [row(o, statusLine(o), opts)], focusOn(o))
}

function renewalAnswer(o: AskOrder, opts: AnswerOptions): StaffAnswer {
  const charge = liveCharge(o)
  if (!charge || !charge.next_due_date) return answer(`#${o.order_no} has no monthly billing running (a purchase, or not started or ended).`, [row(o, statusLine(o), opts)], focusOn(o))
  const amount = opts.showMoney ? ` for ${money(charge.amount)}` : ''
  const last = charge.last_billed_on ? ` Last billed ${day(charge.last_billed_on)}.` : ''
  const head = charge.next_due_date < opts.today ? `billing is past due since ${day(charge.next_due_date)}` : `renews ${day(charge.next_due_date)}`
  return answer(`#${o.order_no} ${head}${amount}.${last}`, [row(o, `${itemName(o)} · ${head}`, opts)], focusOn(o))
}

function deliveryAnswer(o: AskOrder, opts: AnswerOptions): StaffAnswer {
  const d = leg(o, 'delivery')
  const a = agreement(o)
  const signed = a?.required ? (a.accepted_at ? ' Agreement signed.' : ' Agreement not signed yet.') : ''
  let head: string
  if (!d) head = `No delivery is set up for #${o.order_no}.`
  else if (d.completed_at || d.status === 'completed') head = `Yes. Delivered${d.completed_at ? ` ${storeDayTime(d.completed_at)}` : ''}${driverName(d) ? ` by ${driverName(d)}` : ''}.`
  else if (d.status === 'failed') head = `No. The delivery${d.scheduled_date ? ` on ${day(d.scheduled_date)}` : ''} was marked failed.`
  else if (d.scheduled_date) head = `Not yet. Scheduled ${when(d)}${driverName(d) ? ` with ${driverName(d)}` : ''}.`
  else head = o.status === 'scheduled' ? 'Not yet. It’s scheduled, but the stop has no date yet.' : 'Not yet, and no date is set.'
  const pickup = leg(o, 'pickup')
  const pickupLine = !pickup ? '' : pickup.completed_at ? ` Picked up ${storeDayTime(pickup.completed_at)}.` : pickup.scheduled_date && !legDone(pickup) ? ` Pickup set for ${when(pickup)}.` : ''
  return answer(`#${o.order_no} ${itemName(o)}: ${head}${signed}${pickupLine}`, [row(o, statusLine(o), opts)], focusOn(o))
}

function oneOrderAnswer(kind: StaffIntent['intent'], o: AskOrder, opts: AnswerOptions): StaffAnswer {
  if (kind === 'payment') return paymentAnswer(o, opts)
  if (kind === 'renewal') return renewalAnswer(o, opts)
  if (kind === 'delivery') return deliveryAnswer(o, opts)
  return answer(`#${o.order_no} ${customerName(o)}: ${statusLine(o)}.`, [row(o, statusLine(o), opts)], focusOn(o))
}

export function answerIntent(intent: StaffIntent, orders: readonly AskOrder[], opts: AnswerOptions): StaffAnswer {
  const work = orders.filter((o) => !NOT_WORK.has(o.status))
  switch (intent.intent) {
    case 'needs_today': {
      const requests = orders.filter((o) => o.status === 'requested')
      const overdue = work.filter((o) => o.status === 'overdue')
      const today = work.filter((o) => o.status !== 'overdue' && o.deliveries.some((d) => todayStop(d, opts.today)))
      const total = requests.length + today.length + overdue.length
      if (total === 0) {
        return work.length
          ? answer(`Nothing is due today. ${work.length} order${work.length > 1 ? 's are' : ' is'} open:`, [...work].sort(newestFirst).map((o) => row(o, statusLine(o), opts)))
          : answer(`Nothing needs you today at ${opts.storeName}, and no orders are open.`)
      }
      const parts = [
        requests.length && `${requests.length} request${requests.length > 1 ? 's' : ''} to approve`,
        today.length && `${today.length} stop${today.length > 1 ? 's' : ''} today`,
        overdue.length && `${overdue.length} overdue`,
      ].filter(Boolean).join(', ')
      const rows = [
        ...overdue.map((o) => row(o, `${itemName(o)} · overdue`, opts)),
        ...today.map((o) => { const d = o.deliveries.find((x) => todayStop(x, opts.today))!; return row(o, `${d.leg_type === 'pickup' ? 'Pickup' : 'Delivery'} today${d.window_label ? `, ${d.window_label}` : ''}`, opts) }),
        ...requests.map((o) => row(o, `${itemName(o)} · request`, opts)),
      ]
      return answer(`${total} need${total === 1 ? 's' : ''} you today: ${parts}.`, rows)
    }
    case 'open_orders':
      return work.length ? answer(`${work.length} open order${work.length > 1 ? 's' : ''} at ${opts.storeName}, newest first:`, [...work].sort(newestFirst).map((o) => row(o, statusLine(o), opts))) : answer(`No open orders at ${opts.storeName}.`)
    case 'overdue_pickups': {
      const late = work.filter((o) => o.status === 'overdue' || o.deliveries.some((d) => d.leg_type === 'pickup' && d.scheduled_date && d.scheduled_date < opts.today && !legDone(d)))
      return late.length ? answer(`${late.length} overdue:`, late.map((o) => row(o, `${itemName(o)} · ${statusLabel(o.status)}`, opts))) : answer('Nothing is overdue.')
    }
    case 'renewals_due': {
      const days = intent.days ?? 7
      const until = addDays(opts.today, days)
      const billed = work.map((o) => ({ o, c: liveCharge(o) })).filter((x): x is { o: AskOrder; c: AskCharge } => x.c !== null)
      const pastDue = billed.filter((x) => x.c.next_due_date! < opts.today).sort((a, b) => a.c.next_due_date!.localeCompare(b.c.next_due_date!))
      const due = billed.filter((x) => x.c.next_due_date! >= opts.today && x.c.next_due_date! <= until).sort((a, b) => a.c.next_due_date!.localeCompare(b.c.next_due_date!))
      const span = days === 7 ? 'this week' : `in the next ${days} days`
      const amount = (c: AskCharge) => (opts.showMoney ? ` · ${money(c.amount)}` : '')
      const rows = [
        ...pastDue.map(({ o, c }) => row(o, `${itemName(o)} · past due since ${day(c.next_due_date!)}${amount(c)}`, opts)),
        ...due.map(({ o, c }) => row(o, `${itemName(o)} · renews ${day(c.next_due_date!)}${amount(c)}`, opts)),
      ]
      const head = due.length ? `${due.length} renew${due.length > 1 ? '' : 's'} ${span}` : `Nothing renews ${span}`
      const late = pastDue.length ? `${due.length ? ', and' : '. But'} ${pastDue.length} ${pastDue.length > 1 ? 'are' : 'is'} past due` : ''
      return answer(`${head}${late}${rows.length ? ':' : '.'}`, rows)
    }
    case 'recent_closed': {
      const closed = orders.filter((o) => o.status === 'closed').sort((a, b) => (b.closed_at ?? b.created_at).localeCompare(a.closed_at ?? a.created_at))
      return closed.length ? answer('Most recently closed:', closed.map((o) => row(o, `${itemName(o)} · closed${o.closed_at ? ` ${storeDay(o.closed_at)}` : ''}`, opts))) : answer('No closed orders yet.')
    }
    case 'order_history': {
      const t = target(intent, orders, opts)
      if ('reply' in t) return t.reply
      const name = customerName(t.orders[0])
      const c = t.orders[0].customer
      return answer(`${t.orders.length} order${t.orders.length > 1 ? 's' : ''} for ${name}, newest first:`,
        t.orders.map((o) => row(o, `${statusLine(o)} · ${storeDay(o.created_at)}`, opts)),
        { order_id: null, order_no: null, customer_id: c?.id ?? null, customer: name })
    }
    case 'order_status':
    case 'payment':
    case 'renewal':
    case 'delivery': {
      const t = target(intent, orders, opts)
      if ('reply' in t) return t.reply
      // The same number at several stores: answer for each, labelled, never pick one silently.
      const byNumber = intent.order_no && !opts.orderId ? uniqueById(t.orders.filter((o) => o.order_no === intent.order_no)) : []
      if (byNumber.length > 1) {
        const parts = byNumber.map((o) => ({ o, a: oneOrderAnswer(intent.intent, o, { ...opts, allStores: true }) }))
        return answer(
          `#${intent.order_no} is at ${byNumber.length} stores. ${parts.map(({ o, a }) => `${o.location?.name ?? 'Another store'}: ${a.text}`).join(' ')}`,
          parts.flatMap(({ a }) => [...a.rows]),
        )
      }
      return oneOrderAnswer(intent.intent, current(t.orders), opts)
    }
    default:
      return answer('I can look up what needs you today, open and overdue orders, payments, renewals, deliveries and a customer’s order history. Try “what renews this week?” or “did #1040 pay?”')
  }
}
