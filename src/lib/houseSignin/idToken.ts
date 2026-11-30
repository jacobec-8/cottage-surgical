// Checks the pool's ID token: RS256 signature against the pool's published
// keys, issuer, audience (our client id), expiry, that it is an ID token, that
// it answers this attempt (nonce), and that the pool has verified the email.
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { sameSecret } from './flow.ts'

export type HouseIdentity = { email: string; sub: string }

export type IdTokenResult =
  | { ok: true; identity: HouseIdentity }
  | { ok: false; code: 'failed' | 'unverified'; reason: string }

export type IdTokenCheck = {
  issuer: string
  clientId: string
  nonce: string
  /** The pool's public keys (remote in production, a local set in tests). */
  keys: JWTVerifyGetKey
  /** The time to judge expiry against; now when omitted. */
  now?: Date
}

const JWKS_TIMEOUT_MS = 5_000
const remoteKeySets = new Map<string, JWTVerifyGetKey>()

/** The pool's published keys, fetched once per server instance and refreshed by jose as they rotate. */
export function poolKeys(jwksUrl: string): JWTVerifyGetKey {
  const known = remoteKeySets.get(jwksUrl)
  if (known) return known
  const keys = createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: JWKS_TIMEOUT_MS })
  remoteKeySets.set(jwksUrl, keys)
  return keys
}

/** A reason safe to log: jose's error code and the claim it refused, never the token. */
function refusal(error: unknown): string {
  const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'unexpected error'
  const claim = typeof (error as { claim?: unknown })?.claim === 'string' ? ` (${(error as { claim: string }).claim})` : ''
  return `${code}${claim}`
}

export async function verifyIdToken(token: string, check: IdTokenCheck): Promise<IdTokenResult> {
  let payload: Record<string, unknown>
  try {
    const verified = await jwtVerify(token, check.keys, {
      algorithms: ['RS256'],
      issuer: check.issuer,
      audience: check.clientId,
      requiredClaims: ['exp', 'iss', 'aud', 'sub'],
      currentDate: check.now,
    })
    payload = verified.payload
  } catch (error) {
    return { ok: false, code: 'failed', reason: `id token refused: ${refusal(error)}` }
  }

  if (payload.token_use !== 'id') return { ok: false, code: 'failed', reason: 'id token refused: not an id token' }
  if (typeof payload.nonce !== 'string' || !sameSecret(payload.nonce, check.nonce)) {
    return { ok: false, code: 'failed', reason: 'id token refused: nonce does not match this attempt' }
  }
  if (typeof payload.sub !== 'string' || !payload.sub) return { ok: false, code: 'failed', reason: 'id token refused: no subject' }
  // Strictly the boolean: an unverified address proves nothing about who owns it.
  if (payload.email_verified !== true) return { ok: false, code: 'unverified', reason: 'email not verified by the pool' }
  if (typeof payload.email !== 'string' || !payload.email.trim()) {
    return { ok: false, code: 'failed', reason: 'id token refused: no email' }
  }
  return { ok: true, identity: { email: payload.email, sub: payload.sub } }
}
