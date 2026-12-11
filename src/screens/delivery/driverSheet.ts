// The printed driver sheet (owner's board, 2026-12-10): one page per driver for
// today at one location, deliveries first and pickups after, each in time order.

import { orderPaymentState, paymentStateLabel } from '../orders/format.ts'
import { fmtClock } from './stopProgress.ts'

export type SheetStopBase = {
  leg_type: string
  status: string
  scheduled_date: string | null
  window_start: string | null
  requires_driver: boolean
  driver_id: string | null
  driver: { first_name: string; last_name: string } | null
}

export type DriverSheet<T> = { driverId: string | null; driverName: string; deliveries: T[]; pickups: T[] }

const UNASSIGNED = 'Not assigned'

/** Earliest window first; stops with no time go to the end. */
function byTime<T extends SheetStopBase>(a: T, b: T): number {
  if (a.window_start === b.window_start) return 0
  if (!a.window_start) return 1
  if (!b.window_start) return -1
  return a.window_start.localeCompare(b.window_start)
}

function nameOf(stop: SheetStopBase): string {
  const d = stop.driver
  return (d ? [d.first_name, d.last_name].filter(Boolean).join(' ') : '') || 'Driver'
}

function sheetFor<T extends SheetStopBase>(driverId: string | null, stops: readonly T[]): DriverSheet<T> {
  const sorted = [...stops].sort(byTime)
  return {
    driverId,
    driverName: driverId ? nameOf(stops[0]) : UNASSIGNED,
    deliveries: sorted.filter((s) => s.leg_type !== 'pickup'),
    pickups: sorted.filter((s) => s.leg_type === 'pickup'),
  }
}

/** Today's driver stops (not cancelled), one sheet per driver by name, unassigned stops last. */
export function buildDriverSheets<T extends SheetStopBase>(stops: readonly T[], today: string): DriverSheet<T>[] {
  const todays = stops.filter((s) => s.requires_driver && s.scheduled_date === today && s.status !== 'cancelled')
  const driverIds = [...new Set(todays.map((s) => s.driver_id))]
  const sheets = driverIds.map((id) => sheetFor(id, todays.filter((s) => s.driver_id === id)))
  return [...sheets].sort((a, b) =>
    Number(a.driverId === null) - Number(b.driverId === null) || a.driverName.localeCompare(b.driverName))
}

/** "Paid online", "Paid in store", "Not paid", "Refunded". */
export function sheetPayment(paymentStatus: string | null, paymentPreference: string | null): string {
  const label = paymentStateLabel(orderPaymentState(paymentStatus, paymentPreference))
  return label.charAt(0) + label.slice(1).toLowerCase()
}

/** "1:00 PM", else the window's name, else "No time". */
export function sheetTime(stop: { window_start: string | null; window_label: string | null }): string {
  if (stop.window_start) return fmtClock(stop.window_start)
  return stop.window_label || 'No time'
}
