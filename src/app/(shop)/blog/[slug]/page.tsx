import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import BlogArticle from '../../../../screens/shop/blog/BlogArticle'
import { getAllArticles, getArticle, getTopicProducts, renderMarkdown } from '../../../../lib/blog/posts'
import { articleJsonLd } from '../../../../lib/blog/jsonLd'
import { BLOG_TOPICS, topicForFolder } from '../../../../lib/blog/topics'

export const dynamic = 'force-static'
export const dynamicParams = false
export const revalidate = 60

const SITE_URL = (process.env.APP_PUBLIC_URL || 'https://cottagesurgical.com').replace(/\/$/, '')

type BlogArticleRouteProps = { params: Promise<{ slug: string }> }

export function generateStaticParams() {
  return getAllArticles().map((a) => ({ slug: a.slug }))
}

export async function generateMetadata({ params }: BlogArticleRouteProps): Promise<Metadata> {
  const article = getArticle((await params).slug)
  if (!article) return { title: 'Cottage Surgical Blog', robots: { index: false } }
  return {
    title: article.title,
    description: article.description,
    keywords: [...article.keywords],
    alternates: { canonical: `/blog/${article.slug}` },
    openGraph: { type: 'article', title: article.title, description: article.description, url: `/blog/${article.slug}`, siteName: 'Cottage Surgical' },
  }
}

export default async function BlogArticlePage({ params }: BlogArticleRouteProps) {
  const article = getArticle((await params).slug)
  const topic = article ? topicForFolder(article.topic) : null
  if (!article || !topic) notFound()

  const products = await getTopicProducts()
  const related = article.related.map((slug) => getArticle(slug)).filter((a) => a !== null)
  const html = {
    lead: renderMarkdown(article.lead),
    intro: article.intro ? renderMarkdown(article.intro) : '',
    body: renderMarkdown(article.body),
    faqs: article.faqs.map((f) => ({ q: f.q, html: renderMarkdown(f.a) })),
    closing: renderMarkdown(article.closing.text),
  }

  return (
    <BlogArticle
      article={article}
      html={html}
      topic={topic}
      product={products.get(topic.folder) ?? null}
      related={related}
      relatedTopics={new Map(BLOG_TOPICS.map((t) => [t.folder, t]))}
      jsonLd={articleJsonLd(article, SITE_URL, topic.label, topic.folder)}
    />
  )
}
