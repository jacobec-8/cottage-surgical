// Which existing Cottage login a proven email belongs to. Nobody is ever
// created here: single sign-on only opens a login that already exists and is
// active staff by the app's own table (profiles).
import type { SupabaseClient } from '@supabase/supabase-js'
import { STAFF_APP_ROLES } from '../roles.ts'
import { isLoginEmail } from '../staffLogin.ts'

export type ActiveStaff = { userId: string; email: string }

export type StaffMatch =
  | { ok: true; staff: ActiveStaff }
  | { ok: false; code: 'no_staff' | 'failed'; reason: string }

export type SignInToken = { ok: true; tokenHash: string } | { ok: false; reason: string }

type ProfileRow = { id: string; email: string; role: string; is_active: boolean }

/**
 * The email as Supabase stores a login (trimmed, lowercase), or null when it
 * cannot be one: not an email, or one of our internal username aliases, which
 * no pool can prove anyone owns.
 */
export function loginEmail(email: string): string | null {
  const login = email.trim().toLowerCase()
  return isLoginEmail(login) ? login : null
}

/** The same rule the staff layout applies after a password sign-in. */
export function isActiveStaff(profile: { role: string; is_active: boolean }): boolean {
  return profile.is_active === true && STAFF_APP_ROLES.includes(profile.role)
}

// A login may edit its own profile row, email included, so profiles.email only
// narrows the search. The address a login really signs in with is its auth
// user's, which is unique; that is what decides. The cap bounds the work.
const MAX_PROFILES = 10

/** Why nobody qualified, for the log. */
function notStaffReason(rows: readonly ProfileRow[]): string {
  if (rows.length === 0) return 'no profile has that email'
  if (rows.length > 1) return 'no active staff profile has that email'
  return rows[0].is_active ? `role ${rows[0].role} is not staff` : 'login is turned off'
}

/**
 * The one active staff login that signs in with this address. Read-only.
 * Anything short of exactly one such login is a refusal.
 */
export async function findActiveStaff(admin: SupabaseClient, email: string): Promise<StaffMatch> {
  const { data, error } = await admin.from('profiles').select('id,email,role,is_active').eq('email', email).limit(MAX_PROFILES)
  if (error) return { ok: false, code: 'failed', reason: `profile lookup failed: ${error.code ?? 'error'}` }

  const rows = (data ?? []) as ProfileRow[]
  if (rows.length >= MAX_PROFILES) return { ok: false, code: 'no_staff', reason: 'too many profiles have that email' }
  const candidates = rows.filter(isActiveStaff)
  if (candidates.length === 0) return { ok: false, code: 'no_staff', reason: notStaffReason(rows) }

  const logins = await Promise.all(candidates.map((profile) => admin.auth.admin.getUserById(profile.id)))
  const failed = logins.find((login) => login.error)
  if (failed?.error) {
    return { ok: false, code: 'failed', reason: `login lookup failed: ${failed.error.code ?? failed.error.status ?? 'error'}` }
  }
  const matches = candidates.filter((profile, index) => {
    const user = logins[index].data?.user
    return user?.id === profile.id && user.email?.toLowerCase() === email
  })
  if (matches.length !== 1) {
    const reason = matches.length === 0 ? 'the login does not sign in with that email' : 'more than one login signs in with that email'
    return { ok: false, code: 'no_staff', reason }
  }
  return { ok: true, staff: { userId: matches[0].id, email } }
}

/**
 * A single-use sign-in token for that login. Type `recovery` on purpose:
 * for an email with no login it answers "not found", whereas `magiclink`
 * would try to create one. Nothing is emailed by either.
 */
export async function signInTokenFor(admin: SupabaseClient, staff: ActiveStaff): Promise<SignInToken> {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: staff.email })
  if (error) return { ok: false, reason: `sign-in token refused: ${error.code ?? error.status ?? 'error'}` }
  if (data?.user?.id !== staff.userId) return { ok: false, reason: 'sign-in token was for a different login' }
  if (data.properties?.verification_type !== 'recovery' || !data.properties.hashed_token) {
    return { ok: false, reason: 'sign-in token was not the kind asked for' }
  }
  return { ok: true, tokenHash: data.properties.hashed_token }
}
