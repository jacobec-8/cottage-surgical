'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'

// FAQ answers open and close in place; the first is open. Answers arrive as
// HTML rendered on the server from the article's own Markdown.
export default function ArticleFaq({ items }: { items: readonly { q: string; html: string }[] }) {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200 mb-5">
      {items.map((item, i) => (
        <div key={item.q}>
          <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left font-bold text-navy text-base">
            {item.q}
            <ChevronDown size={18} className={`shrink-0 text-slate-500 transition ${open === i ? 'rotate-180' : ''}`} />
          </button>
          <div hidden={open !== i} className="blog-prose blog-faq-answer px-4 pb-4" dangerouslySetInnerHTML={{ __html: item.html }} />
        </div>
      ))}
    </div>
  )
}
