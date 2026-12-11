'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import { useLocationScope, type StaffLocation } from '../../../contexts/LocationContext'
import { formatPhone } from '../../../lib/phoneDisplay'
import { buildDriverSheets, type DriverSheet } from '../driverSheet'
import { longDate } from '../stopDays'
import { businessToday } from '../stopStatus'
import SheetTable from './SheetTable'
import { useSheetStops, type SheetStop } from './useSheetStops'

// Letter paper; the app's page padding adds to these margins. Only while this page is open.
const PAGE_CSS = '@page { size: letter; margin: 0.4in; }'

function printedAt(): string {
  return new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })
}

function StoreBlock({ store }: { store: StaffLocation }) {
  const business = store.business?.name
  const name = business && business !== store.name ? `${business} · ${store.name}` : store.name
  const phone = formatPhone(store.phone ?? store.business?.settings?.phone)
  return (
    <div className="text-right text-xs leading-relaxed text-slate-600">
      <div className="font-semibold text-slate-900">{name}</div>
      <div>{store.address_line1}, {store.address_city}, {store.address_state} {store.address_zip}</div>
      {phone && <div>Store {phone}</div>}
      <div>Printed {printedAt()}</div>
    </div>
  )
}

function Sheet({ sheet, store, today }: { sheet: DriverSheet<SheetStop>; store: StaffLocation; today: string }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-6 text-slate-900 print:rounded-none print:border-0 print:p-0 [&:not(:last-child)]:break-after-page">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
        <div>
          <h2 className="text-xl font-bold">Driver sheet</h2>
          <div className="mt-0.5 text-sm font-semibold">{longDate(today)}</div>
          <div className="mt-0.5 text-sm">Driver: <b>{sheet.driverName}</b></div>
        </div>
        <StoreBlock store={store} />
      </header>
      <SheetTable title="Deliveries" stops={sheet.deliveries} lastColumn="Payment" />
      <SheetTable title="Pickups" stops={sheet.pickups} lastColumn="Notes" />
      <footer className="mt-12 grid grid-cols-2 gap-10 text-xs text-slate-600 break-inside-avoid">
        <div className="border-t border-slate-500 pt-1">Driver signature</div>
        <div className="border-t border-slate-500 pt-1">Returned to store (time)</div>
      </footer>
    </article>
  )
}

function Body({ store, today }: { store: StaffLocation; today: string }) {
  const { data, isLoading, error } = useSheetStops(store.id, today)
  const sheets = useMemo(() => buildDriverSheets(data ?? [], today), [data, today])
  if (isLoading) return <div className="inline-flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Loading…</div>
  if (error) return <div role="alert" className="text-sm text-red-600">{(error as Error).message}</div>
  if (sheets.length === 0) return <div className="text-sm text-slate-500">No driver stops today at {store.name}.</div>
  return <div className="space-y-6 print:space-y-0">{sheets.map((s) => <Sheet key={s.driverId ?? 'none'} sheet={s} store={store} today={today} />)}</div>
}

/** Today's printed sheet for the selected location: one page per driver. */
export default function DriverSheets() {
  const { selectedLocation, loading } = useLocationScope()
  const today = businessToday()
  return (
    <div className="mx-auto max-w-4xl">
      <style>{PAGE_CSS}</style>
      <div className="mb-5 flex items-center justify-between gap-3 print:hidden">
        <Link href="/delivery" className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft size={15} /> Back to Delivery &amp; Pickup
        </Link>
        {selectedLocation && (
          <button type="button" onClick={() => window.print()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">
            <Printer size={14} /> Print
          </button>
        )}
      </div>
      {loading
        ? <div className="text-sm text-slate-500">Loading…</div>
        : selectedLocation
          ? <Body store={selectedLocation} today={today} />
          : <div className="text-sm text-slate-500">Choose a location at the top to print its sheet.</div>}
    </div>
  )
}
