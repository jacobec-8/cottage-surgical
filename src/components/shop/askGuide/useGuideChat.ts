'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { CatalogItem } from '../../../lib/catalogAssistant'

// The "This guide" conversation: questions go to /api/ask-guide with the
// guide's slug; nothing is kept once the tab closes.

export type GuideChatTurn =
  | { readonly id: number; readonly role: 'user'; readonly text: string }
  | { readonly id: number; readonly role: 'assistant'; readonly text: string; readonly items: readonly CatalogItem[] }

type ApiResponse = { success: true; data: { answer: string; items: CatalogItem[] } } | { success: false; error: string }

const MAX_QUESTION_CHARS = 500
const FALLBACK_ERROR = 'Ask Cottage can’t answer right now. Please try again shortly, or call (516) 367-9030.'

export type GuideChat = {
  readonly turns: readonly GuideChatTurn[]
  readonly busy: boolean
  readonly error: string | null
  readonly send: (text: string) => Promise<boolean>
}

export function useGuideChat(slug: string | null): GuideChat {
  const [turns, setTurns] = useState<readonly GuideChatTurn[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)
  const ids = useRef(0)

  // A different guide starts a fresh conversation.
  useEffect(() => {
    request.current?.abort()
    request.current = null
    setTurns([])
    setError(null)
    setBusy(false)
  }, [slug])
  useEffect(() => () => request.current?.abort(), [])

  const send = useCallback(async (text: string): Promise<boolean> => {
    const question = text.trim().slice(0, MAX_QUESTION_CHARS)
    if (!slug || !question || request.current) return false
    const controller = new AbortController()
    request.current = controller
    const asked: GuideChatTurn = { id: ++ids.current, role: 'user', text: question }
    const history = [...turns.slice(-19), asked]
    setTurns(history)
    setError(null)
    setBusy(true)
    try {
      const response = await fetch('/api/ask-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, turns: history.map((t) => ({ role: t.role, content: t.text })) }),
        signal: controller.signal,
      })
      const body = (await response.json().catch(() => null)) as ApiResponse | null
      if (!body || 'error' in body || !body.success) throw new Error(body && 'error' in body ? body.error : FALLBACK_ERROR)
      const { answer, items } = body.data
      setTurns((previous) => [...previous, { id: ++ids.current, role: 'assistant', text: answer, items }])
      return true
    } catch (failure) {
      if (controller.signal.aborted) return false
      // The question comes back out so the visitor can retry without retyping.
      setTurns((previous) => previous.filter((t) => t.id !== asked.id))
      setError(failure instanceof Error && failure.message ? failure.message : FALLBACK_ERROR)
      return false
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }, [slug, turns])

  return { turns, busy, error, send }
}
