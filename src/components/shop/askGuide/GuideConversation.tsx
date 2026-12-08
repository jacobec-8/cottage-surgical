'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { Loader2, Send } from 'lucide-react'
import type { GuideContext } from './askGuideStore'
import type { GuideChat } from './useGuideChat'
import ItemCard from './ItemCard'

// The chat body in "This guide" mode: intro, the guide's three questions,
// the conversation, and the question box.

function AnswerText({ text }: { text: string }) {
  const blocks = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  const bullets = blocks.filter((b) => /^[-•*]\s+/.test(b))
  const paragraphs = blocks.filter((b) => !/^[-•*]\s+/.test(b))
  return (
    <div className="rounded-2xl rounded-tl-sm border border-slate-100 bg-white p-3 text-sm leading-relaxed text-slate-700">
      {paragraphs.map((p, i) => <p key={`p${i}`} className={i > 0 ? 'mt-2' : undefined}>{p}</p>)}
      {bullets.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{bullets.map((b, i) => <li key={`b${i}`}>{b.replace(/^[-•*]\s+/, '')}</li>)}</ul>}
    </div>
  )
}

export default function GuideConversation({ guide, chat, panelId, inputRef, initialInput }: {
  guide: GuideContext
  chat: GuideChat
  panelId: string
  inputRef: RefObject<HTMLTextAreaElement | null>
  initialInput?: string
}) {
  const [input, setInput] = useState(initialInput ?? '')
  const scrollArea = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    const area = scrollArea.current
    if (area && follow.current) area.scrollTop = area.scrollHeight
  }, [chat.turns, chat.busy, chat.error])

  async function submit(text: string) {
    if (!text.trim() || chat.busy) return
    setInput('')
    follow.current = true
    const answered = await chat.send(text)
    if (!answered) setInput((current) => current || text.trim())
  }

  return <>
    <div ref={scrollArea} role="log" aria-label="Conversation about this guide" aria-live="polite" aria-relevant="additions text"
      onScroll={() => { const el = scrollArea.current; if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}
      className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-slate-50/50 p-4">
      <div className="rounded-2xl rounded-tl-sm border border-slate-100 bg-white p-3 text-sm leading-relaxed text-slate-700">Tell me about the person you’re caring for and your home, and I’ll help you work out what fits. I use this guide and our live shop.</div>
      {chat.turns.length === 0 && <div className="flex flex-wrap gap-2">{guide.questions.map(q => <button key={q} type="button" onClick={() => void submit(q)} className="rounded-full border border-brand-200 bg-white px-3 py-2 text-left text-xs font-medium text-brand-700 hover:bg-brand-50">{q}</button>)}</div>}
      {chat.turns.map(turn => turn.role === 'user'
        ? <div key={turn.id} className="ml-8 whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-brand-600 px-3 py-2.5 text-sm text-white">{turn.text}</div>
        : <div key={turn.id} className="space-y-2">
            <AnswerText text={turn.text} />
            {turn.items.map(item => <ItemCard key={item.id} item={item} />)}
            <p className="border-l-[3px] border-peach pl-2 text-[11.5px] text-slate-500">General guidance from our guide, not medical advice. Their care team knows their needs best.</p>
          </div>)}
      {chat.busy && <p role="status" className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={15} className="animate-spin" /> Thinking it through…</p>}
      {chat.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{chat.error} <a className="underline" href="tel:+15163679030">Call us</a></p>}
    </div>
    <form noValidate onSubmit={event => { event.preventDefault(); void submit(input) }} className="shrink-0 border-t border-slate-100 bg-white p-3">
      <div className="flex items-end gap-2"><label htmlFor={`${panelId}-guide-input`} className="sr-only">Describe your situation</label>
        <textarea id={`${panelId}-guide-input`} ref={inputRef} rows={2} maxLength={500} value={input} onChange={event => setInput(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(input) } }}
          placeholder="Describe your situation…" className="max-h-28 min-h-11 flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-base leading-5 text-slate-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 sm:text-sm" />
        <button type="submit" disabled={chat.busy || !input.trim()} aria-label="Send question about this guide" className="rounded-xl bg-brand-600 p-3 text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"><Send size={18} /></button>
      </div><p className="mt-2 px-1 text-[10px] text-slate-400">General guidance, not medical advice · Live catalog · <a href="tel:+15163679030" className="underline">Call (516) 367-9030</a></p>
    </form>
  </>
}
