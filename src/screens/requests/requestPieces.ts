// The units going out on a request (166): one piece per unit-tracked item on
// the order, numbered per product. Pure, so it is unit-tested.
import { piecesFor, type UnitPiece } from '../../lib/unitPicks.ts'

type RequestLine = {
  id?: string
  quantity: number
  equipment_item_id?: string | null
  equipment: { name: string; is_serialized?: boolean } | null
}

export function requestPieces(lines: readonly RequestLine[]): UnitPiece[] {
  return piecesFor(lines.map((l, i) => ({
    key: l.id ?? `line-${i}`,
    itemId: l.equipment_item_id ?? '',
    itemName: l.equipment?.name ?? 'Item',
    quantity: Math.max(l.quantity ?? 1, 1),
    serialized: Boolean(l.equipment?.is_serialized && l.equipment_item_id),
  })))
}

/** The products that need units, once each, in the order they first appear. */
export function pieceItems(pieces: readonly UnitPiece[]): { itemId: string; itemName: string }[] {
  const seen = new Set<string>()
  return pieces.filter((p) => !seen.has(p.itemId) && seen.add(p.itemId)).map((p) => ({ itemId: p.itemId, itemName: p.itemName }))
}
