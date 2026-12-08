import Link from 'next/link'
import type { Article } from '../../../lib/blog/parse'
import type { BlogTopic } from '../../../lib/blog/topics'
import BlogIcon from './BlogIcon'

// One guide in a grid: tinted tile, title, two-line summary, read time.
// On phones it becomes a row with a small tile beside the title.
export default function ArticleCard({ article, topic, showSummary = true }: { article: Article; topic: BlogTopic; showSummary?: boolean }) {
  return (
    <Link href={`/blog/${article.slug}`} className="group flex sm:flex-col items-stretch bg-white border border-slate-200 rounded-2xl overflow-hidden hover:shadow-lg hover:border-slate-300 transition">
      <span className="grid place-items-center shrink-0 w-24 sm:w-auto sm:aspect-[16/7] text-navy" style={{ background: topic.tint }}>
        <BlogIcon name={topic.icon} className="w-14 sm:w-[38%] h-auto opacity-85" />
      </span>
      <span className="flex flex-col gap-1.5 flex-1 p-3 sm:px-4 sm:pt-3.5 sm:pb-4">
        <span className="font-bold text-navy leading-snug text-[15px] sm:text-base group-hover:text-terracotta [text-wrap:balance]">{article.title}</span>
        {showSummary && <span className="hidden sm:block text-sm text-slate-600 line-clamp-2">{article.description}</span>}
        <span className="mt-auto pt-1 text-xs sm:text-[13px] text-slate-500">{article.minutes} min read</span>
      </span>
    </Link>
  )
}
