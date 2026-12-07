// Every rental needs the customer to accept the rental agreement (159).
// Website: a ticked box at checkout. Staff-made rentals: an emailed link.
// No driver and no counter hand-over until it's accepted; the database holds the same rule.

export type RentalAgreementState = {
  required: boolean
  accepted_at: string | null
  accepted_name: string | null
  accepted_via: 'website' | 'email_link' | string | null
  emailed_at: string | null
  emailed_to?: string | null
  email_count: number
}

export const AGREEMENT_PAGE = '/rental-agreement'
export const AGREEMENT_UNTICKED_MSG = 'Please accept the rental agreement to continue.'
export const AGREEMENT_DRIVER_MSG = 'The customer hasn’t accepted the rental agreement yet. You can assign a driver once it’s accepted.'
export const AGREEMENT_HANDOVER_MSG = 'The customer hasn’t accepted the rental agreement yet. Hand the equipment over once it’s accepted.'
export const NEW_ORDER_DRIVER_NOTE = 'Assign a driver once the customer accepts the rental agreement. It’s emailed to them when you save.'
export const NEW_ORDER_DRIVER_NOTE_NO_EMAIL = 'Assign a driver once the customer accepts the rental agreement. Add their email so it can be sent to them.'

export const SEND_AGREEMENT_REASONS: Record<string, string> = {
  no_email: 'Add the customer’s email first, then send the agreement.',
  already_accepted: 'The customer has already accepted the rental agreement.',
  not_required: 'This order doesn’t need a rental agreement.',
  forbidden: 'You can’t send this order’s rental agreement.',
  not_found: 'This order wasn’t found. Reload the page and try again.',
  order_closed: 'This order is closed, so the agreement isn’t needed.',
}

/** The order's agreement, whether the API returns it as an object or a one-row list. */
export function agreementOf(value: RentalAgreementState | RentalAgreementState[] | null | undefined): RentalAgreementState | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

/** True while the customer still has to accept: nothing leaves the store until then. */
export function agreementPending(a: RentalAgreementState | null | undefined): boolean {
  return Boolean(a?.required && !a.accepted_at)
}

export function acceptedViaLabel(via: string | null | undefined): string {
  return via === 'email_link' ? 'from the emailed link' : 'on the website'
}

/** "Maria Lopez hasn't accepted…" when the name is known. */
export function driverLockMessage(customerName: string | null | undefined): string {
  const name = customerName?.trim()
  return name ? `${name} hasn’t accepted the rental agreement yet. You can assign a driver once it’s accepted.` : AGREEMENT_DRIVER_MSG
}

export function handoverLockMessage(customerName: string | null | undefined): string {
  const name = customerName?.trim()
  return name ? `${name} hasn’t accepted the rental agreement yet. Hand the equipment over once it’s accepted.` : AGREEMENT_HANDOVER_MSG
}

/** The linked agreement page; with a pharmacy, it names it as the rental agent. */
export function agreementPageHref(locationId: string | null | undefined): string {
  return locationId ? `${AGREEMENT_PAGE}?location=${encodeURIComponent(locationId)}` : AGREEMENT_PAGE
}

/** The database's refusal ("agreement_required: …") in staff words; null for anything else. */
export function agreementErrorMessage(message: string | null | undefined, handover = false): string | null {
  if (!message?.startsWith('agreement_required:')) return null
  return handover ? AGREEMENT_HANDOVER_MSG : AGREEMENT_DRIVER_MSG
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A link token or location id from the address bar: a UUID, or nothing. */
export function uuidOrNull(value: string | null | undefined): string | null {
  return value && UUID.test(value) ? value.toLowerCase() : null
}

/** How the agreement page lays the stored text out. Only line breaks are added; the words never change. */
export type AgreementBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; intro: string; items: string[] }

// No lookbehind: older Safari can't parse it, and checkout loads this file.
const SENTENCE_END = /([.!?])\s+(?=[A-Z])/g
const MARK = '\u0000'
const CLAUSE_BREAK = /;\s+/
const MIN_LIST_ITEMS = 3

const firstWord = (value: string) => value.match(/^[a-z]+/i)?.[0] ?? null

/** "X agrees that A; that B; that C." becomes the intro "X agrees" and the items "that A;", "that B;", "that C.". */
function sentenceBlock(sentence: string): AgreementBlock {
  const paragraph: AgreementBlock = { kind: 'paragraph', text: sentence }
  const clauses = sentence.split(CLAUSE_BREAK)
  if (clauses.length < MIN_LIST_ITEMS) return paragraph
  const word = firstWord(clauses[1])
  if (!word || !clauses.slice(1).every((c) => firstWord(c) === word)) return paragraph
  const at = clauses[0].indexOf(` ${word} `)
  if (at <= 0) return paragraph
  const items = [clauses[0].slice(at + 1), ...clauses.slice(1)].map((c, i, all) => (i < all.length - 1 ? `${c};` : c))
  return { kind: 'list', intro: clauses[0].slice(0, at), items }
}

const rejoinBlocks = (blocks: AgreementBlock[]) =>
  blocks.map((b) => (b.kind === 'list' ? [b.intro, ...b.items].join(' ') : b.text)).join(' ')

/** The agreement as readable blocks; falls back to one paragraph if the layout would alter a single character. */
export function agreementBlocks(text: string | null | undefined): AgreementBlock[] {
  const clean = text?.trim()
  if (!clean) return []
  const blocks = clean.replace(SENTENCE_END, `$1${MARK}`).split(MARK).map(sentenceBlock)
  return rejoinBlocks(blocks) === clean ? blocks : [{ kind: 'paragraph', text: clean }]
}
