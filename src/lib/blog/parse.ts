// Turns one blog article (Markdown with front matter) into the parts the page
// lays out: heading, lead paragraph, sections, FAQ, closing band, disclaimer
// and related links. Pure functions so the unit tests can run them directly.

export type FrontMatter = Readonly<Record<string, string | readonly string[]>>
export type TocEntry = { readonly id: string; readonly text: string }
export type Faq = { readonly q: string; readonly a: string }

export type Article = {
  readonly slug: string
  readonly topic: string
  readonly title: string
  readonly description: string
  readonly keywords: readonly string[]
  /** Three situation questions for the "Ask about your situation" box. */
  readonly askQuestions: readonly string[]
  readonly heading: string
  readonly lead: string
  readonly intro: string
  readonly body: string
  readonly toc: readonly TocEntry[]
  readonly faqs: readonly Faq[]
  readonly closing: { readonly heading: string; readonly text: string }
  readonly disclaimer: string | null
  readonly related: readonly string[]
  readonly minutes: number
}

const FAQ_HEADING = /^frequently asked questions$/i
const WORDS_PER_MINUTE = 230

export function parseFrontMatter(source: string): { data: FrontMatter; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source)
  if (!match) throw new Error('Blog article is missing its front matter block (--- ... ---).')
  const data: Record<string, string | readonly string[]> = {}
  for (const line of match[1].split('\n')) {
    const field = /^([a-z_]+):\s*(.*)$/.exec(line.trim())
    if (!field) continue
    const [, key, raw] = field
    data[key] = raw.startsWith('[') ? (JSON.parse(raw) as string[]) : raw.replace(/^"(.*)"$/, '$1')
  }
  return { data, body: source.slice(match[0].length) }
}

export function headingId(text: string): string {
  return text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

export function readMinutes(text: string): number {
  return Math.max(1, Math.round(text.split(/\s+/).filter(Boolean).length / WORDS_PER_MINUTE))
}

/** Plain text for search tags: links keep their words, emphasis marks go, list
 *  items and table rows become one line separated by semicolons. */
export function stripMarkdown(text: string): string {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\|?[\s:|-]+\|?$/.test(l))
    .map((l) => l.replace(/^[-*+]\s+|^\d+\.\s+/, '').replace(/^\|(.*)\|$/, '$1').split('|').map((c) => c.trim()).join(', '))
  return lines
    .map((l, i) => (i === 0 || /[:.]$/.test(lines[i - 1]) ? l : `; ${l}`))
    .join(' ')
    .replace(/ ;/g, ';')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
}

type Section = { readonly heading: string; readonly text: string }

function splitSections(markdown: string): { before: string; sections: Section[] } {
  const parts = markdown.split(/^## /m)
  const sections = parts.slice(1).map((part) => {
    const newline = part.indexOf('\n')
    return { heading: part.slice(0, newline).trim(), text: part.slice(newline + 1).trim() }
  })
  return { before: parts[0], sections }
}

function parseFaqs(text: string): Faq[] {
  return text.split(/^### /m).slice(1).map((part) => {
    const newline = part.indexOf('\n')
    return { q: part.slice(0, newline).trim(), a: part.slice(newline + 1).trim() }
  })
}

function field(data: FrontMatter, key: string, fallback = ''): string {
  const value = data[key]
  return typeof value === 'string' ? value : fallback
}

export function parseArticle(source: string, topic: string): Article {
  const { data, body: raw } = parseFrontMatter(source)
  const lines = raw.split('\n')
  const relatedLine = lines.find((l) => l.startsWith('**Related reading:**')) ?? ''
  const disclaimerLine = lines.find((l) => /^_This article is general information.*_$/.test(l.trim()))
  const kept = lines.filter((l) => l !== relatedLine && l !== disclaimerLine).join('\n')

  const h1 = /^# (.+)$/m.exec(kept)
  const afterH1 = h1 ? kept.slice((h1.index ?? 0) + h1[0].length) : kept
  const { before, sections } = splitSections(afterH1)
  const opening = before.trim().split(/\n\s*\n/)
  const faqIndex = sections.findIndex((s) => FAQ_HEADING.test(s.heading))
  const main = faqIndex >= 0 ? sections.slice(0, faqIndex) : sections
  const tail = faqIndex >= 0 ? sections.slice(faqIndex + 1) : []
  const closing = tail[0] ?? { heading: '', text: '' }

  return {
    slug: field(data, 'slug'),
    topic,
    title: field(data, 'title'),
    description: field(data, 'meta_description'),
    keywords: [field(data, 'primary_keyword'), ...((data.secondary_keywords as readonly string[] | undefined) ?? [])].filter(Boolean),
    askQuestions: Array.isArray(data.ask_questions) ? (data.ask_questions as readonly string[]).slice(0, 3) : [],
    heading: h1 ? h1[1].trim() : field(data, 'title'),
    lead: opening[0] ?? '',
    intro: opening.slice(1).join('\n\n'),
    body: main.map((s) => `## ${s.heading}\n\n${s.text}`).join('\n\n'),
    toc: [...main.map((s) => ({ id: headingId(s.heading), text: s.heading })), ...(faqIndex >= 0 ? [{ id: 'faq', text: 'Frequently asked questions' }] : [])],
    faqs: faqIndex >= 0 ? parseFaqs(sections[faqIndex].text) : [],
    closing: { heading: closing.heading, text: [closing.text, ...tail.slice(1).map((s) => `${s.heading}\n\n${s.text}`)].filter(Boolean).join('\n\n') },
    disclaimer: disclaimerLine ? disclaimerLine.trim().replace(/^_(.*)_$/, '$1') : null,
    related: [...relatedLine.matchAll(/\(\/blog\/([^)#]+)\)/g)].map((m) => m[1]),
    minutes: readMinutes(raw),
  }
}
