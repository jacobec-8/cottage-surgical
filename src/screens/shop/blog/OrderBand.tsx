import Link from 'next/link'

// The navy call-to-order band at the foot of the blog home and every article.
// `html` is the article's own closing text, already rendered from its Markdown.
export default function OrderBand({ heading, text, html, productHref, showShop = false }: {
  heading: string
  text?: string
  html?: string
  productHref?: string | null
  showShop?: boolean
}) {
  return (
    <div className="bg-navy text-white rounded-2xl px-6 sm:px-8 py-6 flex flex-wrap items-center justify-between gap-4">
      <div className="max-w-[640px]">
        <h2 className="text-xl sm:text-[22px] font-extrabold mb-1">{heading}</h2>
        {text && <p className="text-blue-100/85">{text}</p>}
        {html && <div className="blog-band-text text-blue-100/85" dangerouslySetInnerHTML={{ __html: html }} />}
      </div>
      <div className="flex flex-wrap gap-2.5">
        {productHref && <Link href={productHref} className="inline-flex items-center font-bold text-[14.5px] px-4 py-2.5 rounded-lg bg-terracotta text-white hover:bg-terracotta-600">View equipment</Link>}
        {showShop && <Link href="/" className="inline-flex items-center font-bold text-[14.5px] px-4 py-2.5 rounded-lg bg-terracotta text-white hover:bg-terracotta-600">Shop equipment</Link>}
        <a href="tel:+15163679030" className="inline-flex items-center font-bold text-[14.5px] px-4 py-2.5 rounded-lg border-[1.5px] border-white/60 text-white hover:bg-white/10">Call (516) 367-9030</a>
      </div>
    </div>
  )
}
