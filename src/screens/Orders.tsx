'use client'

import { Fragment, useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { AlertCircle, Loader2, RefreshCw, Search } from 'lucide-react'
import { useStripeReconcile } from '../lib/useStripeReconcile'
import type { Order } from './orders/types'
import OrderCard from './orders/OrderCard'
import UnpaidRow from './orders/UnpaidRow'
import OrderDetailPanel from './orders/OrderDetailPanel'
import { useOrderLists } from './orders/useOrderLists'
import { useSchedulePickup } from './orders/useSchedulePickup'
import { useSelectedOrder } from './orders/useSelectedOrder'
import { useLocationScope } from '../contexts/LocationContext'
import { matchesOrderSearch } from './orders/format'
import { chipClass, groupActive, landingTab, listTabs, shownCount, tabOf, visibleTab, type ListTab } from './orders/listTabs'
import { useStaffModuleAccess } from '../lib/useStaffModuleAccess'
import NewRequests, { RequestPanelActions } from './requests/NewRequests'
import { useRequests } from './requests/useRequests'

type WorkTab = Exclude<ListTab, 'requests' | 'unpaid'>
const GROUP_HEADING = 'mb-2 flex items-baseline gap-1.5 text-[13px] font-semibold text-slate-600'

export default function Orders() {
  const { selectedLocationId } = useLocationScope()
  const params = useSearchParams()
  const [picked, setPicked] = useState<ListTab | null>(null)
  const [landing, setLanding] = useState<ListTab | null>(null)
  // Staff module switches: order work and requests can be turned on separately.
  const access = useStaffModuleAccess()
  const canOrders = access.canAccess('orders')
  const canRequests = access.canAccess('requests')
  const requests = useRequests(selectedLocationId, canRequests)
  // The opening tab is chosen once, from a fresh answer about requests: one arriving later lights its chip without moving the list.
  const landingReady = !access.loadingAccess && (!canRequests || requests.isSettled)
  if (landing === null && landingReady) {
    setLanding(landingTab({
      canOrders, canRequests, filter: params.get('filter'),
      requestsWaiting: requests.rows.length, requestsFailed: Boolean(requests.loadError),
    }))
  }
  const tabs = listTabs({ canOrders, canRequests })
  // Without the Orders switch, staff with Requests see only the requests; a tab whose switch goes off gives way to the first one left.
  const view = visibleTab(canOrders ? picked ?? landing : 'requests', tabs)
  const [actionMsg, setActionMsg] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useSelectedOrder()
  // Opportunistic server sweep: promotes paid-but-unverified Stripe sessions
  // so they reach Requests without the buyer's browser (C1 backstop).
  const reconcile = useStripeReconcile()
  const schedulePickup = useSchedulePickup(setActionMsg)

  const { work, unpaid } = useOrderLists(selectedLocationId, canOrders)

  // Search narrows every tab, including its count.
  const workRows = useMemo(() => (work.data ?? []).filter((o) => matchesOrderSearch(o, search)), [work.data, search])
  const unpaidRows = useMemo(() => (unpaid.data ?? []).filter((o) => matchesOrderSearch(o, search)), [unpaid.data, search])
  const requestRows = useMemo(() => requests.rows.filter((r) => matchesOrderSearch(r, search)), [requests.rows, search])
  // One tab, one list: every order sits under exactly one tab.
  const byTab = useMemo((): Record<WorkTab, Order[]> => ({
    active: workRows.filter((o) => tabOf(o.status) === 'active'),
    closed: workRows.filter((o) => tabOf(o.status) === 'closed'),
    cancelled: workRows.filter((o) => tabOf(o.status) === 'cancelled'),
  }), [workRows])
  const counts: Record<ListTab, number> = {
    requests: requestRows.length,
    active: byTab.active.length,
    closed: byTab.closed.length,
    cancelled: byTab.cancelled.length,
    unpaid: unpaidRows.length,
  }

  const shown = view === null || view === 'requests' ? [] : view === 'unpaid' ? unpaidRows : byTab[view]
  // Active is read under its Open, Scheduled and Pickup headings; the other tabs are one plain list.
  const sections = view === 'active' ? groupActive(shown) : shown.length > 0 ? [{ id: view, label: '', rows: shown }] : []

  // No tab yet means the opening tab is still being chosen (unless this login has no tabs at all).
  const isLoading = view === null ? tabs.length > 0 || access.loadingAccess
    : view === 'requests' ? false : view === 'unpaid' ? unpaid.isLoading : work.isLoading
  const error = view === null || view === 'requests' ? null : view === 'unpaid' ? unpaid.error : work.error

  const showRequests = canRequests && view === 'requests'
  // Requests that fail to load say so on every tab, not only their own.
  const requestsDown = canRequests && view !== 'requests' && Boolean(requests.loadError)

  const promoted = reconcile.data?.promoted ?? 0
  const closePanel = useCallback(() => setSelected(null), [setSelected])

  return (
    <div>
      <h2 className="sr-only">Orders</h2>
      <p className="text-slate-500 text-sm mb-5">
        New website requests are under Requests, which opens first while any are waiting; open one to take its next step. Open includes approved rentals awaiting delivery and rentals currently out.
        Use Schedule pickup to queue a return on the Delivery board. Unpaid checkouts stay under Unpaid.
      </p>

      {actionMsg && (
        <div className="mb-3 text-sm rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">{actionMsg}</div>
      )}

      <label className="relative mb-3 block max-w-md">
        <span className="sr-only">Search orders</span>
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by order #, customer, phone or address"
          className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
      </label>

      <div className="flex gap-1 mb-4 flex-wrap items-center">
        {tabs.map((t) => {
          const chosen = view === t.id
          const n = shownCount(t.id, counts[t.id])
          return (
            <Fragment key={t.id}>
              {t.dividerBefore && <span aria-hidden="true" className="mx-2 h-5 w-px bg-slate-300" />}
              <button type="button" aria-pressed={chosen} onClick={() => setPicked(t.id)}
                className={`px-3 py-1.5 text-sm rounded-lg ${chipClass(t.id, { selected: chosen, count: counts[t.id] })}`}>
                {t.label}{n !== null && <span className="opacity-80"> · {n}</span>}
              </button>
            </Fragment>
          )
        })}
      </div>

      {view === 'unpaid' && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="flex items-start gap-2">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Unpaid or unconfirmed checkouts</p>
              <p className="mt-0.5 text-amber-800/90">
                Abandoned carts stay here. If a customer paid but closed the browser, use{' '}
                <strong>Verify payment</strong> (or wait for the automatic sweep) — paid orders move to Requests.
                Do not fulfill from this list until payment is confirmed.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-amber-800/80">
                <span className="inline-flex items-center gap-1">
                  {reconcile.isFetching ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                  {reconcile.isFetching
                    ? 'Checking Stripe…'
                    : reconcile.isError
                      ? 'Auto-check failed (will retry)'
                      : reconcile.data?.reason === 'not_configured'
                        ? 'Stripe not configured in this environment'
                        : promoted > 0
                          ? `Last sweep promoted ${promoted} paid order(s)`
                          : 'Auto-check runs while this page is open (~5 min)'}
                </span>
                <button
                  type="button"
                  onClick={() => reconcile.refetch()}
                  disabled={reconcile.isFetching}
                  className="underline hover:no-underline disabled:opacity-50"
                >
                  Run check now
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {requestsDown && <div role="alert" className="mb-3 text-sm text-red-600">Couldn’t load requests. Please try again.</div>}

      {showRequests && (
        <NewRequests requests={{ ...requests, rows: requestRows }} selected={selected} onOpen={setSelected} showEmpty={view === 'requests'} />
      )}

      {isLoading && <div className="text-slate-500">Loading…</div>}
      {error && <div className="text-red-600 text-sm">Couldn’t load orders. Please try again.</div>}
      {view !== null && view !== 'requests' && !isLoading && !error && shown.length === 0 && (
        <div className="text-slate-500 text-sm">
          {search.trim() ? 'No orders match this search.' : view === 'unpaid' ? 'No unpaid checkouts right now.' : 'No orders here yet.'}
        </div>
      )}

      <div className="space-y-5">
        {sections.map((section) => (
          <div key={section.id}>
            {section.label && (
              <h3 className={GROUP_HEADING}>{section.label} <span className="font-normal text-slate-400">{section.rows.length}</span></h3>
            )}
            <div className="space-y-2">
              {section.rows.map((o) =>
                view === 'unpaid' ? (
                  <UnpaidRow key={o.id} o={o} onOpen={setSelected} />
                ) : (
                  <OrderCard
                    key={o.id}
                    o={o}
                    selected={selected === o.id}
                    onOpen={setSelected}
                    // No home address (e.g. collected in store): the panel asks for one first.
                    onSchedulePickup={(id) => (o.address_line1 ? schedulePickup.mutate({ orderId: id }) : setSelected(id))}
                    pickupPending={schedulePickup.isPending && schedulePickup.variables?.orderId === o.id}
                  />
                ),
              )}
            </div>
          </div>
        ))}
      </div>

      {selected && (
        <OrderDetailPanel orderId={selected} onClose={closePanel}
          actions={canRequests ? <RequestPanelActions requests={requests} orderId={selected} /> : undefined} />
      )}
    </div>
  )
}
