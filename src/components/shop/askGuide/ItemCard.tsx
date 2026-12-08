import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import type { CatalogItem } from '../../../lib/catalogAssistant'

// One catalog item inside an Ask Cottage answer: name, stock, prices, links.
export default function ItemCard({ item }: { item: CatalogItem }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-3">
      <Link href={item.href} className="text-sm font-semibold text-navy hover:underline">{item.name}</Link>
      <p className={`mt-1 text-xs font-semibold ${item.stock === 'in-stock' ? 'text-emerald-700' : item.stock === 'out-of-stock' ? 'text-red-700' : 'text-slate-600'}`}>{item.stock === 'in-stock' ? 'In stock' : item.stock === 'out-of-stock' ? 'Out of stock' : 'Call to confirm availability'}</p>
      <div className="mt-1 space-y-0.5 text-xs leading-relaxed text-slate-600">{item.prices.map(price => <p key={price}>{price}</p>)}</div>
      <div className="mt-2 flex flex-wrap gap-2">{item.rentHref && <Link href={item.rentHref} className="inline-flex items-center gap-1 rounded-lg bg-navy px-3 py-2 text-xs font-semibold text-white">Rental options <ArrowUpRight size={13} /></Link>}{item.buyHref && <Link href={item.buyHref} className="inline-flex items-center gap-1 rounded-lg border border-brand-200 px-3 py-2 text-xs font-semibold text-brand-700">Purchase <ArrowUpRight size={13} /></Link>}{!item.rentHref && !item.buyHref && <Link href={item.href} className="text-xs font-semibold text-brand-700 underline">View details</Link>}</div>
    </article>
  )
}
