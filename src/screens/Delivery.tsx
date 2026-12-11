'use client'

import { useCallback, useMemo, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Plus, Printer, Truck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useDriverStopContacts } from '../lib/useDriverStopContacts'
import OrderDetailPanel from './orders/OrderDetailPanel'
import { useSelectedOrder } from './orders/useSelectedOrder'
import { useLocationScope } from '../contexts/LocationContext'
import BoardFilters, { type StopKind } from './delivery/BoardFilters'
import CompletedRow from './delivery/CompletedRow'
import { DriverDateSwitch } from './delivery/DateChips'
import DriverStopCard from './delivery/DriverStopCard'
import NewStopPanel from './delivery/NewStopPanel'
import StaffStopList from './delivery/StaffStopList'
import { filterByDate, type DateRange } from './delivery/dateFilter'
import { BOARD_STOP_SELECT, STOP_SELECT, useActiveDrivers } from './delivery/stopData'
import { businessToday, sortStops } from './delivery/stopStatus'
import type { Deliv } from './delivery/types'

type View = 'active' | 'completed'

const EMPTY_TITLE: Record<DateRange, string> = { today: 'No stops today', week: 'No stops this week', all: 'No open stops' }

/** Open stops (late first, then undated, then earliest), or completed ones newest first. */
function useStops(view: View, stopKind: StopKind, locationId: string | null, isDriver: boolean) {
  return useQuery({
    queryKey: ['deliveries', view, stopKind, locationId, isDriver],
    refetchOnMount: 'always',        // never open the board on a stale cached list
    staleTime: 0,                    // this board must reflect reality, not the 30s default
    refetchInterval: 20_000,         // fallback poll behind the realtime subscription…
    refetchIntervalInBackground: true, // …that keeps ticking even in a background tab
    queryFn: async () => {
      // Staff cards carry the order's progress track; drivers read the plain stop.
      let q = supabase.from('deliveries').select(isDriver ? STOP_SELECT : BOARD_STOP_SELECT)
      // A driver's queue is every stop assigned to them, at any location they work at.
      if (locationId && !isDriver) q = q.eq('location_id', locationId)
      if (!isDriver && stopKind !== 'all') q = q.eq('leg_type', stopKind)
      q = view === 'active'
        ? q.not('status', 'in', '(completed,cancelled)').order('scheduled_date', { nullsFirst: true })
        : q.eq('status', 'completed').order('completed_at', { ascending: false })
      const { data, error } = await q.overrideTypes<Deliv[], { merge: false }>()
      if (error) throw error
      return view === 'active' ? sortStops(data, businessToday()) : data
    },
  })
}

export default function Delivery() {
  const { profile } = useAuth()
  const { selectedLocationId } = useLocationScope()
  const isDriver = profile?.role === 'driver'
  const [view, setView] = useState<View>('active')
  // Staff: "+ New" opens the return-pickup panel; its result shows above the list.
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState('')
  const [stopKind, setStopKind] = useState<StopKind>('all')
  // Today is picked when the page opens, for staff and drivers alike.
  const [dateRange, setDateRange] = useState<DateRange>('today')
  // Staff: click a stop to open the order panel (?order=<id>) with that leg highlighted.
  const [selected, setSelected] = useSelectedOrder()
  const [focusDelivery, setFocusDelivery] = useState<string | null>(null)
  const openStop = useCallback((orderId: string, deliveryId: string) => {
    setFocusDelivery(deliveryId)
    setSelected(orderId)
  }, [setSelected])
  const closePanel = useCallback(() => { setSelected(null); setFocusDelivery(null) }, [setSelected])
  const onOpen = isDriver ? undefined : openStop

  // Live updates arrive via app-level RealtimeSync. Drivers also get
  // notifications invalidations (reassignment stand-down path). Poll remains fallback.
  const contacts = useDriverStopContacts(isDriver)
  const drivers = useActiveDrivers(!isDriver)
  const { data, isLoading, error } = useStops(view, stopKind, selectedLocationId, isDriver)
  const today = businessToday()
  const active = view === 'active'
  const shown = useMemo(() => (data && active ? filterByDate(data, dateRange, today) : data), [data, active, dateRange, today])

  return (
    <div className={isDriver ? 'mx-auto w-full max-w-4xl' : ''}>
      {isDriver
        ? <h1 className="mb-1 text-2xl font-semibold text-slate-950 sm:text-3xl">My Deliveries</h1>
        : <h2 className="sr-only">Delivery &amp; Pickup</h2>}
      <p className="mb-5 max-w-2xl text-sm leading-6 text-slate-500">
        {isDriver
          ? 'Your assigned stops. Tap On my way when you set off, then take a photo to finish the stop.'
          : 'Schedule in-store pickups, or assign drivers and windows to delivery and return stops. Click a stop for the full order.'}
      </p>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className={`${isDriver ? 'grid w-full grid-cols-2 sm:inline-grid sm:w-auto' : 'inline-flex'} rounded-xl border border-slate-200 bg-white p-1`}>
          {(['active', 'completed'] as const).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)}
              className={`min-h-11 rounded-lg px-4 py-2 text-sm font-medium capitalize transition-colors ${view === v ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
              {v === 'active' ? 'Active' : 'Completed'}
            </button>
          ))}
        </div>
        {!isDriver && (
          <div className="flex flex-wrap items-center gap-2">
            {selectedLocationId && (
              <Link href="/delivery/print"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <Printer size={16} /> Print today&apos;s sheet
              </Link>
            )}
            {!creating && (
              <button type="button" onClick={() => { setNotice(''); setCreating(true) }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
                <Plus size={16} /> New
              </button>
            )}
          </div>
        )}
      </div>

      {!isDriver && creating && (
        <NewStopPanel locationId={selectedLocationId} drivers={drivers.data ?? []}
          onDone={(message) => { setCreating(false); setNotice(message); setView('active') }}
          onCancel={() => setCreating(false)} />
      )}
      {notice && <div role="status" className="mb-4 text-sm text-emerald-700">{notice}</div>}

      {!isDriver && <BoardFilters active={active} range={dateRange} onRange={setDateRange} kind={stopKind} onKind={setStopKind} />}
      {isDriver && active && <DriverDateSwitch value={dateRange} onChange={setDateRange} />}

      {isLoading && <div className="text-slate-500">Loading…</div>}
      {error && <div className="text-red-600 text-sm">Couldn’t load deliveries. Please try again.</div>}
      {isDriver && contacts.error && (
        <div className="text-amber-700 text-sm mb-3">Customer names may be incomplete — contact lookup failed.</div>
      )}
      {shown && shown.length === 0 && <EmptyState title={active ? EMPTY_TITLE[dateRange] : 'No completed stops'} active={active} />}

      {shown && !active && (
        <div className="space-y-3">
          {shown.map((d) => (
            <CompletedRow key={d.id} d={d} contact={isDriver ? contacts.byDeliveryId.get(d.id) : undefined} onOpen={onOpen} selected={selected === d.order?.id} />
          ))}
        </div>
      )}
      {shown && active && !isDriver && (
        <StaffStopList stops={shown} today={today} drivers={drivers.data ?? []} onOpen={onOpen} selectedOrderId={selected} />
      )}
      {shown && data && active && isDriver && (
        <div className="space-y-3">
          {shown.map((d) => (
            <DriverStopCard key={d.id} d={d} contact={contacts.byDeliveryId.get(d.id)}
              activeStop={data.find((other) => other.status === 'en_route' && other.id !== d.id)}
              showLocation={new Set(data.map((stop) => stop.location_id)).size > 1} />
          ))}
        </div>
      )}

      {!isDriver && selected && (
        <OrderDetailPanel orderId={selected} onClose={closePanel} focusDeliveryId={focusDelivery} />
      )}
    </div>
  )
}

function EmptyState({ title, active }: { title: string; active: boolean }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-blue-50 text-blue-600" aria-hidden="true">
        <Truck size={21} />
      </div>
      <div className="mt-3 font-medium text-slate-700">{title}</div>
      <div className="mt-1 text-sm text-slate-500">
        {active ? 'New assignments will appear here.' : 'Completed stops will be saved here.'}
      </div>
    </div>
  )
}
