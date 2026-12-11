import type { ReactNode } from 'react'

export const STEP_BLUE_BUTTON = 'inline-flex min-h-9 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50'
export const STEP_AMBER_BUTTON = 'inline-flex min-h-9 items-center rounded-lg bg-amber-700 px-4 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50'
export const STEP_OUTLINE_BUTTON = 'inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'

/** The step's last row: where it goes on the left, its buttons on the right. */
export default function StepFoot({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs text-slate-500">
      <span className="min-w-0">{text}</span>
      <span className="flex flex-wrap gap-2">{children}</span>
    </div>
  )
}
