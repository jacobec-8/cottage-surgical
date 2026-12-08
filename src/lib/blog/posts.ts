import 'server-only'

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cache } from 'react'
import { Marked } from 'marked'
import { getPublicCatalog } from '../shopServer'
import type { Product } from '../shop'
import { headingId, parseArticle, type Article } from './parse.ts'
import { BLOG_TOPICS, matchTopicProduct, type BlogTopic } from './topics.ts'

// Articles are Markdown files in content/blog/<topic folder>/, written by us and
// reviewed before they are committed. They are read once at build time.
const CONTENT_DIR = join(process.cwd(), 'content', 'blog')

export const getAllArticles = cache((): Article[] =>
  BLOG_TOPICS.flatMap((topic) =>
    readdirSync(join(CONTENT_DIR, topic.folder))
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => parseArticle(readFileSync(join(CONTENT_DIR, topic.folder, name), 'utf8'), topic.folder)),
  ),
)

export function getArticle(slug: string): Article | null {
  return getAllArticles().find((a) => a.slug === slug) ?? null
}

const markdown = new Marked({
  gfm: true,
  renderer: {
    heading({ tokens, depth, text }) {
      const inner = this.parser.parseInline(tokens)
      return `<h${depth} id="${headingId(text)}">${inner}</h${depth}>\n`
    },
  },
})

/** Article Markdown to HTML; wide tables scroll inside their own box. */
export function renderMarkdown(source: string): string {
  const html = markdown.parse(source, { async: false }) as string
  return html.replace(/<table>/g, '<div class="blog-table"><table>').replace(/<\/table>/g, '</table></div>')
}

/**
 * Each topic's catalog item, or null when the shop doesn't carry it. During a
 * live rebuild a catalog failure is rethrown on purpose: the rebuild fails and
 * Next keeps serving the last good page instead of caching one with no product
 * cards. At build time there is no earlier page, so the blog builds without
 * cards and fills them in at its first rebuild a minute later.
 */
export const getTopicProducts = cache(async (): Promise<ReadonlyMap<string, Product | null>> => {
  let catalog: Product[] = []
  try {
    catalog = await getPublicCatalog()
  } catch (error) {
    console.error('Blog could not load the catalog for product cards:', error instanceof Error ? error.message : error)
    if (process.env.NEXT_PHASE !== 'phase-production-build') throw error
  }
  return new Map(BLOG_TOPICS.map((t: BlogTopic) => [t.folder, matchTopicProduct(t, catalog)]))
})
