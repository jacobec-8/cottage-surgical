import { TONE_TAB } from '../../lib/status.ts'

/** The Orders list's filter bar: one tab, one list. */
export type ListTab = 'requests' | 'active' | 'closed' | 'cancelled' | 'unpaid'
export type ActiveGroup = 'open' | 'scheduled' | 'pickup'

export type ListTabInfo = { id: ListTab; label: string; dividerBefore?: boolean }
export type ModuleSwitches = { canOrders: boolean; canRequests: boolean }

/** `/orders?filter=requests` (and the old /requests page) opens on Requests. */
export const REQUESTS_FILTER = 'requests'

const REQUESTS_TAB: ListTabInfo = { id: 'requests', label: 'Requests' }
/** Work in progress first; history and abandoned checkouts sit after a divider. */
const ORDER_TABS: readonly ListTabInfo[] = [
  { id: 'active', label: 'Active' },
  { id: 'closed', label: 'Closed', dividerBefore: true },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'unpaid', label: 'Unpaid' },
]

/** Tabs in bar order. Order work and requests are separate staff switches. */
export function listTabs({ canOrders, canRequests }: ModuleSwitches): ListTabInfo[] {
  return [...(canRequests ? [REQUESTS_TAB] : []), ...(canOrders ? ORDER_TABS : [])]
}

const STATUS_TAB: Partial<Record<string, ListTab>> = {
  requested: 'requests',
  pending_payment: 'unpaid',
  closed: 'closed',
  cancelled: 'cancelled',
}

/** The one tab an order with this status is listed under. */
export function tabOf(status: string): ListTab {
  return STATUS_TAB[status] ?? 'active'
}

const ACTIVE_GROUPS: readonly { id: ActiveGroup; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'pickup', label: 'Pickup' },
]

/** Open covers approved orders awaiting delivery and rentals that are out, so no status is left without a heading. */
export function activeGroupOf(status: string): ActiveGroup {
  if (status === 'scheduled') return 'scheduled'
  if (status === 'pickup_scheduled') return 'pickup'
  return 'open'
}

/** The Active list under its headings, in bar order; a group with nothing in it is left out. */
export function groupActive<T extends { status: string }>(rows: readonly T[]): { id: ActiveGroup; label: string; rows: T[] }[] {
  return ACTIVE_GROUPS
    .map((group) => ({ ...group, rows: rows.filter((row) => activeGroupOf(row.status) === group.id) }))
    .filter((group) => group.rows.length > 0)
}

type Landing = ModuleSwitches & { filter: string | null; requestsWaiting: number; requestsFailed: boolean }

/** Where Orders opens: on Requests while any are waiting (or failed to load, or when linked there), otherwise on Active. */
export function landingTab({ canOrders, canRequests, filter, requestsWaiting, requestsFailed }: Landing): ListTab {
  if (!canOrders) return 'requests'
  if (!canRequests) return 'active'
  return filter === REQUESTS_FILTER || requestsWaiting > 0 || requestsFailed ? 'requests' : 'active'
}

/** The tab on screen: the chosen one while its switch is on, otherwise the first the staff member has; null while still choosing. */
export function visibleTab(chosen: ListTab | null, tabs: readonly ListTabInfo[]): ListTab | null {
  if (chosen === null) return null
  return tabs.some((tab) => tab.id === chosen) ? chosen : tabs[0]?.id ?? null
}

/** History tabs carry no total; the others show a number only while they hold something. */
export function shownCount(tab: ListTab, count: number): number | null {
  if (tab === 'closed' || tab === 'cancelled') return null
  return count > 0 ? count : null
}

/** Requests waiting while another tab is open: outlined, so the filled chip is still the tab you are on. */
export const WAITING_ELSEWHERE = 'bg-amber-50 text-amber-800 ring-[1.5px] ring-inset ring-amber-400 font-semibold hover:bg-amber-100'

const WAITS_ON_STAFF: ReadonlySet<ListTab> = new Set(['requests', 'unpaid'])

/** Yellow is kept for what waits on staff; every other chip is plain, and dark when chosen. */
export function chipClass(tab: ListTab, { selected, count }: { selected: boolean; count: number }): string {
  const waiting = WAITS_ON_STAFF.has(tab) && count > 0
  if (selected) return waiting ? `${TONE_TAB.yellow.active} font-semibold` : TONE_TAB.gray.active
  if (tab === 'requests' && waiting) return WAITING_ELSEWHERE
  if (waiting) return `${TONE_TAB.yellow.idle} font-medium`
  return shownCount(tab, count) === null ? TONE_TAB.gray.idle : `${TONE_TAB.gray.idle} font-medium`
}
