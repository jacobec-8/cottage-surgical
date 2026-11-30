import 'server-only'

import { createServerClient } from '@supabase/ssr'
import type { ActiveStaff } from './staffMatch'
import type { SessionResult } from './steps'

type CookieOptions = Record<string, unknown>
export type SessionCookie = { name: string; value: string; options?: CookieOptions }
type RequestCookie = { name: string; value: string }

/**
 * Trades the single-use token for a Supabase session with the app's ordinary
 * cookie-backed client (the same one src/lib/supabase/proxy.ts refreshes
 * sessions with), and returns the session cookies for the route to set. They
 * are the cookies a password sign-in leaves: same names, same options.
 * The token never reaches the browser.
 */
export async function startStaffSession(
  requestCookies: readonly RequestCookie[],
  tokenHash: string,
  staff: ActiveStaff,
): Promise<SessionResult<SessionCookie[]>> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return { ok: false, reason: 'Supabase is not configured' }

  let written: SessionCookie[] = []
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => [...requestCookies],
      setAll: (cookiesToSet) => {
        written = [...written, ...cookiesToSet]
      },
    },
  })

  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
  if (error) return { ok: false, reason: `session refused: ${error.code ?? error.status ?? 'error'}` }
  if (!data.session || !data.user) return { ok: false, reason: 'session refused: none returned' }
  if (data.user.id !== staff.userId) {
    // Cannot happen with a token minted for this login; end that session rather than leave it open.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined)
    return { ok: false, reason: 'session was for a different login' }
  }
  if (written.length === 0) return { ok: false, reason: 'no session cookies were produced' }
  return { ok: true, session: written }
}
