import { Check, X } from 'lucide-react'
import type { Stage, StageTone } from '../lib/orderProgress'

// The order's stages as dots on a line: dark with a tick when done, a coloured
// ring on where it is now, grey still to come. On a phone only the dots and
// names show, with one "Now:" line underneath.

const RING: Record<StageTone, string> = {
  amber: 'border-amber-500 ring-amber-100',
  blue: 'border-blue-600 ring-blue-100',
  green: 'border-emerald-600 ring-emerald-100',
  red: 'border-red-600 ring-red-100',
}

const NOTE: Record<StageTone, string> = {
  amber: 'text-amber-700 font-medium',
  blue: 'text-blue-700 font-medium',
  green: 'text-slate-500',
  red: 'text-red-700 font-medium',
}

const LABEL: Record<Stage['state'], string> = {
  done: 'text-slate-700 font-medium',
  now: 'text-slate-900 font-semibold',
  todo: 'text-slate-400',
  stopped: 'text-slate-500 font-semibold',
}

const SPOKEN: Record<Stage['state'], string> = { done: 'done', now: 'now', todo: 'to come', stopped: 'stopped here' }

function Dot({ stage }: { stage: Stage }) {
  const base = 'relative z-[1] size-[18px] shrink-0 rounded-full grid place-items-center'
  if (stage.state === 'done') {
    return <span className={`${base} bg-slate-700`}><Check size={12} strokeWidth={3.5} className="text-white" /></span>
  }
  if (stage.state === 'stopped') {
    return <span className={`${base} bg-slate-400`}><X size={12} strokeWidth={3.5} className="text-white" /></span>
  }
  if (stage.state === 'now') {
    return <span className={`${base} bg-white border-[3px] ring-4 ${RING[stage.tone ?? 'blue']}`} />
  }
  return <span className={`${base} bg-white border-2 border-slate-300`} />
}

/** The line to the next dot is dark once this stage is done and the next one is reached. */
function lineIsDone(stage: Stage, next: Stage | undefined): boolean {
  return stage.state === 'done' && next !== undefined && next.state !== 'todo'
}

function NowLine({ stages }: { stages: readonly Stage[] }) {
  const cur = stages.find((s) => s.state === 'now' || s.state === 'stopped')
  if (!cur) return null
  return (
    <p className="sm:hidden mt-3 text-[13px] text-slate-500">
      Now: <b className="font-semibold text-slate-900">{cur.label}</b>
      {cur.note && <> · <span className={cur.tone ? NOTE[cur.tone] : ''}>{cur.note}</span></>}
    </p>
  )
}

export default function ProgressTrack({ stages, className = '' }: { stages: readonly Stage[]; className?: string }) {
  if (stages.length === 0) return null
  // Equal columns, so a long note on the last stage wraps instead of squeezing the rest.
  const columns = `repeat(${stages.length}, minmax(0, 1fr))`
  return (
    <div className={className}>
      <ol role="list" className="grid" style={{ gridTemplateColumns: columns }} aria-label="Order progress">
        {stages.map((s, i) => (
          <li key={s.key} className="relative min-w-0 pr-3 last:pr-0 flex flex-col gap-2">
            {i < stages.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute top-2 left-[26px] right-2 h-[2.5px] rounded-full ${lineIsDone(s, stages[i + 1]) ? 'bg-slate-700' : 'bg-slate-300'}`}
              />
            )}
            <Dot stage={s} />
            <span className={`text-sm leading-tight ${LABEL[s.state]}`}>
              {s.label}
              <span className="sr-only">, {SPOKEN[s.state]}</span>
            </span>
            {s.note && (
              <span className={`hidden sm:block -mt-1 text-xs leading-snug tabular-nums ${s.state === 'now' && s.tone ? NOTE[s.tone] : 'text-slate-400'}`}>
                {s.note}
              </span>
            )}
          </li>
        ))}
      </ol>
      <NowLine stages={stages} />
    </div>
  )
}
