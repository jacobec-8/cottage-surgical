'use client'

import { useState } from 'react'
import { Checked, SaveForm, SubmitButton } from '../../components/SaveForm'
import { hasAddress, INPUT_CLASS } from '../delivery/types'
import type { OrderDetail } from '../orders/types'
import ScheduleFields, { type ScheduleValues } from './ScheduleFields'
import StepFoot, { STEP_AMBER_BUTTON } from './StepFoot'
import { inlineScheduleProblems, type TypedAddress } from './scheduleChecks'
import { useBookPickup } from './useStepActions'

type Props = { o: OrderDetail; onMessage: (message: string, tone?: 'error') => void }

const INPUT = `${INPUT_CLASS} h-9 w-full bg-white`
const LABEL = 'flex flex-col gap-1 text-xs font-semibold text-slate-500'

/** Where to collect it, only when the order has no address on file. */
function AddressFields({ value, onChange }: { value: TypedAddress; onChange: (next: TypedAddress) => void }) {
  const set = (key: keyof TypedAddress) => (event: { target: { value: string } }) => onChange({ ...value, [key]: event.target.value })
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-amber-700">No address on this order. Where should the driver collect it?</p>
      <div className="grid gap-2.5 sm:grid-cols-[2fr_1.3fr_4rem_6rem]">
        <label className={LABEL}>Street<Checked name="street"><input value={value.street} onChange={set('street')} className={INPUT} /></Checked></label>
        <label className={LABEL}>City<Checked name="city"><input value={value.city} onChange={set('city')} className={INPUT} /></Checked></label>
        <label className={LABEL}>State<Checked name="state"><input value={value.state} maxLength={2} onChange={set('state')} className={INPUT} /></Checked></label>
        <label className={LABEL}>ZIP<Checked name="zip"><input value={value.zip} inputMode="numeric" onChange={set('zip')} className={INPUT} /></Checked></label>
      </div>
    </div>
  )
}

function footText(o: OrderDetail): string {
  const items = o.rental_line_items.filter((li) => li.is_active).map((li) => li.equipment?.name).filter(Boolean).join(', ')
  return [items, o.address_line1?.trim()].filter(Boolean).join(' · ')
}

/**
 * A rental out with the customer: pick the driver, pickup date and time and
 * book the return already scheduled (owner's board, 2026-12-10, item 8).
 */
export default function PickupStep({ o, onMessage }: Props) {
  const [values, setValues] = useState<ScheduleValues>({ driver: '', date: '', time: '' })
  const [address, setAddress] = useState<TypedAddress>({ street: '', city: '', state: '', zip: '' })
  const book = useBookPickup(o.id, onMessage)
  const onFile = hasAddress(o)
  const typed = onFile ? null : address
  const check = () => inlineScheduleProblems({ driverNeeded: true, ...values, missingAddress: !onFile, address: typed })
  const save = () => book.mutateAsync({ pick: { driver: values.driver || null, date: values.date, time: values.time }, address: typed })
  return (
    // The order card shows the confirmation (onMessage), so SaveForm doesn't add one.
    <SaveForm aria-label="Schedule pickup" onSave={save} validate={check} savedMessage={null} errorClassName="w-full" className="space-y-3">
      {!onFile && <AddressFields value={address} onChange={setAddress} />}
      <ScheduleFields locationId={o.location_id} values={values} onChange={setValues} dateLabel="Pickup date" driverLock={null} />
      <StepFoot text={footText(o)}>
        <SubmitButton className={STEP_AMBER_BUTTON}>{(pending) => (pending ? 'Scheduling…' : 'Schedule pickup')}</SubmitButton>
      </StepFoot>
    </SaveForm>
  )
}
