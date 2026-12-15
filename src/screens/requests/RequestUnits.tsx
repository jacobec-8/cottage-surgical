'use client'

import { useCallback, useMemo, useState } from 'react'
import UnitBoxes from '../../components/UnitBoxes'
import type { FieldProblem } from '../../lib/fieldRules'
import { allUnitIds, missingUnitProblems, withChoice, withoutUnit, type ChosenUnit, type UnitChoices, type UnitPiece } from '../../lib/unitPicks'
import type { OrderDetail } from '../orders/types'
import { pieceItems, requestPieces } from './requestPieces'
import { UnitRefusedError } from './confirmRequest'

export type RequestUnitsState = {
  pieces: UnitPiece[]
  chosen: UnitChoices
  choose: (key: string, unit: ChosenUnit | null) => void
  problems: () => FieldProblem[]
  unitIds: () => string[]
  /** Runs an accept; a refused unit's box is cleared so staff choose again. */
  accept: <T>(run: () => Promise<T>) => Promise<T>
}

/** The units staff set before accepting a request (166). */
export function useRequestUnits(o: OrderDetail): RequestUnitsState {
  const pieces = useMemo(() => requestPieces(o.rental_line_items), [o.rental_line_items])
  const [chosen, setChosen] = useState<UnitChoices>({})
  const choose = useCallback((key: string, unit: ChosenUnit | null) => setChosen((current) => withChoice(current, key, unit)), [])
  return {
    pieces,
    chosen,
    choose,
    problems: () => missingUnitProblems(pieces, chosen),
    unitIds: () => allUnitIds(pieces, chosen),
    accept: async (run) => {
      try {
        return await run()
      } catch (error) {
        if (error instanceof UnitRefusedError) setChosen((current) => withoutUnit(current, error.unitId))
        throw error
      }
    },
  }
}

/** "Units going out": a box per piece, grouped by product, above the step's button. */
export default function RequestUnits({ o, units }: { o: OrderDetail; units: RequestUnitsState }) {
  if (units.pieces.length === 0 || !o.location_id) return null
  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-slate-600">Units going out</div>
      {pieceItems(units.pieces).map((item) => (
        <div key={item.itemId} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <div className="mb-1.5 text-sm font-medium text-slate-800">{item.itemName}</div>
          <UnitBoxes pieces={units.pieces.filter((p) => p.itemId === item.itemId)} allPieces={units.pieces} chosen={units.chosen}
            onChoose={units.choose} locationId={o.location_id} orderId={o.id} placeName={o.pickup_location?.name ?? null} />
        </div>
      ))}
    </div>
  )
}
