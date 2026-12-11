// Day names and day headings for the Delivery board, read as calendar dates
// so the same YYYY-MM-DD never shifts a day in any time zone.

const SHORT = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
const LONG = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

const NO_DATE = 'No date set'

const atNoon = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`)

/** "Thu, Dec 10". */
export const shortDate = (iso: string): string => SHORT.format(atNoon(iso))
/** "Thursday, December 10, 2026". */
export const longDate = (iso: string): string => LONG.format(atNoon(iso))
/** "Thu". */
export const weekdayOf = (iso: string): string => WEEKDAY.format(atNoon(iso))
/** "Dec 10". */
export const monthDay = (iso: string): string => MONTH_DAY.format(atNoon(iso))

/** "Today · Thu, Dec 10", "Fri, Dec 11", or "No date set". */
export function dayHeading(date: string | null, today: string): string {
  if (!date) return NO_DATE
  return date === today ? `Today · ${shortDate(date)}` : shortDate(date)
}

export type DayGroup<T> = { key: string; heading: string; stops: T[] }

/** Consecutive stops on the same day under one heading; pass them already sorted. */
export function groupByDay<T extends { scheduled_date: string | null }>(sorted: readonly T[], today: string): DayGroup<T>[] {
  return sorted.reduce<DayGroup<T>[]>((groups, stop) => {
    const key = stop.scheduled_date ?? 'none'
    const last = groups.at(-1)
    if (last?.key === key) return [...groups.slice(0, -1), { ...last, stops: [...last.stops, stop] }]
    return [...groups, { key, heading: dayHeading(stop.scheduled_date, today), stops: [stop] }]
  }, [])
}
