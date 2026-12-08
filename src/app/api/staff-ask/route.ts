import { askMiniMax, minimaxConfigured } from '../../../lib/askGuide/minimax'
import { buildIntentPrompt, cleanQuestion, parseIntent, type StaffIntent } from '../../../lib/staffAsk/intent'
import { checkStaff, reserveStaffQuestion } from '../../../lib/staffAsk/server'

// POST /api/staff-ask: classifies one staff question (what it asks, which
// order or customer). It never reads or returns order data, and never sends
// any to the AI: the staff app looks the answer up itself, as the signed-in
// staff member. Nothing typed is stored or logged.

export const dynamic = 'force-dynamic'
export const maxDuration = 35

type ApiResponse = { success: true; data: StaffIntent } | { success: false; error: string }

const UNAVAILABLE = 'Ask can’t answer right now. Please try again shortly.'
const QUOTA: Record<string, string> = {
  visitor_minute: 'You’re asking quickly. Give it a minute and try again.',
  visitor_day: 'You’ve reached today’s questions for Ask.',
  busy: 'Ask is busy right now. Please try again later.',
  unavailable: UNAVAILABLE,
}

const MAX_BODY_CHARS = 4_000

function reply(body: ApiResponse, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text().catch(() => '')
  if (raw.length > MAX_BODY_CHARS) return reply({ success: false, error: 'That question is too long.' }, 413)
  let body: Record<string, unknown> | null = null
  try { body = JSON.parse(raw) as Record<string, unknown> } catch { body = null }
  const locationId = typeof body?.location_id === 'string' ? body.location_id : null
  const staff = await checkStaff(request.headers.get('authorization'), locationId)
  if ('status' in staff) return reply({ success: false, error: staff.status === 401 ? 'Sign in to use Ask.' : 'Ask is for store staff with Orders access.' }, staff.status)

  const question = cleanQuestion(body?.question)
  if (!question) return reply({ success: false, error: 'Ask a question under 300 characters.' }, 400)
  const hasFocus = body?.has_focus === true
  if (!minimaxConfigured()) return reply({ success: false, error: UNAVAILABLE }, 503)

  const quota = await reserveStaffQuestion(staff.userId)
  if ('code' in quota) return reply({ success: false, error: QUOTA[quota.code] }, quota.code === 'unavailable' ? 503 : 429)

  try {
    const answer = await askMiniMax([{ role: 'system', content: buildIntentPrompt(hasFocus) }, { role: 'user', content: question }], request.signal)
    return reply({ success: true, data: parseIntent(answer) })
  } catch (error) {
    console.error('Staff ask failed:', error instanceof Error ? error.message : 'unknown error')
    return reply({ success: false, error: UNAVAILABLE }, 502)
  }
}
