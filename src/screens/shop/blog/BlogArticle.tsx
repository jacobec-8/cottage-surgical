import Link from 'next/link'
import ShopHeader from '../../../components/shop/ShopHeader'
import ShopFooter from '../../../components/shop/ShopFooter'
import type { Article } from '../../../lib/blog/parse'
import type { BlogTopic } from '../../../lib/blog/topics'
import type { Product } from '../../../lib/shop'
import ArticleCard from './ArticleCard'
import ArticleFaq from './ArticleFaq'
import ArticleProduct, { productHref } from './ArticleProduct'
import ArticleToc from './ArticleToc'
import OrderBand from './OrderBand'
import { GuideAskBarButton, GuideAskCard } from './GuideAsk'

export type ArticleHtml = {
  readonly lead: string
  readonly intro: string
  readonly body: string
  readonly faqs: readonly { q: string; html: string }[]
  readonly closing: string
}

// One guide: cream title band, reading column with "On this page" and the
// topic's product beside it (stacked on phones), FAQ, related guides and the
// article's own call-to-order band. Phones get a pinned View/Call bar.
export default function BlogArticle({ article, html, topic, product, related, relatedTopics, jsonLd }: {
  article: Article
  html: ArticleHtml
  topic: BlogTopic
  product: Product | null
  related: readonly Article[]
  relatedTopics: ReadonlyMap<string, BlogTopic>
  jsonLd: string
}) {
  const href = product ? productHref(product) : null
  return (
    <div className="font-poppins bg-white min-h-screen pb-16 md:pb-0">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <ShopHeader />
      <header className="bg-cream border-b border-[#ebe3d6]">
        <div className="max-w-[1060px] mx-auto px-4 sm:px-10 py-5 sm:py-8 grid gap-2.5">
          <nav aria-label="Breadcrumb" className="flex flex-wrap gap-1.5 text-[12.5px] sm:text-[13px] text-slate-500">
            <Link href="/" className="hover:underline">Home</Link><span aria-hidden="true">›</span>
            <Link href="/blog" className="hover:underline">Blog</Link><span aria-hidden="true">›</span>
            <Link href={`/blog#${topic.folder}`} className="hover:underline">{topic.label}</Link>
          </nav>
          <span className="hidden sm:block text-xs font-bold tracking-[0.08em] uppercase text-terracotta">{topic.label}</span>
          <h1 className="text-[26px] sm:text-4xl leading-[1.12] font-extrabold text-navy max-w-[760px] [text-wrap:balance]">{article.heading}</h1>
          <div className="flex flex-wrap gap-3.5 text-[13px] text-slate-500">
            <span>{article.minutes} min read</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">Cottage Surgical, Woodbury NY</span>
          </div>
        </div>
      </header>

      <div className="max-w-[1060px] mx-auto px-4 sm:px-10 py-5 sm:py-8 grid gap-11 lg:grid-cols-[minmax(0,1fr)_300px]">
        <article className="min-w-0">
          <div className="lg:hidden mb-4"><ArticleToc entries={article.toc} variant="drop" /></div>
          <div className="blog-prose blog-lead max-w-[680px]" dangerouslySetInnerHTML={{ __html: html.lead }} />
          <div className="lg:hidden mb-4 max-w-[680px]"><ArticleProduct product={product} topic={topic} compact /></div>
          <div className="blog-prose max-w-[680px]">
            <div dangerouslySetInnerHTML={{ __html: html.intro + html.body }} />
            {html.faqs.length > 0 && (
              <>
                <h2 id="faq">Frequently asked questions</h2>
                <ArticleFaq items={html.faqs} />
              </>
            )}
            {article.disclaimer && <p className="blog-disclaimer">{article.disclaimer}</p>}
          </div>
        </article>
        {/* Pinned beside the article: "On this page" as one line (it opens into the
            list), then the equipment and the ask box, so the purchase is always in view. */}
        <aside aria-label="About this guide" className="hidden lg:block">
          <div data-testid="guide-pinned" className="sticky top-[140px] grid gap-4 max-h-[calc(100vh-160px)] overflow-y-auto [scrollbar-width:thin]">
            <ArticleToc entries={article.toc} variant="side" />
            <ArticleProduct product={product} topic={topic} />
            <GuideAskCard slug={article.slug} title={article.title} questions={article.askQuestions} />
          </div>
        </aside>
      </div>

      <section aria-labelledby="related-title" className="max-w-[1060px] mx-auto px-4 sm:px-10 pb-10 grid gap-3.5">
        <h2 id="related-title" className="text-lg sm:text-[21px] font-extrabold text-navy">Related reading</h2>
        <div className="grid gap-3.5 sm:grid-cols-3 sm:gap-[18px]">
          {related.map((r) => {
            const t = relatedTopics.get(r.topic)
            return t ? <ArticleCard key={r.slug} article={r} topic={t} showSummary={false} /> : null
          })}
        </div>
        {article.closing.heading && (
          <div className="mt-2.5"><OrderBand heading={article.closing.heading} html={html.closing} productHref={href} /></div>
        )}
      </section>

      {/* On guides the floating Ask Cottage button is hidden on phones; this bar opens it instead. */}
      <div className="md:hidden fixed inset-x-0 bottom-0 z-20 bg-white border-t border-slate-200 shadow-[0_-6px_16px_rgba(15,30,60,0.08)] px-3 pt-2.5 pb-[calc(10px+env(safe-area-inset-bottom,0px))] grid grid-cols-2 gap-2">
        {href
          ? <Link href={href} className="text-center font-bold text-sm px-2 py-2.5 rounded-lg bg-terracotta text-white whitespace-nowrap">View equipment</Link>
          : <Link href="/" className="text-center font-bold text-sm px-2 py-2.5 rounded-lg bg-terracotta text-white whitespace-nowrap">Shop equipment</Link>}
        <GuideAskBarButton />
      </div>
      <ShopFooter />
    </div>
  )
}
