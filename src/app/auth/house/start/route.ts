import { cookies } from 'next/headers'
import type { NextRequest } from 'next/server'
import { requestOrigin } from '../../../../lib/houseSignin/config'
import { FLOW_COOKIE, flowCookieOptions } from '../../../../lib/houseSignin/flow'
import { backToLogin, logRefusal, notAvailable, toPool } from '../../../../lib/houseSignin/responses'
import { startSignin } from '../../../../lib/houseSignin/steps'

export const dynamic = 'force-dynamic'

/** Single sign-on, step 1: remember this attempt in a short-lived cookie and go to the pool's sign-in page. */
export async function GET(request: NextRequest) {
  const origin = requestOrigin(request.headers, request.nextUrl.origin)
  const step = startSignin(process.env, origin)
  if (step.kind === 'not_available') return notAvailable()
  if (step.kind === 'refused') {
    logRefusal('start', step.reason)
    return backToLogin(step.code)
  }

  const cookieStore = await cookies()
  cookieStore.set(FLOW_COOKIE, step.flowCookie, flowCookieOptions(origin.startsWith('https://')))
  return toPool(step.location)
}
