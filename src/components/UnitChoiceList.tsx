'use client'

import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchUnitChoices, unitChoicesKey, type UnitChoice } from '../lib/orderUnits'
import { useLocationScope } from '../contexts/LocationContext'
import { choiceDetail, choiceNote } from '../lib/unitPicks'

type Props = {
  locationId: string
  itemId: string
  itemName: string
  /** When accepting a request: its held units are listed first. */
  orderId: string | null
  placeName?: string | null
  /** Units already chosen elsewhere on this order. */
  exclude: ReadonlySet<string>
  /** Units that can't be picked here, with the reason shown instead of the date. */
  disabledReason?: (choice: UnitChoice) => string | null
  onPick: (choice: UnitChoice) => void
  onClose: () => void
}

/** "Choose from list": this product's free units at this pharmacy, held first, then oldest. */
export default function UnitChoiceList({ locationId, itemId, itemName, orderId, placeName, exclude, disabledReason, onPick, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  // A delivery order carries no pharmacy name, so it comes from the login's own list.
  const { locations } = useLocationScope()
  const place = placeName || locations.find((l) => l.id === locationId)?.name || 'this pharmacy'
  // Stock changes all day, so the list is read fresh each time it opens.
  const choices = useQuery({
    queryKey: unitChoicesKey(locationId, itemId, orderId),
    queryFn: () => fetchUnitChoices(locationId, itemId, orderId),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const shown = (choices.data ?? []).filter((c) => !exclude.has(c.unit_id))

  useEffect(() => {
    const away = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) onClose() }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [onClose])

  return (
    <div ref={box} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}
      className="w-full max-w-sm overflow-hidden rounded-lg border border-slate-200 bg-white font-sans shadow-lg">
      <div className="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
        {choices.isLoading ? 'Loading units…' : `${shown.length} available at ${place}`}
      </div>
      {choices.error && <div role="alert" className="px-3 py-2 text-xs text-red-700">{(choices.error as Error).message}</div>}
      {choices.isSuccess && shown.length === 0 && (
        <div className="px-3 py-2 text-xs text-slate-500">No free {itemName} units here. Add one in Inventory or free one up.</div>
      )}
      <div role="listbox" aria-label={`Available ${itemName} units`} className="max-h-64 overflow-y-auto">
        {shown.map((c, i) => {
          const blocked = disabledReason?.(c) ?? null
          return (
            <button key={c.unit_id} type="button" role="option" aria-selected={false} disabled={Boolean(blocked)}
              autoFocus={i === 0} onClick={() => onPick(c)}
              className="grid w-full grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-b border-slate-100 px-3 py-2 text-left text-[13px] last:border-b-0 hover:bg-blue-50 focus:bg-blue-50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent">
              <span className="font-semibold text-slate-900">{c.unit_label}</span>
              <span className={`text-xs tabular-nums ${c.held_here ? 'font-medium text-blue-700' : 'text-slate-500'}`}>{blocked ?? choiceNote(c)}</span>
              <span className="col-span-2 text-xs text-slate-500">{choiceDetail(c)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
