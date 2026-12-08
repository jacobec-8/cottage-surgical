'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { Loader2, Lock, Send, Sparkles, X } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useLocationScope } from '../../contexts/LocationContext'
import { useStaffModuleAccess } from '../../lib/useStaffModuleAccess'
import { BACKOFFICE_ROLES } from '../../lib/roles'
import { TONE_EDGE } from '../../lib/status'
import { useStaffAsk } from './useStaffAsk'

// "Ask" in the bottom-right of the staff app: open orders, payments,
// renewals, deliveries and order history, looked up and linked to the order
// card. It only reads; it never changes anything. Shown to admins, owners
// and staff who can open Orders; money shows only to those who can open Billing.

const STARTERS = ['What’s open today?', 'Who’s overdue for pickup?', 'What renews this week?']

export default function StaffAsk() {
  const { profile } = useAuth()
  const { selectedLocationId, selectedLocation } = useLocationScope()
  const access = useStaffModuleAccess()
  if (!profile || !BACKOFFICE_ROLES.includes(profile.role) || access.loadingAccess || !access.canAccess('orders')) return null
  return <StaffAskPanel locationId={selectedLocationId} storeName={selectedLocation?.name ?? 'all your stores'} showMoney={access.canAccess('billing')} />
}

function StaffAskPanel({ locationId, storeName, showMoney }: { locationId: string | null; storeName: string; showMoney: boolean }) {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const chat = useStaffAsk({ locationId, storeName, showMoney })
  const launcher = useRef<HTMLButtonElement>(null)
  const textInput = useRef<HTMLTextAreaElement>(null)
  const scrollArea = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) textInput.current?.focus() }, [open])
  useEffect(() => { const el = scrollArea.current; if (el) el.scrollTop = el.scrollHeight }, [chat.turns, chat.busy, chat.error])
  const close = () => { setOpen(false); requestAnimationFrame(() => launcher.current?.focus()) }

  async function submit(text: string) {
    if (!text.trim() || chat.busy) return
    setInput('')
    const answered = await chat.ask(text)
    if (!answered) setInput((current) => current || text.trim())
  }

  return <>
    <button ref={launcher} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls={panelId}
      className={`${open ? 'hidden' : 'inline-flex'} print:hidden fixed bottom-5 right-4 z-[25] items-center gap-2 rounded-full bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-600/30 hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 sm:bottom-6 sm:right-6`}>
      <Sparkles size={17} aria-hidden="true" /> Ask
    </button>
    {open && <section id={panelId} role="dialog" aria-modal="false" aria-labelledby={`${panelId}-title`}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); close() } }}
      className="print:hidden fixed bottom-3 left-3 right-3 z-[25] flex h-[min(620px,80dvh)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:bottom-6 sm:left-auto sm:right-6 sm:w-[400px]">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-blue-50 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-blue-600 text-white"><Sparkles size={18} aria-hidden="true" /></span>
          <div><h2 id={`${panelId}-title`} className="text-sm font-bold text-slate-900">Ask</h2><p className="text-xs text-slate-600">Orders, payments, renewals, deliveries</p></div>
        </div>
        <button type="button" aria-label="Close Ask" onClick={close} className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-900"><X size={19} /></button>
      </header>
      <p className="mx-3.5 mt-2.5 flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-2.5 py-1.5 text-xs text-blue-800"><Lock size={13} aria-hidden="true" /> Looking at: {storeName}</p>
      <div ref={scrollArea} role="log" aria-label="Ask conversation" aria-live="polite" className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain bg-slate-50 p-3.5">
        <div className="rounded-2xl rounded-tl-sm border border-slate-100 bg-white p-3 text-[13px] text-slate-700">Ask about orders, customers, payments, renewals or deliveries. I look it up and link the order.</div>
        {chat.turns.length === 0 && <div className="flex flex-wrap gap-1.5">{STARTERS.map((q) => <button key={q} type="button" onClick={() => void submit(q)} className="rounded-full border border-blue-100 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50">{q}</button>)}</div>}
        {chat.turns.map((turn) => turn.role === 'user'
          ? <div key={turn.id} className="ml-10 whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-blue-600 px-3 py-2 text-[13px] text-white">{turn.text}</div>
          : <div key={turn.id} className="space-y-1.5">
              <p className="rounded-2xl rounded-tl-sm border border-slate-100 bg-white p-3 text-[13px] text-slate-700">{turn.answer.text}</p>
              {turn.answer.rows.map((r) => (
                <Link key={r.id} href={`/orders?order=${encodeURIComponent(r.id)}`} className={`grid grid-cols-[1fr_auto] items-center gap-x-2 rounded-lg border border-l-4 border-slate-200 bg-white px-2.5 py-2 text-[12.5px] hover:bg-slate-50 ${TONE_EDGE[r.tone]}`}>
                  <span className="min-w-0"><b className="block truncate text-slate-900">{r.title}</b><span className="block truncate text-slate-600">{r.detail}</span></span>
                  <span className="text-xs font-semibold text-blue-700">Open</span>
                </Link>
              ))}
              {turn.answer.choices.length > 0 && <div className="flex flex-wrap gap-1.5">{turn.answer.choices.map((c) => (
                <button key={c.id} type="button" onClick={() => void chat.pickCustomer(turn.intent, c.id, c.label)} className="rounded-full border border-blue-100 bg-white px-3 py-1.5 text-left text-xs font-semibold text-blue-800 hover:bg-blue-50">{c.label}</button>
              ))}</div>}
            </div>)}
        {chat.busy && <p role="status" className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={15} className="animate-spin" /> Looking it up…</p>}
        {chat.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{chat.error}</p>}
      </div>
      <form noValidate onSubmit={(event) => { event.preventDefault(); void submit(input) }} className="shrink-0 border-t border-slate-100 bg-white p-3">
        <div className="flex items-end gap-2">
          <label htmlFor={`${panelId}-input`} className="sr-only">Ask about an order or customer</label>
          <textarea id={`${panelId}-input`} ref={textInput} rows={2} maxLength={300} value={input} onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(input) } }}
            placeholder="Ask about an order or customer…" className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-base leading-5 text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:text-sm" />
          <button type="submit" disabled={chat.busy || !input.trim()} aria-label="Send question" className="rounded-xl bg-blue-600 p-3 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"><Send size={17} /></button>
        </div>
        <p className="mt-2 px-1 text-[10px] text-slate-400">Looks things up only · never changes an order</p>
      </form>
    </section>}
  </>
}
