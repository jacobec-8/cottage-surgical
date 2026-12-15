// Staff set the unit on every order by hand (166): New Order and accepting a
// request need one unit per piece of a unit-tracked product, scanned, typed
// or chosen from the list. Pure helpers shared by those screens.
import type { FieldProblem } from './fieldRules.ts'

/** One piece that needs its unit: "Wheelchair, unit 2 of 2". */
export type UnitPiece = { key: string; itemId: string; itemName: string; index: number; count: number }

/** The unit staff set for a piece, and how they set it. */
export type ChosenUnit = { unitId: string; label: string; serial: string | null; how: 'scanned' | 'list' }

export type UnitChoices = Readonly<Record<string, ChosenUnit>>

/** A product line that may need units: how many pieces, and whether it is tracked by unit. */
export type PieceSource = { key: string; itemId: string; itemName: string; quantity: number; serialized: boolean }

/**
 * Every piece of every unit-tracked line, numbered per product across its
 * lines ("unit 1 of 3"). Bulk lines need no unit and give no piece.
 */
export function piecesFor(lines: readonly PieceSource[]): UnitPiece[] {
  const tracked = lines.filter((l) => l.serialized && l.quantity > 0)
  const totals = new Map<string, number>()
  for (const l of tracked) totals.set(l.itemId, (totals.get(l.itemId) ?? 0) + l.quantity)
  const seen = new Map<string, number>()
  return tracked.flatMap((l) => Array.from({ length: l.quantity }, (_, n) => {
    const index = (seen.get(l.itemId) ?? 0) + 1
    seen.set(l.itemId, index)
    return { key: `${l.key}:${n + 1}`, itemId: l.itemId, itemName: l.itemName, index, count: totals.get(l.itemId) ?? l.quantity }
  }))
}

/** The choices that still belong to a piece; the same object when nothing was dropped. */
export function keepChosen(chosen: UnitChoices, pieces: readonly UnitPiece[]): UnitChoices {
  const keys = new Set(pieces.map((p) => p.key))
  const kept = Object.entries(chosen).filter(([key]) => keys.has(key))
  return kept.length === Object.keys(chosen).length ? chosen : Object.fromEntries(kept)
}

/** The same choices with one piece set (or cleared with null). */
export function withChoice(chosen: UnitChoices, key: string, unit: ChosenUnit | null): UnitChoices {
  const rest = Object.fromEntries(Object.entries(chosen).filter(([k]) => k !== key))
  return unit ? { ...rest, [key]: unit } : rest
}

/** The same choices without a unit the server refused, so staff choose that piece again. */
export function withoutUnit(chosen: UnitChoices, unitId: string | null | undefined): UnitChoices {
  if (!unitId) return chosen
  const kept = Object.entries(chosen).filter(([, u]) => u.unitId !== unitId)
  return kept.length === Object.keys(chosen).length ? chosen : Object.fromEntries(kept)
}

/** The form field a piece's scan box answers to. */
export const unitFieldName = (key: string) => `unit-${key}`

/** Which piece already has this unit, other than `key`. */
export function pieceHolding(chosen: UnitChoices, pieces: readonly UnitPiece[], unitId: string, key: string): UnitPiece | null {
  return pieces.find((p) => p.key !== key && chosen[p.key]?.unitId === unitId) ?? null
}

/** Unit ids already chosen on other pieces, so the list leaves them out. */
export function takenElsewhere(chosen: UnitChoices, key: string): ReadonlySet<string> {
  return new Set(Object.entries(chosen).filter(([k]) => k !== key).map(([, u]) => u.unitId))
}

const pieceName = (p: UnitPiece) => `${p.itemName} (unit ${p.index} of ${p.count})`

/** One problem per piece without a unit; the save is blocked until none are left. */
export function missingUnitProblems(pieces: readonly UnitPiece[], chosen: UnitChoices): FieldProblem[] {
  return pieces.filter((p) => !chosen[p.key]).map((p) => ({
    field: unitFieldName(p.key),
    message: `${pieceName(p)} has no unit. Scan it or choose it from the list.`,
  }))
}

/** The unit ids for one product, in piece order, as the server takes them. */
export function unitIdsFor(itemId: string, pieces: readonly UnitPiece[], chosen: UnitChoices): string[] {
  return pieces.filter((p) => p.itemId === itemId).map((p) => chosen[p.key]?.unitId).filter((id): id is string => Boolean(id))
}

/** Every chosen unit id, in piece order. */
export function allUnitIds(pieces: readonly UnitPiece[], chosen: UnitChoices): string[] {
  return pieces.map((p) => chosen[p.key]?.unitId).filter((id): id is string => Boolean(id))
}

export type UnitRefusal = {
  reason?: string; name?: string; needed?: number; unit_label?: string; status?: string
  order_no?: number | null; product?: string
  /** The refused unit, so its box can be cleared. */
  unit_id?: string | null
}

const UNIT_REASONS: ReadonlySet<string> = new Set(['unit_needed', 'unit_unavailable', 'unit_not_found', 'wrong_product', 'unit_repeated', 'choose_unit'])

/** True when the server refused because of a unit (166). */
export const isUnitRefusal = (r: UnitRefusal | null | undefined): boolean => Boolean(r?.reason && UNIT_REASONS.has(r.reason))

/** Plain wording for a unit refusal from New Order or accepting a request. */
export function unitRefusalMessage(r: UnitRefusal): string {
  switch (r.reason) {
    case 'unit_needed': return `Set the unit for every ${r.name ?? 'item'} first. Scan it or choose it from the list.`
    case 'unit_unavailable':
      return r.order_no != null
        ? `${r.unit_label ?? 'That unit'} is already on order #${r.order_no}. Choose another unit.`
        : `${r.unit_label ?? 'That unit'} is ${r.status ?? 'not available'}, so it can’t go on an order. Choose another unit.`
    case 'unit_not_found': return 'One of the units isn’t at this pharmacy any more. Choose it again.'
    case 'wrong_product': return `${r.unit_label ?? 'That unit'} is a ${r.product ?? 'different product'}, not the item it was chosen for.`
    case 'unit_repeated': return 'The same unit is chosen twice. Choose a different unit for one of them.'
    case 'choose_unit': return 'Scan or choose the unit for this item.'
    default: return 'Couldn’t set the units. Please try again.'
  }
}

/** "In since Feb 2025", or "Held for this order" for a unit the order already holds. */
export function choiceNote(c: { in_since: string | null; held_here: boolean }): string {
  if (c.held_here) return 'Held for this order'
  if (!c.in_since) return ''
  const [y, m] = c.in_since.split('-').map(Number)
  if (!y || !m) return ''
  const month = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  return `In since ${month} ${y}`
}

/** The second line of a choice: serial and condition, or that no serial is recorded. */
export function choiceDetail(c: { asset_tag: string | null; serial_number: string | null; condition_notes: string | null }): string {
  const serial = c.serial_number?.trim()
  const parts = [
    serial ? (c.asset_tag ? `SN ${serial}` : 'No tag') : 'No serial recorded',
    c.condition_notes?.trim() || null,
  ]
  return parts.filter(Boolean).join(' · ')
}
