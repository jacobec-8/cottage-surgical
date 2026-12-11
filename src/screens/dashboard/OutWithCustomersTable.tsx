'use client'

import type { MouseEvent } from 'react'
import type { NextPaymentTone } from '../../lib/nextPayment'
import { businessToday } from '../delivery/stopStatus'
import { outWithCustomerRows, type OutOrder, type OutRow } from './outWithCustomers'

export const OUT_TABLE_ID = 'out-with-customers-table'

const NEXT_TONE: Record<NextPaymentTone, string> = {
  plain: 'text-slate-700',
  amber: 'font-medium text-amber-700',
  red: 'font-medium text-red-700',
}

const HEADINGS = ['Customer', 'Phone', 'Equipment', 'Out since', 'Next payment'] as const

/** Who has what, from the rows the "Out with customers" tile counts. Rows open the order. */
export default function OutWithCustomersTable({ orders, onOpen }: { orders: readonly OutOrder[]; onOpen: (orderId: string) => void }) {
  const rows = outWithCustomerRows(orders, businessToday())
  return (
    <div id={OUT_TABLE_ID} className="-mt-4 mb-8 overflow-x-auto rounded-xl border border-slate-200 bg-white">
      {rows.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-500">No rentals out right now.</p>
      ) : (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              {HEADINGS.map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => <OutRowView key={row.orderId} row={row} onOpen={() => onOpen(row.orderId)} />)}
          </tbody>
        </table>
      )}
    </div>
  )
}

function OutRowView({ row, onOpen }: { row: OutRow; onOpen: () => void }) {
  // The row already opens the order: the name opens it once, and the phone only dials.
  const keepRowClosed = (e: MouseEvent) => e.stopPropagation()
  return (
    <tr onClick={onOpen} className="cursor-pointer align-top tabular-nums hover:bg-slate-50">
      <td className="px-3 py-2.5">
        <button type="button" onClick={(e) => { keepRowClosed(e); onOpen() }} aria-label={`Open order #${row.orderNo} for ${row.name}`} className="text-left">
          <span className="font-semibold text-slate-900">{row.name}</span>{' '}
          <span className="font-mono text-xs text-slate-500">#{row.orderNo}</span>
        </button>
      </td>
      <td className="whitespace-nowrap px-3 py-2.5">
        {row.phoneHref
          ? <a href={row.phoneHref} onClick={keepRowClosed} className="text-blue-700 hover:underline">{row.phone}</a>
          : <span className="text-slate-400">—</span>}
      </td>
      <td className="px-3 py-2.5 text-slate-700">{row.equipment}</td>
      <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">{row.outSince}</td>
      <td className={`whitespace-nowrap px-3 py-2.5 ${row.next ? NEXT_TONE[row.next.tone] : 'text-slate-400'}`}>{row.next?.text ?? '—'}</td>
    </tr>
  )
}
