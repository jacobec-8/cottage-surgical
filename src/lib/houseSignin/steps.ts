// The two steps of single sign-on as plain decisions, so every path is
// testable without a server: start (send the person to the pool) and finish
// (the pool sent them back). The routes only carry cookies and responses.
import { houseSigninConfig, isHouseSigninEnabled, redirectUriFor, type HouseEnv, type HouseSigninConfig } from './config.ts'
import { authorizeUrl, decodeFlow, encodeFlow, newFlow, sameSecret, type Flow } from './flow.ts'
import type { ExchangeResult } from './tokenExchange.ts'
import type { IdTokenResult } from './idToken.ts'
import { loginEmail, type ActiveStaff, type SignInToken, type StaffMatch } from './staffMatch.ts'
import type { HouseMessageCode } from './messages.ts'

export type StartStep =
  | { kind: 'not_available' }
  | { kind: 'refused'; code: HouseMessageCode; reason: string }
  | { kind: 'go'; location: string; flowCookie: string }

export type FinishStep<Session> =
  | { kind: 'not_available' }
  | { kind: 'refused'; code: HouseMessageCode; reason: string }
  | { kind: 'signed_in'; session: Session }

export type SessionResult<Session> = { ok: true; session: Session } | { ok: false; reason: string }
// Results are told apart with `ok === false`: this project compiles without
// strict null checks, where a bare `!result.ok` does not narrow the type.

export type FinishInput = {
  env: HouseEnv
  origin: string
  /** The query the pool sent back. */
  query: { code: string | null; state: string | null; error: string | null }
  /** The attempt cookie's value, if the browser still had it. */
  flowCookie: string | undefined
}

export type FinishDeps<Session> = {
  exchange: (input: { config: HouseSigninConfig; code: string; redirectUri: string; verifier: string }) => Promise<ExchangeResult>
  verify: (idToken: string, check: { config: HouseSigninConfig; nonce: string }) => Promise<IdTokenResult>
  findStaff: (email: string) => Promise<StaffMatch>
  signInToken: (staff: ActiveStaff) => Promise<SignInToken>
  startSession: (tokenHash: string, staff: ActiveStaff) => Promise<SessionResult<Session>>
}

const MAX_CODE_LENGTH = 2048
const POOL_ERROR = /^[a-z_]{1,40}$/

const refused = (code: HouseMessageCode, reason: string) => ({ kind: 'refused' as const, code, reason })

/** GET /auth/house/start: where to send the person, and the attempt to remember. */
export function startSignin(env: HouseEnv, origin: string, flow: Flow = newFlow()): StartStep {
  const config = houseSigninConfig(env)
  if (!isHouseSigninEnabled(env) || !config) return { kind: 'not_available' }
  const redirectUri = redirectUriFor(origin)
  if (!redirectUri) return refused('wrong_address', 'origin is not a registered return address')
  return { kind: 'go', location: authorizeUrl(config, redirectUri, flow), flowCookie: encodeFlow(flow) }
}

/** GET /auth/house/callback: who came back, and whether a session may start. */
export async function finishSignin<Session>(input: FinishInput, deps: FinishDeps<Session>): Promise<FinishStep<Session>> {
  const config = houseSigninConfig(input.env)
  if (!isHouseSigninEnabled(input.env) || !config) return { kind: 'not_available' }

  const redirectUri = redirectUriFor(input.origin)
  if (!redirectUri) return refused('wrong_address', 'origin is not a registered return address')

  const flow = decodeFlow(input.flowCookie)
  if (!flow) return refused('expired', 'no attempt cookie')
  const { code, state, error } = input.query
  if (!state || !sameSecret(state, flow.state)) return refused('expired', 'state does not match the attempt cookie')
  if (error) return refused('cancelled', `pool answered ${POOL_ERROR.test(error) ? error : 'an error'}`)
  if (!code || code.length > MAX_CODE_LENGTH) return refused('failed', 'no usable code in the return')

  const exchanged = await deps.exchange({ config, code, redirectUri, verifier: flow.verifier })
  if (exchanged.ok === false) return refused('failed', exchanged.reason)

  const verified = await deps.verify(exchanged.idToken, { config, nonce: flow.nonce })
  if (verified.ok === false) return refused(verified.code, verified.reason)

  const email = loginEmail(verified.identity.email)
  if (!email) return refused('no_staff', 'the proven email cannot be a staff login')

  const match = await deps.findStaff(email)
  if (match.ok === false) return refused(match.code, match.reason)

  const token = await deps.signInToken(match.staff)
  if (token.ok === false) return refused('session', token.reason)

  const started = await deps.startSession(token.tokenHash, match.staff)
  if (started.ok === false) return refused('session', started.reason)
  return { kind: 'signed_in', session: started.session }
}
