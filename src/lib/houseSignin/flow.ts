// One single sign-on attempt: a random state (ties the return to this browser),
// a nonce (ties the ID token to this attempt) and a PKCE verifier (only this
// server can redeem the code). They live in one short-lived httpOnly cookie.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { CALLBACK_PATH, HOUSE_PROMPT, HOUSE_SCOPES, type HouseSigninConfig } from './config.ts'

export type Flow = { state: string; nonce: string; verifier: string }

export const FLOW_COOKIE = 'house_signin_flow'
export const FLOW_MAX_AGE_SECONDS = 600

// 32 random bytes as base64url: 43 characters, also a valid PKCE verifier (RFC 7636).
const RANDOM_BYTES = 32
const PART = /^[A-Za-z0-9_-]{43}$/

const randomPart = (): string => randomBytes(RANDOM_BYTES).toString('base64url')

export function newFlow(): Flow {
  return { state: randomPart(), nonce: randomPart(), verifier: randomPart() }
}

/** PKCE S256: base64url(sha256(verifier)). */
export function codeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url')
}

export function encodeFlow(flow: Flow): string {
  return [flow.state, flow.nonce, flow.verifier].join('.')
}

/** The attempt stored in the cookie, or null when the cookie is missing or not ours. */
export function decodeFlow(value: string | undefined | null): Flow | null {
  if (!value) return null
  const parts = value.split('.')
  if (parts.length !== 3 || !parts.every((part) => PART.test(part))) return null
  const [state, nonce, verifier] = parts
  return { state, nonce, verifier }
}

/** Constant-time comparison; hashing first keeps the lengths equal. */
export function sameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest()
  return timingSafeEqual(digest(a), digest(b))
}

export function flowCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: CALLBACK_PATH.slice(0, CALLBACK_PATH.lastIndexOf('/')),
    maxAge: FLOW_MAX_AGE_SECONDS,
  }
}

/** The pool's sign-in page address for this attempt. */
export function authorizeUrl(config: HouseSigninConfig, redirectUri: string, flow: Flow): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: redirectUri,
    scope: HOUSE_SCOPES,
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: codeChallenge(flow.verifier),
    code_challenge_method: 'S256',
    ...(HOUSE_PROMPT ? { prompt: HOUSE_PROMPT } : {}),
  })
  return `${config.authorizeUrl}?${query}`
}
