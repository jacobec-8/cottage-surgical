import type { Metadata } from 'next'
import BlogHome from '../../../screens/shop/blog/BlogHome'
import { getAllArticles, getTopicProducts } from '../../../lib/blog/posts'

// Articles are files in the repo; only the "Shop" links depend on the catalog,
// so the page rebuilds on the catalog's one-minute freshness window.
export const dynamic = 'force-static'
export const revalidate = 60

export const metadata: Metadata = {
  title: 'Home Medical Equipment Guides | Cottage Surgical Blog',
  description:
    'Plain-English guides to using and setting up hospital beds, lift chairs, Hoyer lifts, wheelchairs, rollators and wound care supplies at home on Long Island.',
  alternates: { canonical: '/blog' },
}

export default async function BlogPage() {
  const products = await getTopicProducts()
  const shoppable = new Set([...products].filter(([, p]) => p !== null).map(([folder]) => folder))
  return <BlogHome articles={getAllArticles()} shoppable={shoppable} />
}
