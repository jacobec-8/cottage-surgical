import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ALLOWED_ORIGINS,
  houseSigninConfig,
  isHouseSigninEnabled,
  redirectUriFor,
  requestOrigin,
} from '../../src/lib/houseSignin/config.ts'
import {
  authorizeUrl,
  codeChallenge,
  decodeFlow,
  encodeFlow,
  flowCookieOptions,
  newFlow,
  sameSecret,
} from '../../src/lib/houseSignin/flow.ts'

const KEYED = {
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-anon-placeholder',
}

test('state, nonce and verifier are three different 256-bit random values', () => {
  const a = newFlow()
  const b = newFlow()
  for (const part of [a.state, a.nonce, a.verifier]) assert.match(part, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(new Set([a.state, a.nonce, a.verifier, b.state, b.nonce, b.verifier]).size, 6)
})

test('the PKCE challenge is S256 of the verifier (RFC 7636 appendix B)', () => {
  assert.equal(codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
})

test('the attempt survives the cookie and nothing else decodes', () => {
  const flow = newFlow()
  assert.deepEqual(decodeFlow(encodeFlow(flow)), flow)
  for (const junk of [undefined, null, '', 'abc', `${flow.state}.${flow.nonce}`, `${flow.state}.${flow.nonce}.short`, `${encodeFlow(flow)}.extra`, `${flow.state}.${flow.nonce}.${'!'.repeat(43)}`]) {
    assert.equal(decodeFlow(junk), null)
  }
})

test('state is compared whole, whatever the lengths', () => {
  const { state } = newFlow()
  assert.equal(sameSecret(state, state), true)
  assert.equal(sameSecret(state, `${state}x`), false)
  assert.equal(sameSecret(state, state.slice(0, -1)), false)
  assert.equal(sameSecret(state, ''), false)
})

test('the attempt cookie is httpOnly, lax, ten minutes, and secure on https', () => {
  assert.deepEqual(flowCookieOptions(true), { httpOnly: true, sameSite: 'lax', secure: true, path: '/auth/house', maxAge: 600 })
  assert.equal(flowCookieOptions(false).secure, false)
})

test('the sign-in address carries the code flow with PKCE, state and nonce, and asks for the password every time', () => {
  const config = houseSigninConfig({})
  assert.ok(config)
  const flow = newFlow()
  const url = new URL(authorizeUrl(config, 'https://www.cottagesurgical.com/auth/house/callback', flow))
  assert.equal(`${url.origin}${url.pathname}`, 'https://eightmind-signin.auth.us-east-1.amazoncognito.com/oauth2/authorize')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    response_type: 'code',
    client_id: '2a58v8rb37rvcc7f8unt8erpdo',
    redirect_uri: 'https://www.cottagesurgical.com/auth/house/callback',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: codeChallenge(flow.verifier),
    code_challenge_method: 'S256',
    prompt: 'login',
  })
  assert.equal(url.search.includes(flow.verifier), false)
})

test('the pool settings default to the registered pool and can be overridden by env', () => {
  assert.deepEqual(houseSigninConfig({}), {
    issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_8QmX3NdcH',
    clientId: '2a58v8rb37rvcc7f8unt8erpdo',
    authorizeUrl: 'https://eightmind-signin.auth.us-east-1.amazoncognito.com/oauth2/authorize',
    tokenUrl: 'https://eightmind-signin.auth.us-east-1.amazoncognito.com/oauth2/token',
    jwksUrl: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_8QmX3NdcH/.well-known/jwks.json',
  })
  assert.deepEqual(
    houseSigninConfig({
      HOUSE_SIGNIN_ISSUER: 'https://issuer.example/pool/',
      HOUSE_SIGNIN_CLIENT_ID: ' other-client ',
      HOUSE_SIGNIN_BASE_URL: 'https://signin.example',
    }),
    {
      issuer: 'https://issuer.example/pool',
      clientId: 'other-client',
      authorizeUrl: 'https://signin.example/oauth2/authorize',
      tokenUrl: 'https://signin.example/oauth2/token',
      jwksUrl: 'https://issuer.example/pool/.well-known/jwks.json',
    },
  )
})

test('a malformed override turns the feature off instead of guessing', () => {
  for (const bad of [
    { HOUSE_SIGNIN_ISSUER: 'http://issuer.example' },
    { HOUSE_SIGNIN_ISSUER: 'not a url' },
    { HOUSE_SIGNIN_BASE_URL: 'https://user:pw@signin.example' },
    { HOUSE_SIGNIN_BASE_URL: 'https://signin.example/?next=x' },
    { HOUSE_SIGNIN_CLIENT_ID: 'has spaces' },
  ]) {
    assert.equal(houseSigninConfig(bad), null)
    assert.equal(isHouseSigninEnabled({ ...KEYED, ...bad }), false)
  }
})

test('single sign-on is off without the service-role key', () => {
  assert.equal(isHouseSigninEnabled(KEYED), true)
  assert.equal(isHouseSigninEnabled({ ...KEYED, SUPABASE_SERVICE_ROLE_KEY: undefined }), false)
  assert.equal(isHouseSigninEnabled({ ...KEYED, SUPABASE_SERVICE_ROLE_KEY: '   ' }), false)
  assert.equal(isHouseSigninEnabled({ ...KEYED, NEXT_PUBLIC_SUPABASE_URL: '' }), false)
  assert.equal(isHouseSigninEnabled({}), false)
})

test('only the two registered origins get a return address', () => {
  assert.deepEqual(ALLOWED_ORIGINS, ['https://www.cottagesurgical.com', 'http://localhost:5173'])
  assert.equal(redirectUriFor('https://www.cottagesurgical.com'), 'https://www.cottagesurgical.com/auth/house/callback')
  assert.equal(redirectUriFor('http://localhost:5173'), 'http://localhost:5173/auth/house/callback')
  for (const origin of [
    'https://cottagesurgical.com',
    'http://www.cottagesurgical.com',
    'https://www.cottagesurgical.com.evil.example',
    'https://evil.example',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'https://cottage-surgical-preview.vercel.app',
    'https://www.cottagesurgical.com/',
    '',
  ]) {
    assert.equal(redirectUriFor(origin), null, origin)
  }
})

test('the request origin comes from the forwarding headers, else from the server', () => {
  const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null })
  const server = 'http://localhost:5173'
  assert.equal(requestOrigin(headers({}), server), server)
  assert.equal(requestOrigin(headers({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'www.cottagesurgical.com' }), server), 'https://www.cottagesurgical.com')
  assert.equal(requestOrigin(headers({ 'x-forwarded-proto': 'https,http', 'x-forwarded-host': 'WWW.CottageSurgical.com, internal' }), server), 'https://www.cottagesurgical.com')
  assert.equal(requestOrigin(headers({ 'x-forwarded-proto': 'http', 'x-forwarded-host': '127.0.0.1:5173' }), server), 'http://127.0.0.1:5173')
  // Nonsense in the headers is ignored, and a spoofed host still has to pass the allow-list.
  assert.equal(requestOrigin(headers({ 'x-forwarded-proto': 'javascript', 'x-forwarded-host': 'x' }), server), server)
  assert.equal(requestOrigin(headers({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'evil.example/@www.cottagesurgical.com' }), server), server)
  assert.equal(redirectUriFor(requestOrigin(headers({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'evil.example' }), server)), null)
})
