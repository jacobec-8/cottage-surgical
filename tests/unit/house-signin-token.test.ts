import assert from 'node:assert/strict'
import test from 'node:test'
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload } from 'jose'
import { houseSigninConfig } from '../../src/lib/houseSignin/config.ts'
import { verifyIdToken } from '../../src/lib/houseSignin/idToken.ts'
import { exchangeCode } from '../../src/lib/houseSignin/tokenExchange.ts'

const config = houseSigninConfig({})!
const NONCE = 'nonce-for-this-attempt'
const KID = 'pool-key-1'

// The pool's signing key and its published key set, made fresh for this run.
const pool = await generateKeyPair('RS256')
const stranger = await generateKeyPair('RS256')
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pool.publicKey)), kid: KID, alg: 'RS256', use: 'sig' }] })

const goodClaims: JWTPayload = {
  iss: config.issuer,
  aud: config.clientId,
  sub: 'pool-person-1',
  token_use: 'id',
  nonce: NONCE,
  email: 'Owner@Example.com',
  email_verified: true,
}

async function idToken(claims: JWTPayload, options: { key?: CryptoKey; expires?: string | number } = {}): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: KID })
    .setIssuedAt()
    .setExpirationTime(options.expires ?? '1h')
    .sign(options.key ?? pool.privateKey)
}

const check = (token: string) => verifyIdToken(token, { issuer: config.issuer, clientId: config.clientId, nonce: NONCE, keys })

test('a good ID token yields the email and subject', async () => {
  assert.deepEqual(await check(await idToken(goodClaims)), { ok: true, identity: { email: 'Owner@Example.com', sub: 'pool-person-1' } })
})

test('wrong issuer is refused', async () => {
  const result = await check(await idToken({ ...goodClaims, iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_OTHERPOOL' }))
  assert.deepEqual(result, { ok: false, code: 'failed', reason: 'id token refused: ERR_JWT_CLAIM_VALIDATION_FAILED (iss)' })
})

test('wrong audience (another app of the same pool) is refused', async () => {
  const result = await check(await idToken({ ...goodClaims, aud: 'some-other-client' }))
  assert.deepEqual(result, { ok: false, code: 'failed', reason: 'id token refused: ERR_JWT_CLAIM_VALIDATION_FAILED (aud)' })
})

test('an expired token is refused', async () => {
  const past = Math.floor(Date.now() / 1000) - 60
  const result = await check(await idToken(goodClaims, { expires: past }))
  assert.deepEqual(result, { ok: false, code: 'failed', reason: 'id token refused: ERR_JWT_EXPIRED (exp)' })
  // The same token an hour from now: expiry is judged against the clock given.
  const fresh = await idToken(goodClaims)
  const later = await verifyIdToken(fresh, { issuer: config.issuer, clientId: config.clientId, nonce: NONCE, keys, now: new Date(Date.now() + 2 * 3600_000) })
  assert.equal(later.ok, false)
})

test('a token with no expiry is refused', async () => {
  const token = await new SignJWT(goodClaims).setProtectedHeader({ alg: 'RS256', kid: KID }).sign(pool.privateKey)
  const result = await check(token)
  assert.deepEqual(result, { ok: false, code: 'failed', reason: 'id token refused: ERR_JWT_CLAIM_VALIDATION_FAILED (exp)' })
})

test('a nonce from another attempt, or none, is refused', async () => {
  for (const nonce of ['nonce-from-another-attempt', undefined, 42]) {
    const result = await check(await idToken({ ...goodClaims, nonce }))
    assert.deepEqual(result, { ok: false, code: 'failed', reason: 'id token refused: nonce does not match this attempt' })
  }
})

test('an unverified email is refused: only the boolean true counts', async () => {
  for (const email_verified of [false, 'true', 'false', 1, undefined]) {
    const result = await check(await idToken({ ...goodClaims, email_verified }))
    assert.deepEqual(result, { ok: false, code: 'unverified', reason: 'email not verified by the pool' })
  }
})

test('a token signed by anyone but the pool is refused', async () => {
  const forged = await check(await idToken(goodClaims, { key: stranger.privateKey }))
  assert.deepEqual(forged, { ok: false, code: 'failed', reason: 'id token refused: ERR_JWS_SIGNATURE_VERIFICATION_FAILED' })

  const [header, payload, signature] = (await idToken(goodClaims)).split('.')
  const tampered = Buffer.from(JSON.stringify({ ...goodClaims, email: 'someone-else@example.com', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')
  assert.equal((await check(`${header}.${tampered}.${signature}`)).ok, false)
  assert.equal((await check(`${header}.${payload}.${signature.slice(0, -4)}AAAA`)).ok, false)
})

test('only RS256 is accepted: unsigned and shared-secret tokens are refused', async () => {
  const body = Buffer.from(JSON.stringify({ ...goodClaims, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')
  const unsigned = `${Buffer.from(JSON.stringify({ alg: 'none', kid: KID })).toString('base64url')}.${body}.`
  assert.equal((await check(unsigned)).ok, false)
  const shared = await new SignJWT(goodClaims).setProtectedHeader({ alg: 'HS256', kid: KID }).setExpirationTime('1h').sign(new TextEncoder().encode('x'.repeat(32)))
  assert.deepEqual(await check(shared), { ok: false, code: 'failed', reason: 'id token refused: ERR_JOSE_ALG_NOT_ALLOWED' })
  assert.equal((await check('not-a-token')).ok, false)
})

test('an access token is not an ID token, and an ID token needs an email and subject', async () => {
  assert.deepEqual(await check(await idToken({ ...goodClaims, token_use: 'access' })), { ok: false, code: 'failed', reason: 'id token refused: not an id token' })
  assert.deepEqual(await check(await idToken({ ...goodClaims, email: '  ' })), { ok: false, code: 'failed', reason: 'id token refused: no email' })
  assert.equal((await check(await idToken({ ...goodClaims, sub: undefined }))).ok, false)
})

// ── Redeeming the code ───────────────────────────────────────────────────

type Call = { url: string; init: RequestInit }
function fakeFetch(respond: () => Response | Promise<Response>): { calls: Call[]; fetchImpl: typeof fetch } {
  const calls: Call[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return respond()
  }) as typeof fetch
  return { calls, fetchImpl }
}

const exchangeInput = { config, code: 'one-time-code', redirectUri: 'http://localhost:5173/auth/house/callback', verifier: 'pkce-verifier' }

test('the code is redeemed with the PKCE verifier and no client secret', async () => {
  const { calls, fetchImpl } = fakeFetch(() => Response.json({ id_token: 'the.id.token', access_token: 'a', token_type: 'Bearer' }))
  assert.deepEqual(await exchangeCode({ ...exchangeInput, fetchImpl }), { ok: true, idToken: 'the.id.token' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://eightmind-signin.auth.us-east-1.amazoncognito.com/oauth2/token')
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(Object.fromEntries(calls[0].init.body as URLSearchParams), {
    grant_type: 'authorization_code',
    client_id: config.clientId,
    code: 'one-time-code',
    redirect_uri: 'http://localhost:5173/auth/house/callback',
    code_verifier: 'pkce-verifier',
  })
  assert.equal(new Headers(calls[0].init.headers).has('authorization'), false)
})

test('a refused, empty or unreachable token endpoint fails with a reason that quotes nothing secret', async () => {
  const refused = await exchangeCode({ ...exchangeInput, fetchImpl: fakeFetch(() => Response.json({ error: 'invalid_grant', error_description: 'code one-time-code was used' }, { status: 400 })).fetchImpl })
  assert.deepEqual(refused, { ok: false, reason: 'token endpoint answered 400 invalid_grant' })

  const odd = await exchangeCode({ ...exchangeInput, fetchImpl: fakeFetch(() => Response.json({ error: 'Leaked one-time-code!' }, { status: 500 })).fetchImpl })
  assert.deepEqual(odd, { ok: false, reason: 'token endpoint answered 500' })

  const empty = await exchangeCode({ ...exchangeInput, fetchImpl: fakeFetch(() => Response.json({ access_token: 'a' })).fetchImpl })
  assert.deepEqual(empty, { ok: false, reason: 'token endpoint sent no id token' })

  const html = await exchangeCode({ ...exchangeInput, fetchImpl: fakeFetch(() => new Response('<html>', { status: 200 })).fetchImpl })
  assert.deepEqual(html, { ok: false, reason: 'token endpoint sent no id token' })

  const down = await exchangeCode({ ...exchangeInput, fetchImpl: fakeFetch(() => { throw new TypeError('fetch failed for one-time-code') }).fetchImpl })
  assert.deepEqual(down, { ok: false, reason: 'token endpoint unreachable: TypeError' })
})
