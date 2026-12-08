import Link from 'next/link'
import { Check } from 'lucide-react'
import type { Product } from '../../../lib/shop'
import { rentalPriceText } from '../../../lib/shop'
import { canBuy, canRent } from '../../../lib/pairings'
import { shopPrice } from '../../../lib/shopPrice'
import type { BlogTopic } from '../../../lib/blog/topics'
import BlogIcon from './BlogIcon'

export function productHref(p: Product): string {
  return `/product/${p.shopify_handle ?? p.id}`
}

function priceLine(p: Product): { amount: string; unit: string } | null {
  const rent = canRent(p) ? rentalPriceText(p.delivery_price_range, p.delivery_rental_price) ?? rentalPriceText(p.pickup_price_range, p.pickup_rental_price) : null
  if (rent) return { amount: rent, unit: '/ month to rent' }
  if (canBuy(p)) return { amount: shopPrice(Number(p.sale_price)), unit: 'to buy' }
  return null
}

// "The equipment in this guide": the topic's real shop item with its live price.
// When the shop doesn't carry the topic's item, the box offers a call instead.
export default function ArticleProduct({ product, topic, compact = false }: { product: Product | null; topic: BlogTopic; compact?: boolean }) {
  if (!product) {
    return (
      <div className="border border-slate-200 rounded-2xl p-4 sm:p-5 bg-white grid gap-2">
        <b className="text-xs font-bold tracking-[0.08em] uppercase text-slate-500">Questions about {topic.label.toLowerCase()}?</b>
        <p className="text-sm text-slate-700">Call us and we&apos;ll tell you what we have in stock and what fits your needs.</p>
        <a href="tel:+15163679030" className="justify-self-start inline-flex items-center font-bold text-[14.5px] px-4 py-2.5 rounded-lg bg-terracotta text-white hover:bg-terracotta-600">Call (516) 367-9030</a>
      </div>
    )
  }
  const price = priceLine(product)
  const href = productHref(product)
  if (compact) {
    return (
      <Link href={href} className="grid grid-cols-[72px_1fr] items-center gap-3 border border-slate-200 rounded-xl overflow-hidden">
        <span className="flex items-center justify-center h-[72px] overflow-hidden bg-slate-50">
          {product.image_url ? <img src={product.image_url} alt="" className="block h-full w-full object-contain p-1.5" /> : <BlogIcon name={topic.icon} className="w-3/5 text-navy" />}
        </span>
        <span className="grid gap-0.5 py-2.5 pr-3">
          <span className="font-bold text-navy text-[15px] leading-snug line-clamp-2">{product.name}</span>
          <span className="text-xs text-slate-500">{price ? <><b className="text-navy">{price.amount}</b> {price.unit} · </> : null}same-day delivery</span>
        </span>
      </Link>
    )
  }
  return (
    <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
      <Link href={href} className="flex items-center justify-center h-32 overflow-hidden bg-slate-50">
        {product.image_url ? <img src={product.image_url} alt={product.name} className="block h-full w-full object-contain p-2.5" /> : <BlogIcon name={topic.icon} className="w-2/5 max-h-full text-navy" />}
      </Link>
      <div className="px-5 pt-3.5 pb-5 grid gap-2">
        <b className="text-xs font-bold tracking-[0.08em] uppercase text-slate-500">The equipment in this guide</b>
        <Link href={href} className="font-bold text-navy leading-snug hover:text-terracotta">{product.name}</Link>
        {price && <div className="text-[15px] text-navy"><strong className="text-[22px] font-extrabold">{price.amount}</strong> {price.unit}</div>}
        <ul className="grid gap-1 text-[13.5px] text-slate-700">
          <li className="flex items-center gap-1.5"><Check size={16} className="text-emerald-700 shrink-0" />Same-day delivery if ordered by 2 PM</li>
          {product.installation_required !== false && <li className="flex items-center gap-1.5"><Check size={16} className="text-emerald-700 shrink-0" />Set up and demonstrated by a technician</li>}
          {canRent(product) && <li className="flex items-center gap-1.5"><Check size={16} className="text-emerald-700 shrink-0" />Month-to-month, cancel any time</li>}
        </ul>
        <Link href={href} className="text-center font-bold text-[14.5px] px-4 py-2.5 rounded-lg bg-terracotta text-white hover:bg-terracotta-600">View equipment</Link>
        <div className="text-sm text-slate-700 text-center">or call <a href="tel:+15163679030" className="font-bold text-navy">(516) 367-9030</a></div>
      </div>
    </div>
  )
}
