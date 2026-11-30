import { cookies } from 'next/headers'
import type { NextRequest } from 'next/server'
import { createAdminClient } from '../../../../lib/houseSignin/adminClient'
import { isHouseSigninEnabled, requestOrigin } from '../../../../lib/houseSignin/config'
import { FLOW_COOKIE, flowCookieOptions } from '../../../../lib/houseSignin/flow'
import { poolKeys, verifyIdToken } from '../../../../lib/houseSignin/idToken'
import { backToLogin, intoBackOffice, logRefusal, notAvailable } from '../../../../lib/houseSignin/responses'
import { startStaffSession, type SessionCookie } from '../../../../lib/houseSignin/session'
import { findActiveStaff, signInTokenFor } from '../../../../lib/houseSignin/staffMatch'
import { finishSignin, type FinishStep } from '../../../../lib/houseSignin/steps'
import { exchangeCode } from '../../../../lib/houseSignin/tokenExchange'

export const dynamic = 'force-dynamic'

/**
 * Single sign-on, step 2: the pool sent the person back. Prove who they are,
 * find their existing active staff login, and start that login's ordinary
 * Supabase session. Nobody is created; any failure returns to the sign-in page.
 */
export async function GET(request: NextRequest) {
  const admin = isHouseSigninEnabled() ? createAdminClient() : null
  if (!admin) return notAvailable()

  const origin = requestOrigin(request.headers, request.nextUrl.origin)
  const cookieStore = await cookies()
  const flowCookie = cookieStore.get(FLOW_COOKIE)?.value
  // The attempt is spent whatever happens next.
  cookieStore.set(FLOW_COOKIE, '', { ...flowCookieOptions(origin.startsWith('https://')), maxAge: 0 })

  const query = request.nextUrl.searchParams
  let step: FinishStep<SessionCookie[]>
  try {
    step = await finishSignin(
      {
        env: process.env,
        origin,
        query: { code: query.get('code'), state: query.get('state'), error: query.get('error') },
        flowCookie,
      },
      {
        exchange: exchangeCode,
        verify: (idToken, { config, nonce }) =>
          verifyIdToken(idToken, { issuer: config.issuer, clientId: config.clientId, nonce, keys: poolKeys(config.jwksUrl) }),
        findStaff: (email) => findActiveStaff(admin, email),
        signInToken: (staff) => signInTokenFor(admin, staff),
        startSession: (tokenHash, staff) => startStaffSession(request.cookies.getAll(), tokenHash, staff),
      },
    )
  } catch (error) {
    // Only the error's kind is logged: a message could quote a request.
    logRefusal('callback', `unexpected ${error instanceof Error ? error.name : 'error'}`)
    return backToLogin('failed')
  }

  if (step.kind === 'not_available') return notAvailable()
  if (step.kind === 'refused') {
    logRefusal('callback', step.reason)
    return backToLogin(step.code)
  }

  step.session.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
  return intoBackOffice()
}
