'use client'

import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { TocEntry } from '../../../lib/blog/parse'

// "On this page" as one line that opens into the section list. Beside the
// article (`side`) the line names the section being read and stays small, so
// the equipment and the ask box below it are always in view; on phones
// (`drop`) it sits above the article.
const READ_LINE_PX = 180

export default function ArticleToc({ entries, variant }: { entries: readonly TocEntry[]; variant: 'side' | 'drop' }) {
  const [active, setActive] = useState(entries[0]?.id ?? '')

  // The section being read is the last heading above the pinned top bar,
  // however the page got there (scrolling, a link, dragging the scrollbar).
  useEffect(() => {
    if (variant !== 'side') return
    let frame = 0
    const update = () => {
      frame = 0
      let id = entries[0]?.id ?? ''
      for (const entry of entries) {
        const el = document.getElementById(entry.id)
        if (el && el.getBoundingClientRect().top <= READ_LINE_PX) id = entry.id
      }
      setActive(id)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); if (frame) cancelAnimationFrame(frame) }
  }, [entries, variant])

  const current = entries.find((e) => e.id === active)
  const side = variant === 'side'
  return (
    <details className={`group border border-slate-200 bg-white ${side ? 'rounded-2xl' : 'rounded-xl'}`}>
      <summary aria-label="On this page" className={`flex items-center justify-between gap-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden ${side ? 'px-4 py-3' : 'px-3 py-2.5 font-bold text-navy'}`}>
        {side
          ? <span className="min-w-0"><b className="block text-xs font-bold tracking-[0.08em] uppercase text-slate-500">On this page</b>{current && <span className="block truncate text-sm font-semibold text-navy">{current.text}</span>}</span>
          : 'On this page'}
        <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-slate-500 transition group-open:rotate-180" />
      </summary>
      <nav aria-label="On this page">
        <ul className={`grid gap-[7px] ${side ? 'max-h-64 overflow-y-auto px-4 pb-3 text-[14px]' : 'gap-2 px-3 pb-3 text-[15px]'}`}>
          {entries.map((e) => (
            <li key={e.id}>
              <a href={`#${e.id}`} aria-current={side && active === e.id ? 'location' : undefined}
                className={side
                  ? `block pl-2.5 border-l-2 ${active === e.id ? 'border-terracotta text-navy font-bold' : 'border-transparent text-slate-700 hover:text-navy'}`
                  : 'text-slate-700 hover:text-navy'}>
                {e.text}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  )
}
