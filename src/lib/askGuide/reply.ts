import type { CatalogItem } from '../catalogAssistant.ts'

// Reads the model's reply defensively: the answer text plus at most three
// cards for items that really are in the catalog. Anything else is dropped.

export type GuideReply = { readonly answer: string; readonly items: readonly CatalogItem[] }
export type QuotaCode = 'visitor_minute' | 'visitor_day' | 'busy' | 'unavailable'

const MAX_ANSWER_CHARS = 1500
const MAX_ITEMS = 3

/** Each balanced {...} span in the text, skipping braces inside JSON strings. */
function jsonSpans(text: string): string[] {
  const spans: string[] = []
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    let depth = 0, inString = false, escaped = false
    for (let i = start; i < text.length; i++) {
      const ch = text[i]
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
      } else if (ch === '"') inString = true
      else if (ch === '{') depth++
      else if (ch === '}' && --depth === 0) { spans.push(text.slice(start, i + 1)); break }
    }
  }
  return spans
}

/** The first JSON object in the reply that carries an answer. */
function answerObject(text: string): Record<string, unknown> | null {
  for (const span of jsonSpans(text)) {
    try {
      const value: unknown = JSON.parse(span)
      if (typeof value === 'object' && value !== null && !Array.isArray(value) && typeof (value as Record<string, unknown>).answer === 'string') {
        return value as Record<string, unknown>
      }
    } catch {
      // not JSON; keep looking
    }
  }
  return null
}

export function parseGuideReply(raw: string, catalog: readonly CatalogItem[]): GuideReply {
  // Closed thinking blocks go; a reply cut off mid-thought is unreadable.
  const unfinishedThought = /<think>(?![\s\S]*<\/think>)/.test(raw)
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const json = unfinishedThought ? null : answerObject(text)
  // Without a usable object, show plain text only: never thinking or half-made JSON.
  const fallback = unfinishedThought || text.startsWith('{') || /"answer"\s*:/.test(text) ? '' : text
  const answer = (json ? String(json.answer) : fallback).trim().slice(0, MAX_ANSWER_CHARS)
  const ids = json && Array.isArray(json.item_ids) ? json.item_ids.filter((id): id is string => typeof id === 'string') : []
  const byId = new Map(catalog.map((item) => [item.id, item]))
  const items = [...new Set(ids)].map((id) => byId.get(id)).filter((item): item is CatalogItem => item !== undefined).slice(0, MAX_ITEMS)
  return { answer, items }
}

export function quotaMessage(code: QuotaCode): string {
  switch (code) {
    case 'visitor_minute':
      return 'You’re asking quickly. Give it a minute and try again.'
    case 'visitor_day':
      return 'You’ve reached today’s questions for this chat. Call us at (516) 367-9030 and we’ll help directly.'
    case 'busy':
      return 'Ask Cottage is busy right now. Please try again later, or call (516) 367-9030.'
    case 'unavailable':
      return 'Ask Cottage can’t answer right now. Please try again shortly, or call (516) 367-9030.'
  }
}
