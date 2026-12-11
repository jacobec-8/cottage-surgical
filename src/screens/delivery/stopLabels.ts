// Plain words for a stop's state and time on the Delivery board and the driver's list.

import { statusLabel } from '../../lib/status.ts'
import { weekBounds } from './dateFilter.ts'
import { fmtClock } from './stopProgress.ts'
import { monthDay, weekdayOf } from './stopDays.ts'

type LabelledStop = { status: string; leg_type: string; requires_driver: boolean }

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "Pickup scheduled", "Scheduled", "On the way", "Needs scheduling", … */
export function stopStatusText(stop: LabelledStop): string {
  if (stop.status === 'en_route') return 'On the way'
  if (stop.status === 'pending') return 'Needs scheduling'
  if (stop.status === 'scheduled') return stop.leg_type === 'pickup' && stop.requires_driver ? 'Pickup scheduled' : 'Scheduled'
  return capitalize(statusLabel(stop.status))
}

/** The driver card's time: "10:00 AM" today, "Fri 11:30 AM" this week, "Dec 21 · 9:00 AM" beyond. */
export function driverTimeLabel(date: string | null, windowStart: string | null, today: string): string {
  const time = windowStart ? fmtClock(windowStart) : null
  if (!date) return time ?? 'No date set'
  if (date === today) return time ?? 'Today'
  const { start, end } = weekBounds(today)
  if (date >= start && date <= end) return [weekdayOf(date), time].filter(Boolean).join(' ')
  return [monthDay(date), time].filter(Boolean).join(' · ')
}
