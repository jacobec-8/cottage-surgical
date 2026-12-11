// A driver starts a stop on its day, never before (164). The store moves the date if it goes early.

import { shortDate } from './stopDays.ts'

/** The stop is booked for a later day than today (store time). */
export function startsLater(stop: { scheduled_date: string | null }, today: string): boolean {
  return Boolean(stop.scheduled_date && stop.scheduled_date > today)
}

/** What the driver sees in place of "On my way" before the stop's day. */
export function startDayNote(date: string): string {
  return `Starts on ${shortDate(date)}. If it's going today, ask the store to move it.`
}
