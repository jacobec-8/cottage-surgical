import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { codeChallenge, encodeFlow, newFlow } from '../../src/lib/houseSignin/flow.ts'
import { HOUSE_MESSAGES, houseSigninMessage } from '../../src/lib/houseSignin/messages.ts'
import { backToLogin, intoBackOffice, notAvailable } from '../../src/lib/houseSignin/responses.ts'
import { finishSignin, startSignin, type FinishDeps, type FinishInput } from '../../src/lib/houseSignin/steps.ts'

const KEYED = {
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-anon-placeholder',
}
const KEYLESS = { ...KEYED, SUPABASE_SERVICE_ROLE_KEY: undefined }
const ORIGIN = 'https://www.cottagesurgical.com'
const flow = newFlow()
const staff = { userId: 'user-1', email: 'owner@example.com' }

/** Every outside step answers "yes" unless overridden; each call is recorded. */
function deps(over: Partial<FinishDeps<string>> = {}) {
  const calls: Array<[string, ...unknown[]]> = []
  const all: FinishDeps<string> = {
    exchange: async () => ({ ok: true, idToken: 'id.token.value' }),
    verify: async () => ({ ok: true, identity: { email: ' Owner@Example.com ', sub: 'pool-person-1' } }),
    findStaff: async () => ({ ok: true, staff }),
    signInToken: async () => ({ ok: true, tokenHash: 'hashed-token-value' }),
    startSession: async () => ({ ok: true, session: 'session-cookies' }),
    ...over,
  }
  const recorded = Object.fromEntries(
    Object.entries(all).map(([name, run]) => [
      name,
      (...args: unknown[]) => {
        calls.push([name, ...args])
        return (run as (...a: unknown[]) => unknown)(...args)
      },
    ]),
  ) as unknown as FinishDeps<string>
  return { calls, deps: recorded, names: () => calls.map(([name]) => name) }
}

const returned = (over: Partial<FinishInput> = {}): FinishInput => ({
  env: KEYED,
  origin: ORIGIN,
  query: { code: 'one-time-code', state: flow.state, error: null },
  flowCookie: encodeFlow(flow),
  ...over,
})

// ── Feature off without the key ──────────────────────────────────────────

test('without the service-role key both steps answer "not available" and do nothing', async () => {
  assert.deepEqual(startSignin(KEYLESS, ORIGIN), { kind: 'not_available' })
  assert.deepEqual(startSignin({}, ORIGIN), { kind: 'not_available' })

  const d = deps()
  assert.deepEqual(await finishSignin(returned({ env: KEYLESS }), d.deps), { kind: 'not_available' })
  assert.deepEqual(d.calls, [])

  const answer = notAvailable()
  assert.equal(answer.status, 404)
  assert.equal(await answer.text(), 'Single sign-on is not available.')
  assert.equal(answer.headers.get('location'), null)
  assert.equal(answer.headers.get('set-cookie'), null)
})

// ── Start ────────────────────────────────────────────────────────────────

test('start sends the person to the pool with this attempt, and remembers it in the cookie', () => {
  const step = startSignin(KEYED, ORIGIN, flow)
  assert.equal(step.kind, 'go')
  if (step.kind !== 'go') return
  assert.equal(step.flowCookie, encodeFlow(flow))
  const url = new URL(step.location)
  assert.equal(url.origin, 'https://eightmind-signin.auth.us-east-1.amazoncognito.com')
  assert.equal(url.searchParams.get('state'), flow.state)
  assert.equal(url.searchParams.get('nonce'), flow.nonce)
  assert.equal(url.searchParams.get('code_challenge'), codeChallenge(flow.verifier))
  assert.equal(url.searchParams.get('redirect_uri'), `${ORIGIN}/auth/house/callback`)
})

test('start makes a fresh attempt each time', () => {
  const a = startSignin(KEYED, ORIGIN)
  const b = startSignin(KEYED, ORIGIN)
  assert.ok(a.kind === 'go' && b.kind === 'go' && a.flowCookie !== b.flowCookie)
})

test('start refuses an origin that is not a registered return address', () => {
  for (const origin of ['https://evil.example', 'https://cottagesurgical.com', 'http://127.0.0.1:5173']) {
    assert.deepEqual(startSignin(KEYED, origin), { kind: 'refused', code: 'wrong_address', reason: 'origin is not a registered return address' })
  }
})

// ── Finish ───────────────────────────────────────────────────────────────

test('a proven active staff member gets a session, each step fed from the one before', async () => {
  const d = deps()
  assert.deepEqual(await finishSignin(returned(), d.deps), { kind: 'signed_in', session: 'session-cookies' })
  assert.deepEqual(d.names(), ['exchange', 'verify', 'findStaff', 'signInToken', 'startSession'])
  const [exchange, verify, findStaff, signInToken, startSession] = d.calls
  assert.deepEqual((exchange[1] as Record<string, unknown>).code, 'one-time-code')
  assert.deepEqual((exchange[1] as Record<string, unknown>).verifier, flow.verifier)
  assert.deepEqual((exchange[1] as Record<string, unknown>).redirectUri, `${ORIGIN}/auth/house/callback`)
  assert.equal(verify[1], 'id.token.value')
  assert.equal((verify[2] as { nonce: string }).nonce, flow.nonce)
  assert.deepEqual(findStaff.slice(1), ['owner@example.com'])
  assert.deepEqual(signInToken.slice(1), [staff])
  assert.deepEqual(startSession.slice(1), ['hashed-token-value', staff])
})

test('a return on an unregistered origin is refused before anything is redeemed', async () => {
  const d = deps()
  const step = await finishSignin(returned({ origin: 'https://evil.example' }), d.deps)
  assert.deepEqual(step, { kind: 'refused', code: 'wrong_address', reason: 'origin is not a registered return address' })
  assert.deepEqual(d.calls, [])
})

test('a return without the attempt cookie, or with another state, is refused before anything is redeemed', async () => {
  const other = newFlow()
  const cases: Array<[Partial<FinishInput>, string]> = [
    [{ flowCookie: undefined }, 'no attempt cookie'],
    [{ flowCookie: 'garbage' }, 'no attempt cookie'],
    [{ query: { code: 'one-time-code', state: other.state, error: null } }, 'state does not match the attempt cookie'],
    [{ query: { code: 'one-time-code', state: null, error: null } }, 'state does not match the attempt cookie'],
    [{ query: { code: 'one-time-code', state: '', error: null } }, 'state does not match the attempt cookie'],
    [{ flowCookie: encodeFlow(other) }, 'state does not match the attempt cookie'],
  ]
  for (const [over, reason] of cases) {
    const d = deps()
    assert.deepEqual(await finishSignin(returned(over), d.deps), { kind: 'refused', code: 'expired', reason })
    assert.deepEqual(d.calls, [])
  }
})

test('the pool saying no (cancelled, denied) is told plainly, only after the state checks out', async () => {
  const d = deps()
  const denied = await finishSignin(returned({ query: { code: null, state: flow.state, error: 'access_denied' } }), d.deps)
  assert.deepEqual(denied, { kind: 'refused', code: 'cancelled', reason: 'pool answered access_denied' })
  const odd = await finishSignin(returned({ query: { code: null, state: flow.state, error: '<script>alert(1)</script>' } }), d.deps)
  assert.deepEqual(odd, { kind: 'refused', code: 'cancelled', reason: 'pool answered an error' })
  const forged = await finishSignin(returned({ query: { code: null, state: 'not-ours', error: 'access_denied' } }), d.deps)
  assert.equal(forged.kind === 'refused' && forged.code, 'expired')
  assert.deepEqual(d.calls, [])
})

test('a missing or absurd code is refused', async () => {
  for (const code of [null, '', 'x'.repeat(2049)]) {
    const d = deps()
    assert.deepEqual(await finishSignin(returned({ query: { code, state: flow.state, error: null } }), d.deps), { kind: 'refused', code: 'failed', reason: 'no usable code in the return' })
    assert.deepEqual(d.calls, [])
  }
})

test('each failing step stops the sign-in there, with its own message', async () => {
  const cases: Array<[Partial<FinishDeps<string>>, string, string, string[]]> = [
    [{ exchange: async () => ({ ok: false, reason: 'token endpoint answered 400 invalid_grant' }) }, 'failed', 'token endpoint answered 400 invalid_grant', ['exchange']],
    [{ verify: async () => ({ ok: false, code: 'failed', reason: 'id token refused: ERR_JWT_EXPIRED (exp)' }) }, 'failed', 'id token refused: ERR_JWT_EXPIRED (exp)', ['exchange', 'verify']],
    [{ verify: async () => ({ ok: false, code: 'unverified', reason: 'email not verified by the pool' }) }, 'unverified', 'email not verified by the pool', ['exchange', 'verify']],
    [{ findStaff: async () => ({ ok: false, code: 'failed', reason: 'profile lookup failed: PGRST301' }) }, 'failed', 'profile lookup failed: PGRST301', ['exchange', 'verify', 'findStaff']],
    [{ signInToken: async () => ({ ok: false, reason: 'sign-in token refused: user_not_found' }) }, 'session', 'sign-in token refused: user_not_found', ['exchange', 'verify', 'findStaff', 'signInToken']],
    [{ startSession: async () => ({ ok: false, reason: 'session refused: otp_expired' }) }, 'session', 'session refused: otp_expired', ['exchange', 'verify', 'findStaff', 'signInToken', 'startSession']],
  ]
  for (const [over, code, reason, reached] of cases) {
    const d = deps(over)
    assert.deepEqual(await finishSignin(returned(), d.deps), { kind: 'refused', code, reason })
    assert.deepEqual(d.names(), reached)
  }
})

test('no such staff: a clear message, and no token or session is ever asked for', async () => {
  const d = deps({ findStaff: async () => ({ ok: false, code: 'no_staff', reason: 'no profile has that email' }) })
  assert.deepEqual(await finishSignin(returned(), d.deps), { kind: 'refused', code: 'no_staff', reason: 'no profile has that email' })
  assert.deepEqual(d.names(), ['exchange', 'verify', 'findStaff'])
  assert.match(HOUSE_MESSAGES.no_staff, /No active staff login uses your single sign-on email address/)
})

test('an internal username alias proven by the pool is not looked up at all', async () => {
  const d = deps({ verify: async () => ({ ok: true, identity: { email: 'cottage-admin@staff-login.cottagesurgical.invalid', sub: 's' } }) })
  assert.deepEqual(await finishSignin(returned(), d.deps), { kind: 'refused', code: 'no_staff', reason: 'the proven email cannot be a staff login' })
  assert.deepEqual(d.names(), ['exchange', 'verify'])
})

test('no refusal reason quotes the code, state, verifier, ID token or sign-in token', async () => {
  const secrets = ['one-time-code', flow.state, flow.nonce, flow.verifier, 'id.token.value', 'hashed-token-value']
  const failing: Array<Partial<FinishDeps<string>>> = [
    { exchange: async () => ({ ok: false, reason: 'token endpoint answered 400 invalid_grant' }) },
    { findStaff: async () => ({ ok: false, code: 'no_staff', reason: 'no profile has that email' }) },
    { startSession: async () => ({ ok: false, reason: 'session refused: otp_expired' }) },
  ]
  const steps = [
    await finishSignin(returned({ flowCookie: undefined }), deps().deps),
    await finishSignin(returned({ query: { code: 'one-time-code', state: 'wrong', error: null } }), deps().deps),
    ...(await Promise.all(failing.map((over) => finishSignin(returned(), deps(over).deps)))),
  ]
  for (const step of steps) {
    assert.equal(step.kind, 'refused')
    for (const secret of secrets) assert.equal(JSON.stringify(step).includes(secret), false)
  }
})

// ── Where the browser is sent, and what it is told ───────────────────────

test('redirects inside the app are fixed paths: the back office or the sign-in page with a code', () => {
  const home = intoBackOffice()
  assert.equal(home.status, 302)
  assert.equal(home.headers.get('location'), '/admin')
  assert.equal(home.headers.get('cache-control'), 'no-store')
  const back = backToLogin('no_staff')
  assert.equal(back.status, 302)
  assert.equal(back.headers.get('location'), '/admin-login?sso=no_staff')
})

test('the sign-in page shows only our own messages, never text from the address bar', () => {
  for (const code of Object.keys(HOUSE_MESSAGES)) assert.ok(houseSigninMessage(code).length > 20, code)
  for (const junk of ['<b>hello</b>', 'toString', '__proto__', '', undefined, null, ['no_staff'], 7]) {
    assert.equal(houseSigninMessage(junk), '')
  }
})

// ── The service-role key stays on the server ─────────────────────────────

const SRC = join(import.meta.dirname, '../../src')
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

test('the service-role key is read in one server-only module and never given a public name', () => {
  const all = sources(SRC).map((path) => ({ file: relative(SRC, path), text: readFileSync(path, 'utf8') }))
  const mentions = all.filter(({ text }) => text.includes('SERVICE_ROLE')).map(({ file }) => file).sort()
  assert.deepEqual(mentions, ['lib/houseSignin/adminClient.ts', 'lib/houseSignin/config.ts'])
  for (const { text } of all) assert.equal(/NEXT_PUBLIC_[A-Z_]*SERVICE_ROLE/.test(text), false)

  const read = (file: string) => all.find((source) => source.file === file)!.text
  assert.match(read('lib/houseSignin/adminClient.ts'), /^import 'server-only'/)
  assert.match(read('lib/houseSignin/session.ts'), /^import 'server-only'/)
  // config.ts only asks whether the key exists; it never hands the value on.
  assert.deepEqual(read('lib/houseSignin/config.ts').match(/SUPABASE_SERVICE_ROLE_KEY[^\n]*/g), [
    'SUPABASE_SERVICE_ROLE_KEY, read in adminClient.ts alone.',
    'SUPABASE_SERVICE_ROLE_KEY?.trim() &&',
  ])
})

test('no browser code imports the single sign-on server modules', () => {
  const browser = sources(SRC)
    .map((path) => ({ file: relative(SRC, path), text: readFileSync(path, 'utf8') }))
    .filter(({ text }) => /^'use client'/.test(text) || text.includes("import 'client-only'"))
  assert.ok(browser.some(({ file }) => file === 'screens/Login.tsx'))
  for (const { file, text } of browser) assert.equal(/houseSignin\//.test(text), false, file)
})
