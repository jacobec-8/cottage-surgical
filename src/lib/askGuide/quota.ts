import 'server-only'

import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import type { QuotaCode } from './reply.ts'
import { visitorAddress } from './request.ts'

// Reserves one guide question against Cottage's 10% share of the MiniMax
// plan (migration 161). Visitors are counted by a one-way hash of their
// connection address, never the address itself.

export type QuotaResult = { ok: true } | { ok: false; code: QuotaCode }

export function quotaConfigured(): boolean {
  return Boolean(process.env.ASK_GUIDE_SECRET?.trim() && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
}

function visitorHash(address: string, secret: string): string {
  return createHash('sha256').update(`${secret}:${address}`).digest('hex').slice(0, 32)
}

export async function reserveGuideQuestion(headers: Headers): Promise<QuotaResult> {
  const secret = process.env.ASK_GUIDE_SECRET?.trim()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const address = visitorAddress(headers)
  if (!secret || !url || !anonKey || !address) return { ok: false, code: 'unavailable' }
  const supabase = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data, error } = await supabase.rpc('reserve_ask_guide_request', { p_secret: secret, p_visitor: visitorHash(address, secret) })
  if (error) {
    console.error('Ask guide quota check failed:', error.code ?? error.message)
    return { ok: false, code: 'unavailable' }
  }
  if (data === 'ok') return { ok: true }
  if (data === 'visitor_minute' || data === 'visitor_day' || data === 'busy') return { ok: false, code: data }
  console.error('Ask guide quota refused the server:', data)
  return { ok: false, code: 'unavailable' }
}
