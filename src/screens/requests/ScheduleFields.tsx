'use client'

import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { Checked } from '../../components/SaveForm'
import { servesLocation } from '../../lib/driverLocations'
import { useActiveDrivers } from '../delivery/stopData'
import { INPUT_CLASS } from '../delivery/types'

export type ScheduleValues = { driver: string; date: string; time: string }

const INPUT = `${INPUT_CLASS} h-9 w-full bg-white disabled:opacity-60`
const LABEL = 'flex flex-col gap-1 text-xs font-semibold text-slate-500'

/** Driver ids with a stop at that day and time, for the "busy then" marks. */
function useBusyDrivers(date: string, time: string) {
  return useQuery({
    queryKey: ['busy_drivers', date, time, ''],
    enabled: Boolean(date && time),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_busy_driver_ids', { p_date: date, p_start: time, p_end: null })
      if (error) throw error
      return new Set((data ?? []) as string[])
    },
  })
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className={LABEL}>{label}{children}</label>
}

/**
 * Driver, date and time in one row, inside the step box's form. Only drivers
 * set up for the order's location are listed; one already booked then is marked.
 */
export default function ScheduleFields({ locationId, values, onChange, dateLabel, driverLock }: {
  locationId: string | null | undefined
  values: ScheduleValues
  onChange: (next: ScheduleValues) => void
  dateLabel: string
  /** Why no driver can be picked yet (the rental agreement, 159); date and time stay open. */
  driverLock: string | null
}) {
  const drivers = useActiveDrivers(true)
  const busy = useBusyDrivers(values.date, values.time)
  const list = (drivers.data ?? []).filter((dr) => servesLocation(dr, locationId))
  const set = (key: keyof ScheduleValues) => (event: { target: { value: string } }) => onChange({ ...values, [key]: event.target.value })
  return (
    <div className="grid gap-2.5 sm:grid-cols-[1.3fr_1fr_1fr]">
      <Field label="Driver">
        <Checked name="driver">
          <select value={driverLock ? '' : values.driver} disabled={Boolean(driverLock) || drivers.isLoading} onChange={set('driver')} className={INPUT}>
            <option value="">{drivers.isLoading ? 'Loading drivers…' : 'Choose a driver'}</option>
            {list.map((dr) => (
              <option key={dr.id} value={dr.id}>
                {dr.first_name} {dr.last_name}{dr.user_id ? '' : ' — no login'}{busy.data?.has(dr.id) ? ' — busy then' : ''}
              </option>
            ))}
          </select>
        </Checked>
      </Field>
      <Field label={dateLabel}>
        <Checked name="date"><input type="date" value={values.date} onChange={set('date')} className={INPUT} /></Checked>
      </Field>
      <Field label="Time">
        <Checked name="time"><input type="time" value={values.time} onChange={set('time')} className={INPUT} /></Checked>
      </Field>
    </div>
  )
}
