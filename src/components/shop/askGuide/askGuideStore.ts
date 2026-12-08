'use client'

import { useSyncExternalStore } from 'react'

// Shared between a guide page and the Ask Cottage chat: which guide is open,
// whether the chat is available to this visitor, and the latest "ask" tap.

export type GuideContext = { readonly slug: string; readonly title: string; readonly questions: readonly string[] }
export type AskRequest = { readonly id: number; readonly question: string | null }
export type AskGuideState = { readonly guide: GuideContext | null; readonly chatReady: boolean; readonly request: AskRequest | null }

const SERVER_STATE: AskGuideState = { guide: null, chatReady: false, request: null }
let state: AskGuideState = SERVER_STATE
let requestId = 0
const listeners = new Set<() => void>()

function update(next: Partial<AskGuideState>): void {
  state = { ...state, ...next }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setGuide(guide: GuideContext | null): void {
  update({ guide, request: null })
}

export function setChatReady(chatReady: boolean): void {
  update({ chatReady })
}

/** Opens the chat on the current guide, asking `question` straight away when given. */
export function askAboutGuide(question: string | null = null): void {
  update({ request: { id: ++requestId, question } })
}

export function useAskGuide(): AskGuideState {
  return useSyncExternalStore(subscribe, () => state, () => SERVER_STATE)
}
