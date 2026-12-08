import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import ShopHeader from '../../../components/shop/ShopHeader'
import ShopFooter from '../../../components/shop/ShopFooter'
import type { Article } from '../../../lib/blog/parse'
import { BLOG_TOPICS } from '../../../lib/blog/topics'
import ArticleCard from './ArticleCard'
import BlogIcon from './BlogIcon'
import OrderBand from './OrderBand'

// /blog: sunset band with topic buttons, one featured guide, then each topic's
// guides with a link to shop that topic (shown when the catalog has the item).
export default function BlogHome({ articles, shoppable }: { articles: readonly Article[]; shoppable: ReadonlySet<string> }) {
  const featured = articles[0]
  const featuredTopic = BLOG_TOPICS.find((t) => t.folder === featured?.topic)
  return (
    <div className="font-poppins bg-white min-h-screen">
      <ShopHeader />
      <section className="blog-band text-navy">
        <div className="max-w-[1060px] mx-auto px-4 sm:px-10 py-6 sm:py-10 grid gap-2.5">
          <nav aria-label="Breadcrumb" className="hidden sm:flex gap-1.5 text-[13px] text-navy/75">
            <Link href="/" className="hover:underline">Home</Link><span aria-hidden="true">›</span><span>Blog</span>
          </nav>
          <h1 className="text-[30px] sm:text-[40px] leading-none font-extrabold tracking-tight">Blog</h1>
          <p className="text-[15px] sm:text-[17px] max-w-[620px] text-[#1f3358]">
            Plain-English guides to choosing, renting and using home medical equipment<span className="hidden sm:inline">, from the team that delivers it across Nassau and Suffolk</span>.
          </p>
          <div className="flex gap-2 mt-2.5 overflow-x-auto sm:flex-wrap sm:overflow-visible [scrollbar-width:none] -mx-4 px-4 sm:mx-0 sm:px-0">
            <a href="#guides" className="blog-chip blog-chip-on">All guides</a>
            {BLOG_TOPICS.map((t) => <a key={t.folder} href={`#${t.folder}`} className="blog-chip">{t.label}</a>)}
          </div>
        </div>
      </section>

      <div id="guides" className="max-w-[1060px] mx-auto px-4 sm:px-10 pt-5 sm:pt-8 pb-11 grid gap-7 sm:gap-9">
        {featured && featuredTopic && (
          <Link href={`/blog/${featured.slug}`} className="group hidden sm:grid grid-cols-[1.05fr_1fr] border border-slate-200 rounded-2xl overflow-hidden hover:shadow-lg transition">
            <span className="relative grid place-items-center min-h-[250px] text-navy" style={{ background: featuredTopic.tint }}>
              <span className="absolute left-3.5 top-3.5 text-xs font-bold bg-white/85 rounded-full px-2.5 py-0.5">{featuredTopic.label}</span>
              <BlogIcon name={featuredTopic.icon} className="w-[38%] h-auto opacity-85" />
            </span>
            <span className="p-7 grid content-center gap-2.5">
              <span className="text-xs font-bold tracking-[0.08em] uppercase text-terracotta">Start here</span>
              <span className="text-[26px] leading-tight font-extrabold text-navy [text-wrap:balance] group-hover:text-terracotta">{featured.title}</span>
              <span className="text-slate-700">{featured.description}</span>
              <span className="text-[13px] text-slate-500">{featured.minutes} min read</span>
              <span className="justify-self-start inline-flex items-center gap-1.5 font-bold text-[14.5px] px-4 py-2.5 rounded-lg bg-terracotta text-white">Read the guide <ArrowRight size={16} /></span>
            </span>
          </Link>
        )}

        {BLOG_TOPICS.map((topic) => {
          const guides = articles.filter((a) => a.topic === topic.folder)
          if (guides.length === 0) return null
          return (
            <section key={topic.folder} id={topic.folder} aria-labelledby={`${topic.folder}-title`} className="grid gap-3.5 scroll-mt-40">
              <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-2">
                <h2 id={`${topic.folder}-title`} className="text-lg sm:text-[21px] font-extrabold text-navy">{topic.label}</h2>
                {shoppable.has(topic.folder) && (
                  <Link href={`/?q=${encodeURIComponent(topic.shopQuery)}`} className="text-sm font-bold text-terracotta whitespace-nowrap hover:underline">{topic.shopLabel}</Link>
                )}
              </div>
              <div className="grid gap-3.5 sm:grid-cols-3 sm:gap-[18px]">
                {guides.map((a) => <ArticleCard key={a.slug} article={a} topic={topic} />)}
              </div>
            </section>
          )
        })}

        <OrderBand heading="Need equipment today?" text="Order by 2 PM for same-day delivery and setup across Nassau and Suffolk." showShop />
      </div>
      <ShopFooter />
    </div>
  )
}
