// Single sign-on for staff. A central identity pool proves who the person is;
// Cottage keeps its own Supabase logins, ids and database rules. These are
// public identifiers (a public client with PKCE: there is no client secret).
// The only secret is SUPABASE_SERVICE_ROLE_KEY, read in adminClient.ts alone.

const DEFAULT_ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_8QmX3NdcH'
const DEFAULT_CLIENT_ID = '2a58v8rb37rvcc7f8unt8erpdo'
const DEFAULT_SIGNIN_BASE = 'https://eightmind-signin.auth.us-east-1.amazoncognito.com'

export const HOUSE_SCOPES = 'openid email profile'
/**
 * Ask the pool for its password every time. Without this the pool remembers
 * the person for a while, so after "Log out" here one click on "Single
 * sign-on" lets whoever is at the computer back in as them, with no password.
 * A password sign-in never does that, so single sign-on does not either.
 * Set to null for the silent kind (signed in at the pool means signed in here).
 */
export const HOUSE_PROMPT: 'login' | null = 'login'
export const START_PATH = '/auth/house/start'
export const CALLBACK_PATH = '/auth/house/callback'
export const LOGIN_PATH = '/admin-login'
/** Where the password sign-in goes (screens/Login.tsx); single sign-on goes nowhere else. */
export const AFTER_SIGNIN_PATH = '/admin'

/** The two return addresses registered with the pool. Anything else is refused. */
export const ALLOWED_ORIGINS: readonly string[] = ['https://www.cottagesurgical.com', 'http://localhost:5173']

export type HouseEnv = Record<string, string | undefined>

export type HouseSigninConfig = {
  issuer: string
  clientId: string
  authorizeUrl: string
  tokenUrl: string
  jwksUrl: string
}

const CLIENT_ID = /^[A-Za-z0-9_+-]{1,128}$/

/** An https address with no query, fragment or trailing slash; null when it is anything else. */
function httpsBase(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

/** The pool settings: defaults, each overridable by env. Null when an override is malformed. */
export function houseSigninConfig(env: HouseEnv = process.env): HouseSigninConfig | null {
  const issuer = httpsBase(env.HOUSE_SIGNIN_ISSUER?.trim() || DEFAULT_ISSUER)
  const signinBase = httpsBase(env.HOUSE_SIGNIN_BASE_URL?.trim() || DEFAULT_SIGNIN_BASE)
  const clientId = env.HOUSE_SIGNIN_CLIENT_ID?.trim() || DEFAULT_CLIENT_ID
  if (!issuer || !signinBase || !CLIENT_ID.test(clientId)) return null
  return {
    issuer,
    clientId,
    authorizeUrl: `${signinBase}/oauth2/authorize`,
    tokenUrl: `${signinBase}/oauth2/token`,
    jwksUrl: `${issuer}/.well-known/jwks.json`,
  }
}

/**
 * Single sign-on is on only when the server holds the service-role key (and
 * the Supabase address it belongs to). Without it the button is not shown and
 * both routes answer "not available".
 */
export function isHouseSigninEnabled(env: HouseEnv = process.env): boolean {
  return Boolean(
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() &&
      env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() &&
      houseSigninConfig(env),
  )
}

/** The registered return address for this origin, or null when the origin is not one of ours. */
export function redirectUriFor(origin: string): string | null {
  return ALLOWED_ORIGINS.includes(origin) ? `${origin}${CALLBACK_PATH}` : null
}

const HOST = /^[a-z0-9.-]{1,253}(:\d{1,5})?$/
const firstOf = (value: string | null): string => (value ?? '').split(',')[0].trim().toLowerCase()

/**
 * The address the browser used. A host in front of the app (Vercel) passes it
 * in x-forwarded-proto / x-forwarded-host; without those, the server's own
 * view of the request stands. Whatever comes out is only ever used after
 * redirectUriFor has matched it against ALLOWED_ORIGINS.
 */
export function requestOrigin(headers: { get(name: string): string | null }, serverOrigin: string): string {
  const proto = firstOf(headers.get('x-forwarded-proto'))
  const host = firstOf(headers.get('x-forwarded-host'))
  if ((proto === 'https' || proto === 'http') && HOST.test(host)) return `${proto}://${host}`
  return serverOrigin
}
