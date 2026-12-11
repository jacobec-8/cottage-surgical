import { formatPhone } from '../../../lib/phoneDisplay'
import { sheetPayment, sheetTime } from '../driverSheet'
import type { SheetStop } from './useSheetStops'

type Props = { title: string; stops: readonly SheetStop[]; lastColumn: 'Payment' | 'Notes' }

const CELL = 'border border-slate-300 px-2 py-1.5 align-top'

function Equipment({ stop }: { stop: SheetStop }) {
  const items = stop.order?.rental_line_items ?? []
  return <>{items.map((li, i) => <div key={i}>{li.quantity > 1 ? `${li.quantity}× ` : ''}{li.equipment?.name ?? 'Item'}</div>)}</>
}

function Row({ stop, lastColumn }: { stop: SheetStop; lastColumn: Props['lastColumn'] }) {
  const o = stop.order
  const region = [[stop.address_city, stop.address_state].filter(Boolean).join(', '), stop.address_zip].filter(Boolean).join(' ')
  return (
    <tr className="break-inside-avoid">
      <td className={`${CELL} whitespace-nowrap font-semibold`}>{sheetTime(stop)}</td>
      <td className={CELL}>
        <div className="font-semibold">{o?.customer?.full_name ?? 'Customer'}</div>
        {o?.customer?.phone && <div>{formatPhone(o.customer.phone)}</div>}
        <div>#{o?.order_no}</div>
      </td>
      <td className={CELL}>
        <div>{stop.address_line1}</div>
        <div>{region}</div>
      </td>
      <td className={CELL}><Equipment stop={stop} /></td>
      <td className={CELL}>{lastColumn === 'Payment' ? (o ? sheetPayment(o.payment_status, o.payment_preference) : '') : stop.notes}</td>
      <td className={`${CELL} text-center`}><span aria-hidden="true" className="inline-block size-4 border border-slate-500" /></td>
    </tr>
  )
}

/** One table: Deliveries or Pickups, already in time order. */
export default function SheetTable({ title, stops, lastColumn }: Props) {
  if (stops.length === 0) return null
  return (
    <section className="mt-5 break-inside-avoid-page">
      <h3 className="mb-1.5 flex items-baseline justify-between text-sm font-semibold uppercase tracking-wide text-slate-700">
        <span>{title}</span>
        <span className="text-xs font-normal normal-case tracking-normal text-slate-500">{stops.length} stop{stops.length === 1 ? '' : 's'}</span>
      </h3>
      <table className="w-full table-fixed border-collapse text-xs leading-snug text-slate-900">
        <thead>
          <tr className="bg-slate-50 text-left">
            <th className={`${CELL} w-[4.5rem]`}>Time</th>
            <th className={CELL}>Customer</th>
            <th className={CELL}>Address</th>
            <th className={CELL}>Equipment</th>
            <th className={CELL}>{lastColumn}</th>
            <th className={`${CELL} w-11 text-center`}>Done</th>
          </tr>
        </thead>
        <tbody>
          {stops.map((stop) => <Row key={stop.id} stop={stop} lastColumn={lastColumn} />)}
        </tbody>
      </table>
    </section>
  )
}
