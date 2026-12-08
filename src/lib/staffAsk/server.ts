import 'server-only'

import { createHash } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { BACKOFFICE_ROLES } from '../roles'
import type { QuotaCode } from '../askGuide/reply'

// Who may use the staff Ask, and its share of the MiniMax allowance (162).

export type StaffCheck = { ok: true; userId: string } | { ok: false; status: 401 | 403 }
export type StaffQuota = { ok: true } | { ok: false; code: QuotaCode }

function client(token?: string): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
  })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The caller must be a signed-in, active admin, owner or staff member; staff
 * also need the Orders switch on for the store they are asking about.
 */
export async function checkStaff(authorization: string | null, locationId: string | null): Promise<StaffCheck> {
  const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!token) return { ok: false, status: 401 }
  const supabase = client(token)
  if (!supabase) return { ok: false, status: 401 }
  const { data: userData, error: userError } = await supabase.auth.getUser(token)
  if (userError || !userData.user) return { ok: false, status: 401 }
  const { data: profile, error } = await supabase.from('profiles').select('role,is_active,location_id').eq('id', userData.user.id).maybeSingle()
  if (error || !profile || profile.is_active !== true || !BACKOFFICE_ROLES.includes(profile.role)) return { ok: false, status: 403 }
  if (profile.role === 'staff') {
    const store = locationId && UUID.test(locationId) ? locationId : profile.location_id
    if (!store) return { ok: false, status: 403 }
    const { data: access } = await supabase.from('staff_module_access').select('enabled').eq('location_id', store).eq('module_key', 'orders').maybeSingle()
    if (access?.enabled !== true) return { ok: false, status: 403 }
  }
  return { ok: true, userId: userData.user.id }
}

export async function reserveStaffQuestion(userId: string): Promise<StaffQuota> {
  const secret = process.env.ASK_GUIDE_SECRET?.trim()
  const supabase = client()
  if (!secret || !supabase) return { ok: false, code: 'unavailable' }
  const user = createHash('sha256').update(`${secret}:staff:${userId}`).digest('hex').slice(0, 32)
  const { data, error } = await supabase.rpc('reserve_staff_ask_request', { p_secret: secret, p_user: user })
  if (error) {
    console.error('Staff ask quota check failed:', error.code ?? error.message)
    return { ok: false, code: 'unavailable' }
  }
  if (data === 'ok') return { ok: true }
  if (data === 'visitor_minute' || data === 'visitor_day' || data === 'busy') return { ok: false, code: data }
  console.error('Staff ask quota refused the server:', data)
  return { ok: false, code: 'unavailable' }
}
