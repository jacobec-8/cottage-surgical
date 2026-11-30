// What the sign-in page says when single sign-on does not finish. The page
// receives a short code (/admin-login?sso=<code>), never text from the URL.

export const HOUSE_MESSAGES = {
  wrong_address: 'Single sign-on is not available at this web address.',
  cancelled: 'Single sign-on was cancelled. Try again, or sign in with your password.',
  expired: 'That single sign-on attempt expired. Please try again.',
  failed: 'Single sign-on couldn’t confirm who you are. Try again, or sign in with your password.',
  unverified: 'Your single sign-on email address hasn’t been verified yet. Verify it, then try again.',
  no_staff: 'No active staff login uses your single sign-on email address. Sign in with your username and password, or ask an administrator.',
  session: 'We confirmed who you are but couldn’t start your session. Try again, or sign in with your password.',
} as const

export type HouseMessageCode = keyof typeof HOUSE_MESSAGES

export const NOT_AVAILABLE_TEXT = 'Single sign-on is not available.'

/** The message for a code from the URL; empty for anything we did not put there. */
export function houseSigninMessage(code: unknown): string {
  return typeof code === 'string' && Object.hasOwn(HOUSE_MESSAGES, code) ? HOUSE_MESSAGES[code as HouseMessageCode] : ''
}
