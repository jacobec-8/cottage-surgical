'use client'

import { useStaffModuleAccess } from '../../lib/useStaffModuleAccess'
import { SELECTED_CUSTOMER_PARAM } from '../customers/useSelectedCustomer'
import { nextStep } from '../../lib/requestFlow'
import type { OrderDetail } from './types'
import { fmtDate } from './format'
import { CustomerSection, Section } from './DetailSections'
import MarkPaidForm from './MarkPaidForm'
import AgreementSection from './AgreementSection'
import PaymentBox from './PaymentBox'
import { amountDue, depositHeld } from './paymentDue'
import type { SettablePaymentState, usePaymentState } from './usePaymentState'

type Payment = ReturnType<typeof usePaymentState>

const PAID_LABEL: Record<SettablePaymentState, string> = {
  not_paid: 'Not paid', paid_online: 'Paid online', paid_in_store: 'Paid in store',
}

/** The card's side column: who the order is for, where it goes, and whether it's paid, on every tab. */
export default function OrderFacts({ o, payment, backofficeLinks }: { o: OrderDetail; payment: Payment; backofficeLinks: boolean }) {
  const access = useStaffModuleAccess()
  const nextCharge = o.recurring_charges?.find((c) => c.status !== 'ended' && c.next_due_date)
  return (
    <>
      <CustomerSection o={o} customerHref={backofficeLinks && access.canAccess('customers') && o.customer?.id ? `/customers?${SELECTED_CUSTOMER_PARAM}=${o.customer.id}` : null} />
      <Section title="Payment">
        <PaymentBox o={o} payment={payment} editable={backofficeLinks} />
        {payment.confirming && !(backofficeLinks && nextStep(o) === 'pay') && (
          <MarkPaidForm method={PAID_LABEL[payment.confirming]} due={amountDue(o)} deposit={depositHeld(o.deposits)} pending={payment.pending}
            onConfirm={payment.confirm} onCancel={payment.cancel} />
        )}
        {nextCharge?.next_due_date && <div className="mt-2 text-xs text-slate-500">Next monthly charge {fmtDate(nextCharge.next_due_date)}</div>}
      </Section>
      {backofficeLinks && <AgreementSection o={o} />}
    </>
  )
}
