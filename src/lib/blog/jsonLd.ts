import { stripMarkdown, type Article } from './parse.ts'

// Search tags for an article: the post itself, its FAQ and its breadcrumb.
// `<` is escaped so article text can never close the script tag early.
export function articleJsonLd(article: Article, siteUrl: string, topicLabel: string, topicFolder: string): string {
  const url = `${siteUrl}/blog/${article.slug}`
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'BlogPosting',
      headline: article.title,
      description: article.description,
      keywords: article.keywords.join(', '),
      mainEntityOfPage: url,
      url,
      author: { '@type': 'Organization', name: 'Cottage Surgical', url: siteUrl },
      publisher: { '@type': 'Organization', name: 'Cottage Surgical', url: siteUrl },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${siteUrl}/blog` },
        { '@type': 'ListItem', position: 3, name: topicLabel, item: `${siteUrl}/blog#${topicFolder}` },
        { '@type': 'ListItem', position: 4, name: article.title, item: url },
      ],
    },
  ]
  if (article.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: article.faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: stripMarkdown(f.a) },
      })),
    })
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')
}
