// What staff finish under the order's progress track (owner's board, 2026-12-10, item 8).
// The track itself comes from orderProgress; this only picks the step box's action.
//   pay / ready / handover: the existing steps (requestFlow).
//   approve:        a paid delivery request: driver, date and time, then approve.
//   delivery_stop:  approved, but the delivery stop has no driver yet.
//   pickup_new:     a rental out with the customer: book its return pickup.
//   pickup_stop:    the return pickup exists but has no driver yet.
// A rental out with the customer also gets its pickup step under an unpaid order's payment step.

import { isReturnLeg } from '../../lib/legs.ts'
import { nextStep, type FlowOrder } from '../../lib/requestFlow.ts'
import { PICKUP_ELIGIBLE } from '../orders/types.ts'

export type StepAction = 'pay' | 'ready' | 'approve' | 'delivery_stop' | 'handover' | 'pickup_new' | 'pickup_stop'

export type StepOrder = FlowOrder & { order_type: string }

const FINISHED: ReadonlySet<string> = new Set(['closed', 'cancelled'])

function returnStep(o: StepOrder): StepAction | null {
  if (o.order_type !== 'rental' || FINISHED.has(o.status)) return null
  const back = o.deliveries.filter((leg) => isReturnLeg(leg) && leg.status !== 'cancelled')
  if (back.length === 0) return PICKUP_ELIGIBLE.has(o.status) ? 'pickup_new' : null
  return back.some((leg) => leg.status === 'pending') ? 'pickup_stop' : null
}

function primaryStep(o: StepOrder): StepAction | null {
  const step = nextStep(o)
  if (step === 'pay' || step === 'ready' || step === 'handover') return step
  if (step === 'schedule') return o.status === 'requested' ? 'approve' : 'delivery_stop'
  return null
}

const PICKUP_ACTIONS: ReadonlySet<StepAction> = new Set(['pickup_new', 'pickup_stop'])

/**
 * Every action under the track, the ringed one first. A rental out with the
 * customer can always book its return, even while payment is still owed.
 */
export function stepActions(o: StepOrder): StepAction[] {
  const first = primaryStep(o)
  const back = returnStep(o)
  if (!first) return back ? [back] : []
  return back && !PICKUP_ACTIONS.has(first) ? [first, back] : [first]
}

/** The ringed action under the track; null when nothing waits on staff. */
export function stepAction(o: StepOrder): StepAction | null {
  return stepActions(o)[0] ?? null
}

/** True when Decline sits in the step box, beside "Approve & schedule delivery". */
export function declinesInStepBox(o: StepOrder): boolean {
  return stepAction(o) === 'approve'
}

/** True when the step box offers the return pickup (new or still without a driver). */
export function hasPickupAction(o: StepOrder): boolean {
  return stepActions(o).some((action) => PICKUP_ACTIONS.has(action))
}

/** The pickup step's element id inside the order card, for the footer's "Schedule pickup". */
export function pickupStepId(orderId: string): string {
  return `pickup-step-${orderId}`
}
