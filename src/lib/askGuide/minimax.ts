import 'server-only'

import type { ModelMessage } from './prompt.ts'

// One non-streaming MiniMax chat completion. The key is read only here, on
// the server. Provider error bodies never reach the visitor.

const MINIMAX_URL = 'https://api.minimax.io/v1/text/chatcompletion_v2'
// MiniMax retires models; MINIMAX_MODEL can switch without a code change.
const DEFAULT_MODEL = 'MiniMax-M3.1-Flash'
// The model thinks before it answers and that thinking counts toward this
// budget; 600 left no room for the answer. It is still one plan request.
const MAX_REPLY_TOKENS = 2000
const TIMEOUT_MS = 30_000

export class ModelUnavailable extends Error {}

type MiniMaxResponse = {
  choices?: { message?: { content?: unknown } }[]
  base_resp?: { status_code?: number; status_msg?: string }
}

export function minimaxConfigured(): boolean {
  return Boolean(process.env.MINIMAX_API_KEY?.trim())
}

export async function askMiniMax(messages: readonly ModelMessage[], signal?: AbortSignal): Promise<string> {
  const key = process.env.MINIMAX_API_KEY?.trim()
  if (!key) throw new ModelUnavailable('MINIMAX_API_KEY is not set.')
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const response = await fetch(MINIMAX_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: process.env.MINIMAX_MODEL?.trim() || DEFAULT_MODEL, messages, max_tokens: MAX_REPLY_TOKENS, temperature: 0.3, stream: false }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch((error: unknown) => {
    throw new ModelUnavailable(`MiniMax request failed: ${error instanceof Error ? error.name : 'unknown'}`)
  })
  if (!response.ok) throw new ModelUnavailable(`MiniMax HTTP ${response.status}`)
  const data = (await response.json().catch(() => ({}))) as MiniMaxResponse
  const status = data.base_resp?.status_code ?? 0
  if (status !== 0) throw new ModelUnavailable(`MiniMax status ${status}`)
  const content = data.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) throw new ModelUnavailable('MiniMax returned no text.')
  return content
}
