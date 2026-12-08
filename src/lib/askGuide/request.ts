// Checks a guide question from the browser before anything else runs. The
// browser sends only the guide's slug and the conversation so far; the server
// loads the guide and the catalog itself.

export type GuideTurn = { readonly role: 'user' | 'assistant'; readonly content: string }
export type GuideRequest = { readonly slug: string; readonly turns: readonly GuideTurn[] }
export type ParsedGuideRequest = { ok: true; value: GuideRequest } | { ok: false; error: string }

export const MAX_USER_CHARS = 500
const MAX_ASSISTANT_CHARS = 1500
const MAX_TURNS_SENT = 8
const MAX_TURNS_ACCEPTED = 40
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseTurn(value: unknown): GuideTurn | null {
  if (!isRecord(value) || typeof value.content !== 'string') return null
  if (value.role !== 'user' && value.role !== 'assistant') return null
  const content = value.content.trim()
  const limit = value.role === 'user' ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS
  if (!content || content.length > limit) return null
  return { role: value.role, content }
}

/**
 * The visitor's address for per-visitor limits, as Vercel's edge saw it. An
 * IPv6 visitor controls a whole /64, so the limit applies to that network.
 * No address means the visitor can't be told apart: the caller refuses.
 */
export function visitorAddress(headers: Headers): string | null {
  const raw = (headers.get('x-real-ip') ?? headers.get('x-forwarded-for')?.split(',')[0] ?? '').trim().toLowerCase()
  if (!raw) return null
  if (!raw.includes(':')) return raw
  const [head, tail = ''] = raw.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = raw.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '') || '0').join(':')}::/64`
}

export function parseGuideRequest(body: unknown): ParsedGuideRequest {
  if (!isRecord(body)) return { ok: false, error: 'Send a guide and a question.' }
  const { slug, turns } = body
  if (typeof slug !== 'string' || slug.length > 100 || !SLUG.test(slug)) return { ok: false, error: 'That guide was not found.' }
  if (!Array.isArray(turns) || turns.length === 0 || turns.length > MAX_TURNS_ACCEPTED) return { ok: false, error: 'Ask a question first.' }
  const parsed = turns.map(parseTurn)
  if (parsed.some((t) => t === null)) return { ok: false, error: `Keep each question under ${MAX_USER_CHARS} characters.` }
  const valid = parsed as GuideTurn[]
  if (valid.at(-1)?.role !== 'user') return { ok: false, error: 'Ask a question first.' }
  // The latest turns, starting on a question so the model sees a clean exchange.
  let recent = valid.slice(-MAX_TURNS_SENT)
  while (recent.length > 1 && recent[0].role !== 'user') recent = recent.slice(1)
  return { ok: true, value: { slug, turns: recent } }
}
