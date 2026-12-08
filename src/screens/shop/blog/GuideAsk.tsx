'use client'

import { useEffect } from 'react'
import { MessageCircle, Phone, Sparkles } from 'lucide-react'
import { askAboutGuide, setGuide, useAskGuide } from '../../../components/shop/askGuide/askGuideStore'

// "Ask about your situation" for one guide. The card tells Ask Cottage which
// guide is open; it shows only when the chat is available to this visitor
// (staff sign-ins don't get the chat), so it is never a dead button.

type GuideAskProps = { slug: string; title: string; questions: readonly string[] }

export function GuideAskCard({ slug, title, questions }: GuideAskProps) {
  const { chatReady } = useAskGuide()
  useEffect(() => {
    setGuide({ slug, title, questions })
    return () => setGuide(null)
  }, [slug, title, questions])
  if (!chatReady) return null
  return (
    <section aria-labelledby="guide-ask-title" className="rounded-2xl border-[1.5px] border-brand-200 bg-brand-50 p-4 grid gap-2.5">
      <div className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-600 text-white"><Sparkles size={17} aria-hidden="true" /></span>
        <h2 id="guide-ask-title" className="text-base font-extrabold text-navy">Ask about your situation</h2>
      </div>
      <p className="text-sm text-slate-700">Tell Ask Cottage about the person you care for and your home. Answers come from this guide and what we have in stock.</p>
      <div className="flex flex-wrap gap-1.5">
        {questions.map((q) => (
          <button key={q} type="button" onClick={() => askAboutGuide(q)}
            className="rounded-full border border-brand-200 bg-white px-3 py-1.5 text-left text-[13px] font-semibold text-brand-700 hover:bg-brand-50">{q}</button>
        ))}
      </div>
      <button type="button" onClick={() => askAboutGuide()}
        className="justify-self-start inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-bold text-white hover:bg-brand-700">
        <MessageCircle size={16} aria-hidden="true" /> Ask your own question
      </button>
    </section>
  )
}

/** The phone's pinned-bar button: opens the guide chat, or calls when the chat isn't available. */
export function GuideAskBarButton() {
  const { chatReady } = useAskGuide()
  if (!chatReady) {
    return <a href="tel:+15163679030" className="flex items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-navy px-2 py-2.5 text-sm font-bold text-navy"><Phone size={16} aria-hidden="true" /> Call us</a>
  }
  return (
    <button type="button" aria-haspopup="dialog" onClick={() => askAboutGuide()} className="flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-2 py-2.5 text-sm font-bold text-white">
      <Sparkles size={16} aria-hidden="true" /> Ask about this
    </button>
  )
}
