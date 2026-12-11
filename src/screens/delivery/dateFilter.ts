// The date filter on the Delivery board and the driver's list (owner's board, 2026-12-10).
//   Today:      today's stops, anything late, and stops still needing a date.
//   This week:  Monday to Sunday of this week, plus late and undated stops.
//   All dates:  every open stop.
// Days are the store's days (businessToday, America/New_York).

import { isLate } from './stopStatus.ts'

export type DateRange = 'today' | 'week' | 'all'

export const DATE_RANGES: readonly DateRange[] = ['today', 'week', 'all']

type DatedStop = { status: string; scheduled_date: string | null }

const DAY_MS = 86_400_000

/** "2026-12-10" read as a calendar day, so no time zone can shift it. */
function dayIndex(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY_MS
}

function isoOf(index: number): string {
  return new Date(index * DAY_MS).toISOString().slice(0, 10)
}

/** Monday and Sunday (YYYY-MM-DD) of the week holding `today`. */
export function weekBounds(today: string): { start: string; end: string } {
  const index = dayIndex(today)
  const sinceMonday = (new Date(index * DAY_MS).getUTCDay() + 6) % 7
  return { start: isoOf(index - sinceMonday), end: isoOf(index - sinceMonday + 6) }
}

/** Whether one stop belongs under the chosen date filter. */
export function inDateRange(stop: DatedStop, range: DateRange, today: string): boolean {
  if (range === 'all') return true
  const date = stop.scheduled_date
  // Staff must schedule undated stops, and late ones still need doing, so both always show.
  if (!date || isLate(stop, today)) return true
  if (range === 'today') return date === today
  const { start, end } = weekBounds(today)
  return date >= start && date <= end
}

export function filterByDate<T extends DatedStop>(stops: readonly T[], range: DateRange, today: string): T[] {
  return stops.filter((stop) => inDateRange(stop, range, today))
}
