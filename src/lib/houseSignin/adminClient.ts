import 'server-only'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * The only place the service-role key is read. It bypasses every database
 * rule, so it stays on the server (no NEXT_PUBLIC_ name, server-only module)
 * and is used for exactly two things: reading one profile by email and
 * minting one sign-in token for the login that profile belongs to.
 */
export function createAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) return null
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
