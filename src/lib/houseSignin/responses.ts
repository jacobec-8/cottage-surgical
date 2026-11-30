// The only answers the two single sign-on routes give. Every redirect inside
// the app is a fixed path (no address from the request is ever followed), and
// nothing here is cacheable.
import { AFTER_SIGNIN_PATH, LOGIN_PATH } from './config.ts'
import { NOT_AVAILABLE_TEXT, type HouseMessageCode } from './messages.ts'

const NO_STORE = { 'cache-control': 'no-store' }

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { ...NO_STORE, location } })
}

/** The feature is off: say so and do nothing else. */
export function notAvailable(): Response {
  return new Response(NOT_AVAILABLE_TEXT, {
    status: 404,
    headers: { ...NO_STORE, 'content-type': 'text/plain; charset=utf-8' },
  })
}

/** Back to the sign-in page with a message code. */
export function backToLogin(code: HouseMessageCode): Response {
  return redirect(`${LOGIN_PATH}?sso=${code}`)
}

/** Where the password sign-in goes. */
export function intoBackOffice(): Response {
  return redirect(AFTER_SIGNIN_PATH)
}

/** Out to the pool's sign-in page (an address built from config, never from the request). */
export function toPool(location: string): Response {
  return redirect(location)
}

/** One server log line. Reasons are fixed phrases and error codes: no tokens, codes, hashes or keys. */
export function logRefusal(step: 'start' | 'callback', reason: string): void {
  console.error(`single sign-on ${step} refused: ${reason}`)
}
