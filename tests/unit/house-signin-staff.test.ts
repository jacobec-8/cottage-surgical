import assert from 'node:assert/strict'
import test from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { findActiveStaff, isActiveStaff, loginEmail, signInTokenFor } from '../../src/lib/houseSignin/staffMatch.ts'

type Profile = { id: string; email: string; role: string; is_active: boolean }
type AdminSetup = {
  profiles?: Profile[]
  profileError?: { code: string }
  authUsers?: Record<string, { id: string; email: string }>
  userError?: { code: string; status: number }
  link?: { data: unknown; error: unknown }
}

/** A stand-in for the service-role client that records everything asked of it. */
function fakeAdmin(setup: AdminSetup) {
  const calls: string[] = []
  const admin = {
    from(table: string) {
      const query = {
        select(columns: string) {
          calls.push(`from ${table} select ${columns}`)
          return query
        },
        eq(column: string, value: string) {
          calls.push(`eq ${column} ${value}`)
          return query
        },
        async limit(count: number) {
          calls.push(`limit ${count}`)
          if (setup.profileError) return { data: null, error: setup.profileError }
          return { data: (setup.profiles ?? []).slice(0, count), error: null }
        },
      }
      return query
    },
    auth: {
      admin: {
        async getUserById(id: string) {
          calls.push(`getUserById ${id}`)
          if (setup.userError) return { data: { user: null }, error: setup.userError }
          return { data: { user: setup.authUsers?.[id] ?? null }, error: null }
        },
        async generateLink(params: { type: string; email: string }) {
          calls.push(`generateLink ${params.type} ${params.email}`)
          return setup.link ?? { data: { user: null, properties: null }, error: { code: 'unexpected_failure', status: 500 } }
        },
        async createUser() {
          calls.push('createUser')
          throw new Error('single sign-on must never create a login')
        },
        async inviteUserByEmail() {
          calls.push('inviteUserByEmail')
          throw new Error('single sign-on must never invite anyone')
        },
      },
    },
  }
  return { calls, admin: admin as unknown as SupabaseClient }
}

const EMAIL = 'owner@example.com'
const owner: Profile = { id: 'user-1', email: EMAIL, role: 'owner', is_active: true }
const authOwner = { 'user-1': { id: 'user-1', email: EMAIL } }

test('active staff is an active profile with a staff-app role, the rule the staff layout uses', () => {
  for (const role of ['admin', 'owner', 'staff', 'driver']) assert.equal(isActiveStaff({ role, is_active: true }), true, role)
  for (const role of ['admin', 'owner', 'staff', 'driver']) assert.equal(isActiveStaff({ role, is_active: false }), false, role)
  assert.equal(isActiveStaff({ role: 'customer', is_active: true }), false)
  assert.equal(isActiveStaff({ role: '', is_active: true }), false)
  assert.equal(isActiveStaff({ role: 'admin', is_active: 'true' as unknown as boolean }), false)
})

test('a proven email is matched in lowercase, and internal username aliases never match', () => {
  assert.equal(loginEmail('  Owner@Example.COM '), 'owner@example.com')
  assert.equal(loginEmail('cottage-admin@staff-login.cottagesurgical.invalid'), null)
  assert.equal(loginEmail('COTTAGE-ADMIN@STAFF-LOGIN.COTTAGESURGICAL.INVALID'), null)
  assert.equal(loginEmail('not-an-email'), null)
  assert.equal(loginEmail(''), null)
})

test('the one active staff login with that email is found, reading only', async () => {
  const { admin, calls } = fakeAdmin({ profiles: [owner], authUsers: authOwner })
  assert.deepEqual(await findActiveStaff(admin, EMAIL), { ok: true, staff: { userId: 'user-1', email: EMAIL } })
  assert.deepEqual(calls, ['from profiles select id,email,role,is_active', `eq email ${EMAIL}`, 'limit 10', 'getUserById user-1'])
})

test('no such staff: nobody is created, invited or given a token', async () => {
  const { admin, calls } = fakeAdmin({ profiles: [] })
  assert.deepEqual(await findActiveStaff(admin, 'stranger@example.com'), { ok: false, code: 'no_staff', reason: 'no profile has that email' })
  assert.deepEqual(calls, ['from profiles select id,email,role,is_active', 'eq email stranger@example.com', 'limit 10'])
})

test('a login that is turned off, or is not staff, is refused before any login lookup', async () => {
  const off = fakeAdmin({ profiles: [{ ...owner, is_active: false }], authUsers: authOwner })
  assert.deepEqual(await findActiveStaff(off.admin, EMAIL), { ok: false, code: 'no_staff', reason: 'login is turned off' })
  assert.equal(off.calls.some((call) => call.startsWith('getUserById')), false)

  const customer = fakeAdmin({ profiles: [{ ...owner, role: 'customer' }], authUsers: authOwner })
  assert.deepEqual(await findActiveStaff(customer.admin, EMAIL), { ok: false, code: 'no_staff', reason: 'role customer is not staff' })
  assert.equal(customer.calls.some((call) => call.startsWith('getUserById')), false)
})

test('a profile that merely claims the email neither gets in nor locks the real login out', async () => {
  // A login can edit its own profile email. What it signs in with (its auth user) is what counts.
  const copycat: Profile = { id: 'user-2', email: EMAIL, role: 'staff', is_active: true }
  const authBoth = { ...authOwner, 'user-2': { id: 'user-2', email: 'copycat@staff-login.cottagesurgical.invalid' } }
  for (const profiles of [[owner, copycat], [copycat, owner]]) {
    const { admin } = fakeAdmin({ profiles, authUsers: authBoth })
    assert.deepEqual(await findActiveStaff(admin, EMAIL), { ok: true, staff: { userId: 'user-1', email: EMAIL } })
  }
  const alone = fakeAdmin({ profiles: [copycat], authUsers: authBoth })
  assert.deepEqual(await findActiveStaff(alone.admin, EMAIL), { ok: false, code: 'no_staff', reason: 'the login does not sign in with that email' })

  const customers = fakeAdmin({ profiles: [{ ...owner, role: 'customer' }, { ...copycat, is_active: false }], authUsers: authBoth })
  assert.deepEqual(await findActiveStaff(customers.admin, EMAIL), { ok: false, code: 'no_staff', reason: 'no active staff profile has that email' })
  assert.equal(customers.calls.some((call) => call.startsWith('getUserById')), false)
})

test('two logins that both sign in with the email, or a crowd of profiles, is a refusal, never a guess', async () => {
  const twin = fakeAdmin({ profiles: [owner, { ...owner, id: 'user-2' }], authUsers: { ...authOwner, 'user-2': { id: 'user-2', email: EMAIL } } })
  assert.deepEqual(await findActiveStaff(twin.admin, EMAIL), { ok: false, code: 'no_staff', reason: 'more than one login signs in with that email' })

  const crowd = fakeAdmin({ profiles: Array.from({ length: 12 }, (_, i) => ({ ...owner, id: `user-${i + 1}` })), authUsers: authOwner })
  assert.deepEqual(await findActiveStaff(crowd.admin, EMAIL), { ok: false, code: 'no_staff', reason: 'too many profiles have that email' })
  assert.equal(crowd.calls.some((call) => call.startsWith('getUserById')), false)
})

test('the login must really sign in with that email, not just show it on the profile', async () => {
  const alias = fakeAdmin({ profiles: [owner], authUsers: { 'user-1': { id: 'user-1', email: 'owner@staff-login.cottagesurgical.invalid' } } })
  assert.deepEqual(await findActiveStaff(alias.admin, EMAIL), { ok: false, code: 'no_staff', reason: 'the login does not sign in with that email' })

  const gone = fakeAdmin({ profiles: [owner], authUsers: {} })
  assert.deepEqual(await findActiveStaff(gone.admin, EMAIL), { ok: false, code: 'no_staff', reason: 'the login does not sign in with that email' })

  const mixedCase = fakeAdmin({ profiles: [owner], authUsers: { 'user-1': { id: 'user-1', email: 'Owner@Example.com' } } })
  assert.equal((await findActiveStaff(mixedCase.admin, EMAIL)).ok, true)
})

test('a failed lookup is a failure, not "no such staff"', async () => {
  const profiles = fakeAdmin({ profileError: { code: 'PGRST301' } })
  assert.deepEqual(await findActiveStaff(profiles.admin, EMAIL), { ok: false, code: 'failed', reason: 'profile lookup failed: PGRST301' })
  const users = fakeAdmin({ profiles: [owner], userError: { code: 'unexpected_failure', status: 500 } })
  assert.deepEqual(await findActiveStaff(users.admin, EMAIL), { ok: false, code: 'failed', reason: 'login lookup failed: unexpected_failure' })
})

const staff = { userId: 'user-1', email: EMAIL }
const linkFor = (userId: string, type = 'recovery', hashed_token = 'hashed-token-value') => ({
  data: { user: { id: userId, email: EMAIL }, properties: { hashed_token, verification_type: type, action_link: 'x', email_otp: '123456', redirect_to: '' } },
  error: null,
})

test('the sign-in token is asked for as recovery, the kind that cannot create a login', async () => {
  const { admin, calls } = fakeAdmin({ link: linkFor('user-1') })
  assert.deepEqual(await signInTokenFor(admin, staff), { ok: true, tokenHash: 'hashed-token-value' })
  assert.deepEqual(calls, [`generateLink recovery ${EMAIL}`])
})

test('a token for any other login, of any other kind, or none at all is refused', async () => {
  const other = fakeAdmin({ link: linkFor('user-2') })
  assert.deepEqual(await signInTokenFor(other.admin, staff), { ok: false, reason: 'sign-in token was for a different login' })

  // What the auth server answers when it has just made a new login for an unknown email.
  const signup = fakeAdmin({ link: linkFor('user-1', 'signup') })
  assert.deepEqual(await signInTokenFor(signup.admin, staff), { ok: false, reason: 'sign-in token was not the kind asked for' })

  const empty = fakeAdmin({ link: linkFor('user-1', 'recovery', '') })
  assert.deepEqual(await signInTokenFor(empty.admin, staff), { ok: false, reason: 'sign-in token was not the kind asked for' })

  const missing = fakeAdmin({ link: { data: { user: null, properties: null }, error: { code: 'user_not_found', status: 404 } } })
  assert.deepEqual(await signInTokenFor(missing.admin, staff), { ok: false, reason: 'sign-in token refused: user_not_found' })
})

test('no reason ever quotes the token', async () => {
  for (const link of [linkFor('user-2'), linkFor('user-1', 'signup')]) {
    const result = await signInTokenFor(fakeAdmin({ link }).admin, staff)
    assert.equal(JSON.stringify(result).includes('hashed-token-value'), false)
  }
})
