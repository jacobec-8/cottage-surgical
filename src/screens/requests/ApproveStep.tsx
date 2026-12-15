'use client'

import { useState } from 'react'
import { SaveForm, SubmitButton } from '../../components/SaveForm'
import { useStaffModuleAccess } from '../../lib/useStaffModuleAccess'
import { agreementOf, agreementPending, driverLockMessage } from '../../lib/rentalAgreement'
import { addressOf } from '../orders/format'
import { hasAddress } from '../delivery/types'
import type { OrderDetail } from '../orders/types'
import ScheduleFields, { type ScheduleValues } from './ScheduleFields'
import RequestUnits, { useRequestUnits } from './RequestUnits'
import StepFoot, { STEP_BLUE_BUTTON, STEP_OUTLINE_BUTTON } from './StepFoot'
import { inlineScheduleProblems } from './scheduleChecks'
import { useApproveAndSchedule, useDeclineRequest } from './useStepActions'

type Props = { o: OrderDetail; onMessage: (message: string, tone?: 'error') => void }

/**
 * A paid delivery request: set the units going out, pick the driver, date and
 * time and approve it in one go (owner's board, 2026-12-10, item 8). No trip to Delivery & pickup.
 */
export default function ApproveStep({ o, onMessage }: Props) {
  const access = useStaffModuleAccess()
  const [values, setValues] = useState<ScheduleValues>({ driver: '', date: '', time: '' })
  const approve = useApproveAndSchedule(o.id, onMessage)
  const units = useRequestUnits(o)
  const decline = useDeclineRequest(o.id, onMessage)
  const lock = agreementPending(agreementOf(o.rental_agreement)) ? driverLockMessage(o.customer?.full_name) : null
  const onFile = hasAddress(o)
  const pick = () => ({ driver: lock ? null : values.driver || null, date: values.date, time: values.time })
  // Every unit going out is set first (166), then the driver, date and time.
  const check = () => [...units.problems(), ...inlineScheduleProblems({ driverNeeded: !lock, ...values, missingAddress: !onFile, address: null })]
  return (
    // The order card shows the confirmation (onMessage), so SaveForm doesn't add one.
    <SaveForm aria-label="Approve and schedule delivery" onSave={() => units.accept(() => approve.mutateAsync({ ...pick(), units: units.unitIds() }))} validate={check}
      savedMessage={null} errorClassName="w-full" className="space-y-3">
      <RequestUnits o={o} units={units} />
      <ScheduleFields locationId={o.location_id} values={values} onChange={setValues} dateLabel="Delivery date" driverLock={lock} />
      {lock && <p role="note" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{lock}</p>}
      <StepFoot text={onFile ? `Delivers to ${addressOf(o)}` : 'No delivery address on this order'}>
        {access.canAccess('requests') && (
          <button type="button" onClick={() => decline.mutate()} disabled={decline.isPending || approve.isPending} className={STEP_OUTLINE_BUTTON}>
            {decline.isPending ? 'Declining…' : 'Decline'}
          </button>
        )}
        <SubmitButton disabled={decline.isPending} className={STEP_BLUE_BUTTON}>
          {(pending) => (pending ? 'Approving…' : 'Approve & schedule delivery')}
        </SubmitButton>
      </StepFoot>
    </SaveForm>
  )
}
