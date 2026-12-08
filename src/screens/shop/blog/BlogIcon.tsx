import type { BlogIcon as IconName } from '../../../lib/blog/topics'

// Line drawings for the topic tiles, drawn in navy on the topic's tint.
const PATHS: Record<IconName, { viewBox: string; d: string; circles?: readonly (readonly [number, number, number])[] }> = {
  bed: { viewBox: '0 0 64 40', d: 'M4 6v30M60 22v14M4 28h56M4 22h56v6M10 22v-6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v6M30 22v-4h26a4 4 0 0 1 4 4' },
  chair: { viewBox: '0 0 64 48', d: 'M18 6h18a5 5 0 0 1 5 5v18H18zM12 22h6v12h30V22h6v14H12zM16 36l-4 8M48 36l4 8M14 24l-4-6' },
  lift: { viewBox: '0 0 64 56', d: 'M14 50V8h26M40 8v10M30 18h20M32 18l2 14h12l2-14M8 50h40M8 50l-2 4M48 50l2 4M14 30l14-22' },
  wheel: { viewBox: '0 0 64 56', d: 'M14 8h6l6 22h20l4 14M24 22h20', circles: [[26, 38, 14], [50, 48, 4]] },
  roll: { viewBox: '0 0 64 56', d: 'M16 6h8l6 34M48 6h-8l-6 34M18 24h28M14 6h12M38 6h12', circles: [[30, 46, 5], [36, 46, 5]] },
  wound: { viewBox: '0 0 64 48', d: 'M16 14h32a10 10 0 0 1 0 20H16a10 10 0 0 1 0-20zM22 14h20v20H22zM27 20h.01M37 20h.01M32 24h.01M27 28h.01M37 28h.01' },
  sock: { viewBox: '0 0 64 56', d: 'M24 4h16v24l8 8a8 8 0 0 1-6 14H26a8 8 0 0 1-8-8V4M24 12h16M24 20h16' },
  bench: { viewBox: '0 0 64 48', d: 'M6 16h52v6H6zM12 22v20M52 22v20M30 22v20M6 8h20v8' },
  boot: { viewBox: '0 0 64 56', d: 'M22 4h18v30l12 6a6 6 0 0 1-3 12H22zM22 12l18 6M22 20l18 6M22 28l18 6' },
}

export default function BlogIcon({ name, className }: { name: IconName; className?: string }) {
  const icon = PATHS[name]
  return (
    <svg viewBox={icon.viewBox} className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d={icon.d} />
      {icon.circles?.map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />)}
    </svg>
  )
}
