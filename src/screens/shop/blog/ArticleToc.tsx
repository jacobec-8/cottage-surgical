'use client'

import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { TocEntry } from '../../../lib/blog/parse'

// "On this page": a list beside the article that highlights the section being
// read (desktop), or one dropdown above the article (phone).
export default function ArticleToc({ entries, variant }: { entries: readonly TocEntry[]; variant: 'side' | 'drop' }) {
  const [active, setActive] = useState(entries[0]?.id ?? '')

  useEffect(() => {
    if (variant !== 'side' || typeof IntersectionObserver === 'undefined') return
    const targets = entries.map((e) => document.getElementById(e.id)).filter((el): el is HTMLElement => el !== null)
    const observer = new IntersectionObserver(
      (seen) => {
        const top = seen.filter((s) => s.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (top) setActive(top.target.id)
      },
      { rootMargin: '-140px 0px -60% 0px' },
    )
    targets.forEach((t) => observer.observe(t))
    return () => observer.disconnect()
  }, [entries, variant])

  if (variant === 'drop') {
    return (
      <details className="group border border-slate-200 rounded-xl">
        <summary className="flex items-center justify-between px-3 py-2.5 font-bold text-navy cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          On this page <ChevronDown size={18} className="transition group-open:rotate-180" />
        </summary>
        <ul className="grid gap-2 px-3 pb-3 text-[15px]">
          {entries.map((e) => <li key={e.id}><a href={`#${e.id}`} className="text-slate-700 hover:text-navy">{e.text}</a></li>)}
        </ul>
      </details>
    )
  }

  return (
    <nav aria-label="On this page" className="border border-slate-200 rounded-2xl px-5 py-4 bg-white">
      <b className="block text-xs font-bold tracking-[0.08em] uppercase text-slate-500 mb-2">On this page</b>
      <ul className="grid gap-[7px] text-[14.5px]">
        {entries.map((e) => (
          <li key={e.id}>
            <a href={`#${e.id}`} aria-current={active === e.id ? 'location' : undefined}
              className={`block pl-2.5 border-l-2 ${active === e.id ? 'border-terracotta text-navy font-bold' : 'border-transparent text-slate-700 hover:text-navy'}`}>
              {e.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
