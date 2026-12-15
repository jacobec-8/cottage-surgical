'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Camera, Mail, MapPin, Phone } from 'lucide-react'
import { statusClass, statusLabel } from '../../lib/status'
import type { Deposit, OrderDelivery, OrderDetail, OrderLine, RecurringCharge } from './types'
import { addressOf, driverName, fmtDate, fmtDateTime, fmtMoney, lineStatus, unitLabel, windowOf } from './format'
import { UnitCell } from './UnitCell'
import { canScanUnit } from './unitScan'
import { formatPhone, phoneHref } from '../../lib/phoneDisplay'
import { useAllocateLine } from './useAllocateLine'
import { useSettleDeposit, type DepositOutcome } from './useSettleDeposit'

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className="text-sm text-slate-800 truncate">{children}</div>
    </div>
  )
}

/** `customerHref`: where "Open customer" goes; omitted for viewers who can't open the Customers page. */
/** 704-555-0142 with a phone icon, tapping to call; a number that can't be dialled is shown as typed. */
function PhoneLine({ phone }: { phone: string }) {
  const href = phoneHref(phone)
  const text = formatPhone(phone)
  const icon = <Phone size={14} aria-hidden="true" />
  if (!href) return <span className="flex items-center gap-2 text-slate-600 tabular-nums">{icon}{text}</span>
  return <a href={href} className="flex items-center gap-2 font-medium text-blue-600 hover:underline tabular-nums">{icon}{text}</a>
}

export function CustomerSection({ o, customerHref }: { o: OrderDetail; customerHref?: string | null }) {
  const c = o.customer
  const address = addressOf(o)
  const pickup = o.pickup_location
  const pickupAddress = pickup
    ? [pickup.address_line1, pickup.address_line2, pickup.address_city, pickup.address_state, pickup.address_zip].filter(Boolean).join(', ')
    : null
  return (
    <Section title="Customer & fulfillment">
      <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium">{c?.full_name ?? 'Customer'}</span>
          {customerHref && <Link href={customerHref} className="shrink-0 text-xs text-blue-600 hover:underline">Open customer</Link>}
        </div>
        {c?.phone && <PhoneLine phone={c.phone} />}
        {c?.email && (
          <a href={`mailto:${c.email}`} className="flex items-center gap-2 font-medium text-blue-600 hover:underline break-all"><Mail size={14} aria-hidden="true" />{c.email}</a>
        )}
        <div className="flex items-start gap-2 text-slate-600 pt-1 border-t border-slate-100">
          <MapPin size={14} className="mt-0.5 shrink-0" />
          {o.fulfillment_method === 'pickup' && pickup ? (
            <span><span className="font-medium">Pickup at {pickup.name}</span><br />{pickupAddress}</span>
          ) : address ? (
            <span><span className="font-medium">Delivery</span><br />{address}</span>
          ) : (
            <span className="text-slate-400">No fulfillment address on this order</span>
          )}
        </div>
      </div>
    </Section>
  )
}

const LINE_STATUS_CLS: Record<string, string> = {
  allocated: 'bg-emerald-100 text-emerald-700',
  unallocated: 'bg-amber-100 text-amber-800',
  returned: 'bg-slate-100 text-slate-500',
  sold: 'bg-slate-100 text-slate-500',
  'pending confirm': 'bg-sky-100 text-sky-700',
  released: 'bg-slate-100 text-slate-500',
}

type LinesProps = { o: OrderDetail; pendingConfirm?: boolean; released?: boolean; canAllocate?: boolean }

/**
 * `pendingConfirm`: request not yet confirmed — units are reserved on Confirm, so no line is "unallocated" yet.
 * `released`: order was cancelled — its units went back to stock rather than being returned.
 * `canAllocate`: staff may give unallocated lines their stock (fulfillment is blocked until they do) and scan or choose the unit on a line.
 */
export function LinesSection({ o, pendingConfirm = false, released = false, canAllocate = false }: LinesProps) {
  const lines: OrderLine[] = o.rental_line_items
  const isRental = o.order_type === 'rental'
  const [allocMsg, setAllocMsg] = useState('')
  const allocate = useAllocateLine(setAllocMsg)
  return (
    <Section title={`Equipment (${lines.length})`}>
      <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-[11px] uppercase tracking-wide text-slate-400 bg-slate-50">
            <tr>
              <th className="text-left font-medium px-3 py-2">Item</th>
              <th className="text-left font-medium px-3 py-2">Unit</th>
              <th className="text-right font-medium px-3 py-2">{isRental ? 'Rate' : 'Price'}</th>
              <th className="text-left font-medium px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.length === 0 && (
              <tr><td colSpan={4} className="px-3 py-3 text-slate-400">No line items.</td></tr>
            )}
            {lines.map((li, i) => {
              const base = lineStatus(li)
              // A finished sale's line went to the customer: sold, not returned.
              const st = pendingConfirm && !li.equipment_unit_id ? 'pending confirm' : released && base !== 'allocated' ? 'released' : base === 'returned' && o.order_type === 'purchase' ? 'sold' : base
              const tag = unitLabel(li)
              const price = isRental ? li.monthly_rate : li.sale_price
              return (
                <tr key={li.id ?? i}>
                  <td className="px-3 py-2">
                    {li.equipment?.name ?? 'Item'}{li.quantity > 1 ? <span className="text-slate-500"> ×{li.quantity}</span> : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-600">
                    {canAllocate && li.id && canScanUnit(li)
                      ? <UnitCell lineId={li.id} itemName={li.equipment?.name ?? 'this item'} label={tag} onMessage={setAllocMsg}
                          locationId={o.location_id} itemId={li.equipment_item_id} placeName={o.pickup_location?.name ?? null} />
                      : tag ?? <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{fmtMoney(price)}{isRental && price != null ? '/mo' : ''}</td>
                  <td className="px-3 py-2">
                    <span className={`text-xs px-2 py-0.5 rounded-full capitalize ${LINE_STATUS_CLS[st]}`}>{st}</span>
                    {/* A unit-tracked line takes its unit from the pencil (scan or list); Allocate is for bulk stock (166). */}
                    {canAllocate && st === 'unallocated' && li.id && !li.equipment?.is_serialized && (
                      <button
                        type="button"
                        onClick={() => allocate.mutate(li.id!)}
                        disabled={allocate.isPending}
                        className="ml-2 text-xs text-blue-600 hover:underline disabled:opacity-50"
                      >
                        {allocate.isPending && allocate.variables === li.id ? 'Allocating…' : 'Allocate unit'}
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {allocMsg && <p className="mt-1.5 text-xs text-slate-600">{allocMsg}</p>}
    </Section>
  )
}

function LegCard({ d, orderAddress, highlight }: { d: OrderDelivery; orderAddress: string; highlight: boolean }) {
  const isStorePickup = d.leg_type === 'pickup' && !d.requires_driver
  const legAddress = addressOf({
    address_line1: d.address_line1 ?? null, address_city: d.address_city ?? null,
    address_state: d.address_state ?? null, address_zip: d.address_zip ?? null,
  })
  const photos = d.delivery_photos?.length ?? 0
  const when = d.scheduled_date ? [fmtDate(d.scheduled_date), windowOf(d)].filter(Boolean).join(' · ') : 'Not scheduled'
  return (
    <div className={`rounded-lg border bg-white p-3 text-sm ${highlight ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200'}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-medium capitalize">{isStorePickup ? 'In-store pickup' : d.leg_type === 'pickup' ? 'Return pickup' : 'Delivery'}</span>
        {highlight && <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">this stop</span>}
        <span className={`text-xs px-2 py-0.5 rounded-full capitalize ${statusClass(d.status)}`}>{statusLabel(d.status)}</span>
        {photos > 0 && (
          <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Camera size={12} />{photos} photo{photos > 1 ? 's' : ''}</span>
        )}
      </div>
      <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1">
        <Field label="When">{when}</Field>
        {!isStorePickup && <Field label="Driver">{driverName(d.driver) ?? <span className="text-amber-700">Unassigned</span>}</Field>}
        {d.started_at && <Field label="Started">{fmtDateTime(d.started_at)}</Field>}
        {d.completed_at && <Field label="Completed">{fmtDateTime(d.completed_at)}</Field>}
      </div>
      {legAddress && legAddress !== orderAddress && (
        <div className="mt-1.5 text-xs text-slate-500">Stop address: {legAddress}</div>
      )}
      {d.notes && <div className="mt-1.5 text-xs text-slate-600 italic">“{d.notes}”</div>}
    </div>
  )
}

type DeliveriesProps = { o: OrderDetail; focusDeliveryId?: string | null; showBoardLink?: boolean }

export function DeliveriesSection({ o, focusDeliveryId = null, showBoardLink = true }: DeliveriesProps) {
  const legs = [...o.deliveries].sort((a, b) => (a.leg_type === b.leg_type ? 0 : a.leg_type === 'delivery' ? -1 : 1))
  const orderAddress = addressOf(o)
  return (
    <Section
      title={`Delivery & pickup (${legs.length})`}
      aside={showBoardLink ? <Link href="/delivery" className="text-xs text-blue-600 hover:underline">Open Delivery board →</Link> : undefined}
    >
      {legs.length === 0 ? (
        <div className="text-sm text-slate-400">No delivery legs yet.</div>
      ) : (
        <div className="space-y-2">
          {legs.map((d) => <LegCard key={d.id} d={d} orderAddress={orderAddress} highlight={d.id === focusDeliveryId} />)}
        </div>
      )}
    </Section>
  )
}

const CHARGE_CLS: Record<string, string> = {
  current: 'bg-emerald-100 text-emerald-700',
  overdue: 'bg-red-100 text-red-700',
  paused: 'bg-amber-100 text-amber-700',
  ended: 'bg-slate-200 text-slate-600',
  held: 'bg-blue-100 text-blue-700',
  pending_refund: 'bg-amber-100 text-amber-700',
  refunded: 'bg-slate-200 text-slate-600',
  forfeited: 'bg-red-100 text-red-700',
}

function pill(status: string) {
  return `text-xs px-2 py-0.5 rounded-full capitalize ${CHARGE_CLS[status] ?? 'bg-slate-100 text-slate-600'}`
}

type BillingProps = { o: OrderDetail; showBillingLink?: boolean; canSettleDeposits?: boolean }

/** `canSettleDeposits`: staff may record a held deposit as refunded or forfeited (ODD-006). */
export function BillingSection({ o, showBillingLink = true, canSettleDeposits = false }: BillingProps) {
  const charges: RecurringCharge[] = o.recurring_charges ?? []
  const deposits: Deposit[] = o.deposits ?? []
  const [depositMsg, setDepositMsg] = useState('')
  const settle = useSettleDeposit(setDepositMsg)
  const record = (depositId: string, outcome: DepositOutcome, amount: number) => {
    const verb = outcome === 'refunded' ? 'refunded to the customer' : 'kept (forfeited)'
    if (window.confirm(`Record the ${fmtMoney(amount)} deposit as ${verb}? This records it only; it doesn’t move money.`)) {
      settle.mutate({ depositId, outcome })
    }
  }
  if (charges.length === 0 && deposits.length === 0 && o.deposit_amount == null) return null
  return (
    <Section
      title="Billing"
      aside={showBillingLink ? <Link href="/billing" className="text-xs text-blue-600 hover:underline">Open Billing →</Link> : undefined}
    >
      <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 text-sm">
        {charges.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <div className="min-w-0">
              <div>Monthly charge · {fmtMoney(c.amount)}/mo</div>
              <div className="text-xs text-slate-500">
                {c.next_due_date ? `Next due ${fmtDate(c.next_due_date)}` : 'No due date set'}
                {c.last_billed_on ? ` · last paid ${fmtDate(c.last_billed_on)}` : ' · no payment recorded'}
                {c.billing_start ? ` · started ${fmtDate(c.billing_start)}` : ''}
                {c.billing_end ? ` · ended ${fmtDate(c.billing_end)}` : ''}
              </div>
            </div>
            <span className={pill(c.status)}>{statusLabel(c.status)}</span>
          </div>
        ))}
        {deposits.map((d) => (
          <div key={d.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <div>
              <div>Deposit · {fmtMoney(d.amount)}</div>
              <div className="text-xs text-slate-500">Held {fmtDate(d.held_at)}</div>
            </div>
            <div className="flex items-center gap-2">
              {canSettleDeposits && (d.status === 'held' || d.status === 'pending_refund') && (
                <>
                  <button type="button" disabled={settle.isPending} onClick={() => record(d.id, 'refunded', d.amount)} className="text-xs text-blue-600 hover:underline disabled:opacity-50">Mark refunded</button>
                  <button type="button" disabled={settle.isPending} onClick={() => record(d.id, 'forfeited', d.amount)} className="text-xs text-slate-600 hover:underline disabled:opacity-50">Mark forfeited</button>
                </>
              )}
              <span className={pill(d.status)}>{statusLabel(d.status)}</span>
            </div>
          </div>
        ))}
        {deposits.length === 0 && o.deposit_amount != null && (
          <div className="px-3 py-2 text-slate-600">Deposit on order · {fmtMoney(o.deposit_amount)}</div>
        )}
      </div>
      {depositMsg && <p className="mt-1.5 text-xs text-slate-600">{depositMsg}</p>}
    </Section>
  )
}
