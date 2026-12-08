import { getArticle } from '../../../lib/blog/posts'
import { getPublicCatalog } from '../../../lib/shopServer'
import { toCatalogItem } from '../../../lib/catalogAssistant'
import { parseGuideRequest } from '../../../lib/askGuide/request'
import { buildGuideSystemPrompt, toModelMessages } from '../../../lib/askGuide/prompt'
import { parseGuideReply, quotaMessage, type GuideReply } from '../../../lib/askGuide/reply'
import { askMiniMax, minimaxConfigured } from '../../../lib/askGuide/minimax'
import { quotaConfigured, reserveGuideQuestion } from '../../../lib/askGuide/quota'

// POST /api/ask-guide: answers a visitor's question about one blog guide.
// The browser sends only the guide slug and the conversation; the guide and
// the live catalog are loaded here. Nothing the visitor types is stored or
// logged.

export const dynamic = 'force-dynamic'
// Up to two model calls of up to 30 seconds each, inside one function run.
export const maxDuration = 65

type ApiResponse = { success: true; data: GuideReply } | { success: false; error: string }

const MAX_BODY_BYTES = 40_000

function reply(body: ApiResponse, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** The page asking must be on the host the visitor requested (behind proxies too). */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  try {
    return new URL(origin).host === (host ?? new URL(request.url).host)
  } catch {
    return false
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return reply({ success: false, error: 'This chat only works on cottagesurgical.com.' }, 403)
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return reply({ success: false, error: 'That conversation is too long. Start a new one.' }, 413)

  const body: unknown = await request.json().catch(() => null)
  const parsed = parseGuideRequest(body)
  if ('error' in parsed) return reply({ success: false, error: parsed.error }, 400)

  const article = getArticle(parsed.value.slug)
  if (!article) return reply({ success: false, error: 'That guide was not found.' }, 404)
  if (!minimaxConfigured() || !quotaConfigured()) return reply({ success: false, error: quotaMessage('unavailable') }, 503)

  try {
    // The catalog loads first, so its failure never spends anyone's allowance.
    const catalog = (await getPublicCatalog()).map(toCatalogItem)
    const system = buildGuideSystemPrompt(article, catalog)
    const messages = toModelMessages(system, parsed.value.turns)
    // One retry when a reply can't be read. Every model call reserves its own
    // request, so the 10% share holds exactly.
    for (let attempt = 0; attempt < 2; attempt++) {
      const quota = await reserveGuideQuestion(request.headers)
      if ('code' in quota) {
        return reply({ success: false, error: quotaMessage(attempt === 0 ? quota.code : 'unavailable') }, quota.code === 'unavailable' || attempt > 0 ? 503 : 429)
      }
      const answer = parseGuideReply(await askMiniMax(messages, request.signal), catalog)
      if (answer.answer) return reply({ success: true, data: answer })
      console.error('Ask guide reply was unreadable, attempt', attempt + 1)
    }
    return reply({ success: false, error: quotaMessage('unavailable') }, 502)
  } catch (error) {
    console.error('Ask guide answer failed:', error instanceof Error ? error.message : 'unknown error')
    return reply({ success: false, error: quotaMessage('unavailable') }, 502)
  }
}
