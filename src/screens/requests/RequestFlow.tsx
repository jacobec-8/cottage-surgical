'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Phone } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { invalidateOrderWorkflow } from '../../lib/workflowKeys'
import { useStaffModuleAccess } from '../../lib/useStaffModuleAccess'
import { flowMethod, type FlowMethod } from '../../lib/requestFlow'
import { orderProgress } from '../../lib/orderProgress'
import { formatPhone, phoneHref } from '../../lib/phoneDisplay'
import ProgressTrack from '../../components/ProgressTrack'
import MarkPaidForm from '../orders/MarkPaidForm'
import { amountDue, depositHeld } from '../orders/paymentDue'
import type { OrderDetail } from '../orders/types'
import type { usePaymentState } from '../orders/usePaymentState'
import { lifecycleError } from '../delivery/cardParts'
import { confirmRequest } from './confirmRequest'
import { pickupStepId, stepActions, type StepAction } from './stepAction'
import ApproveStep from './ApproveStep'
import RequestUnits, { useRequestUnits } from './RequestUnits'
import { SaveForm, SubmitButton } from '../../components/SaveForm'
import PickupStep from './PickupStep'
import StopStep from './StopStep'
import { agreementErrorMessage, agreementOf, agreementPending, handoverLockMessage } from '../../lib/rentalAgreement'

type Payment = ReturnType<typeof usePaymentState>
type StepProps = { o: OrderDetail; onMessage: (message: string, tone?: 'error') => void }

const BUTTON = 'inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50'

/**
 * The order's progress track, and under it the step staff finish right there
 * (owner's board, 2026-12-10, item 8). Delivery: take payment, then approve
 * and schedule the driver, date and time. In store: get it ready, take payment
 * at the counter, hand it over. A rental out with the customer: book its
 * return pickup, also while payment is still owed (under the payment step).
 * Nothing goes out ahead of payment; a rental also waits for
 * the customer's rental agreement before a driver or the hand-over (159).
 */
export default function RequestFlow({ o, payment, onMessage }: StepProps & { payment: Payment }) {
  const actions = stepActions(o)
  return (
    <section aria-label="Order progress and next step" className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4">
      <ProgressTrack stages={orderProgress(o)} className={actions.length > 0 ? 'border-b border-blue-200 pb-3.5' : ''} />
      {actions.map((action, i) => (
        <div key={action} id={isPickup(action) ? pickupStepId(o.id) : undefined} className={i > 0 ? 'border-t border-blue-200 pt-3' : ''}>
          <StepBody action={action} o={o} payment={payment} onMessage={onMessage} />
        </div>
      ))}
    </section>
  )
}

const isPickup = (action: StepAction) => action === 'pickup_new' || action === 'pickup_stop'

function StepBody({ action, o, payment, onMessage }: StepProps & { action: StepAction; payment: Payment }) {
  switch (action) {
    case 'pay': return <PayStep o={o} method={flowMethod(o) ?? 'delivery'} payment={payment} />
    case 'ready': return <ReadyStep o={o} onMessage={onMessage} />
    case 'handover': return <HandoverStep o={o} onMessage={onMessage} />
    case 'approve': return <ApproveStep o={o} onMessage={onMessage} />
    case 'delivery_stop': return <StopStep o={o} leg="delivery" onMessage={onMessage} />
    case 'pickup_new': return <PickupStep o={o} onMessage={onMessage} />
    case 'pickup_stop': return <StopStep o={o} leg="return" onMessage={onMessage} />
  }
}

function PayStep({ o, method, payment }: { o: OrderDetail; method: FlowMethod; payment: Payment }) {
  const access = useStaffModuleAccess()
  const phone = o.customer?.phone
  const href = phoneHref(phone)
  return (
    <div className="space-y-3 text-sm text-slate-700">
      <p>
        {method === 'delivery'
          ? 'Not paid yet. Call the customer and take payment by phone, or they pay in store. Drivers don’t take payment.'
          : 'The customer pays when they come in. Take payment at the counter.'}
      </p>
      {phone && href && (
        <a href={href} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-slate-800 hover:bg-slate-50">
          <Phone size={14} aria-hidden="true" /> Call {o.customer?.full_name ?? 'the customer'} · {formatPhone(phone)}
        </a>
      )}
      {!access.canAccess('billing')
        ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">Billing is turned off for you at this location. Ask the owner to take the payment.</p>
        : payment.confirming
          ? <MarkPaidForm method="Paid in store" due={amountDue(o)} deposit={depositHeld(o.deposits)} pending={payment.pending}
              onConfirm={payment.confirm} onCancel={payment.cancel} />
          : <div><button type="button" className={BUTTON} onClick={() => payment.choose('paid_in_store')}>Mark paid</button></div>}
    </div>
  )
}

function useGetReady({ o }: { o: OrderDetail }) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (units: readonly string[]) => confirmRequest(o.id, units),
    onSuccess: () => invalidateOrderWorkflow(qc),
  })
}

/** An in-store request: set the units going out (166), then it's ready. A refusal shows as "Not saved" here. */
function ReadyStep({ o }: StepProps) {
  const ready = useGetReady({ o })
  const units = useRequestUnits(o)
  const place = o.pickup_location?.name ?? 'the store'
  return (
    <SaveForm aria-label="Ready for pickup" onSave={() => units.accept(() => ready.mutateAsync(units.unitIds()))} validate={units.problems}
      savedMessage={null} errorClassName="w-full" className="space-y-3 text-sm text-slate-700">
      <p>Set the equipment aside at {place} and get it ready. The customer pays and finishes the rental paperwork when they come in.</p>
      <RequestUnits o={o} units={units} />
      <div>
        <SubmitButton className={BUTTON}>{(pending) => (pending ? 'Setting aside…' : 'It’s ready for pickup')}</SubmitButton>
      </div>
    </SaveForm>
  )
}

function HandoverStep({ o, onMessage }: StepProps) {
  const qc = useQueryClient()
  const leg = o.deliveries.find((d) => d.leg_type === 'pickup' && !d.requires_driver && d.status !== 'cancelled' && d.status !== 'completed')
  const done = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('complete_store_pickup', { p_delivery_id: leg?.id })
      if (error) throw error
      if (!data?.ok) throw new Error(lifecycleError(data))
    },
    onSuccess: () => { onMessage('Handed over.'); invalidateOrderWorkflow(qc) },
    onError: (error) => onMessage(agreementErrorMessage((error as Error).message, true) ?? (error as Error).message, 'error'),
  })
  const waiting = agreementPending(agreementOf(o.rental_agreement))
  return (
    <div className="space-y-3 text-sm text-slate-700">
      <p>Paid. Hand the equipment over at the counter.</p>
      {waiting && <p role="note" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{handoverLockMessage(o.customer?.full_name)}</p>}
      <button type="button" className={BUTTON} disabled={!leg || waiting || done.isPending} onClick={() => done.mutate()}>
        {done.isPending ? 'Saving…' : 'Pickup done'}
      </button>
    </div>
  )
}
