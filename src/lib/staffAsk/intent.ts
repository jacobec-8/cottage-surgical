// What a staff question is asking for. The AI only classifies the question
// into one of these; the answer is looked up in the database and filled in
// by answer.ts. No customer records are ever sent to the model, not even the
// name of the order being discussed: the model only says whether the question
// refers back ("it", "he"), and the app fills that in itself.

export const STAFF_INTENTS = [
  'needs_today',
  'open_orders',
  'overdue_pickups',
  'renewals_due',
  'recent_closed',
  'order_status',
  'payment',
  'renewal',
  'delivery',
  'order_history',
  'unknown',
] as const

export type StaffIntentKind = (typeof STAFF_INTENTS)[number]

export type StaffIntent = {
  readonly intent: StaffIntentKind
  readonly order_no: number | null
  readonly customer: string | null
  readonly days: number | null
  /** The question refers back to the order or person discussed before. */
  readonly uses_focus: boolean
}

/** What the conversation was last about; kept in the browser only. */
export type StaffFocus = {
  readonly order_id: string | null
  readonly order_no: number | null
  readonly customer_id: string | null
  readonly customer: string | null
}

export const UNKNOWN_INTENT: StaffIntent = { intent: 'unknown', order_no: null, customer: null, days: null, uses_focus: false }
const MAX_DAYS = 60
const MAX_QUESTION_CHARS = 300

export function cleanQuestion(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const question = value.trim()
  return question && question.length <= MAX_QUESTION_CHARS ? question : null
}

export function buildIntentPrompt(hasFocus: boolean): string {
  return `You classify a question from a staff member of a home medical equipment store about their orders. You never answer it; another system looks the answer up.

Intents:
- needs_today: what needs doing today, what's open today, today's deliveries/pickups
- open_orders: what orders are open or active right now
- overdue_pickups: rentals overdue or pickups that are late
- renewals_due: rentals renewing or billing soon, or billing past due (use days, e.g. "this week" = 7, "this month" = 30)
- recent_closed: recently closed or finished orders
- order_status: the status of one order or one customer's order
- payment: whether an order or customer has paid, owes money, or payment status
- renewal: when one order or customer's rental renews or is next billed
- delivery: whether one order was delivered or picked up, when, by whom
- order_history: a customer's past and current orders
- unknown: anything else

Fields:
- order_no: the order number if one is named (e.g. "#1044", "order 1044", "1044"), else null
- customer: the customer's name exactly as written if one is named, else null
- days: a number of days only for renewals_due, else null
- uses_focus: ${hasFocus ? 'true if the question refers back to the order or person discussed before ("it", "that order", "he", "she", "they", "them") and names no order number or customer; else false' : 'always false'}

Reply with only one JSON object: {"intent": "...", "order_no": null, "customer": null, "days": null, "uses_focus": false}`
}

/** The model's reply, checked field by field; anything unexpected becomes unknown. */
export function parseIntent(raw: string): StaffIntent {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '')
  if (/<think>/.test(text)) return UNKNOWN_INTENT
  const match = /\{[\s\S]*?\}/.exec(text)
  if (!match) return UNKNOWN_INTENT
  let value: unknown
  try {
    value = JSON.parse(match[0])
  } catch {
    return UNKNOWN_INTENT
  }
  if (typeof value !== 'object' || value === null) return UNKNOWN_INTENT
  const v = value as Record<string, unknown>
  const intent = STAFF_INTENTS.find((i) => i === v.intent) ?? 'unknown'
  const rawNo = typeof v.order_no === 'string' ? Number(v.order_no.replace(/\D/g, '')) : v.order_no
  const orderNo = typeof rawNo === 'number' && Number.isInteger(rawNo) && rawNo > 0 ? rawNo : null
  const customer = typeof v.customer === 'string' && v.customer.trim() ? v.customer.trim().slice(0, 80) : null
  const days = typeof v.days === 'number' && v.days > 0 ? Math.min(Math.round(v.days), MAX_DAYS) : null
  return { intent, order_no: orderNo, customer, days, uses_focus: v.uses_focus === true && !orderNo && !customer }
}
