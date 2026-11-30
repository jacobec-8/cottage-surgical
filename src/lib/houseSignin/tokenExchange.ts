// Redeems the one-time code at the pool's token endpoint. A public client:
// the PKCE verifier is the proof, there is no client secret.
import type { HouseSigninConfig } from './config.ts'

export type ExchangeResult = { ok: true; idToken: string } | { ok: false; reason: string }

export type ExchangeInput = {
  config: HouseSigninConfig
  code: string
  redirectUri: string
  verifier: string
  fetchImpl?: typeof fetch
}

const TIMEOUT_MS = 10_000
const ERROR_NAME = /^[a-z_]{1,40}$/

/** The pool's short error name (such as invalid_grant) when it sent one; nothing else from the body is kept. */
function poolError(body: unknown): string {
  const name = (body as { error?: unknown } | null)?.error
  return typeof name === 'string' && ERROR_NAME.test(name) ? ` ${name}` : ''
}

export async function exchangeCode(input: ExchangeInput): Promise<ExchangeResult> {
  const { config, code, redirectUri, verifier, fetchImpl = fetch } = input
  let response: Response
  try {
    response = await fetchImpl(config.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: config.clientId,
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, reason: `token endpoint unreachable: ${(error as Error)?.name ?? 'error'}` }
  }

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) return { ok: false, reason: `token endpoint answered ${response.status}${poolError(body)}` }
  const idToken = (body as { id_token?: unknown } | null)?.id_token
  if (typeof idToken !== 'string' || !idToken) return { ok: false, reason: 'token endpoint sent no id token' }
  return { ok: true, idToken }
}
