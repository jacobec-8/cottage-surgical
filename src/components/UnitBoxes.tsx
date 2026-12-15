'use client'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Pencil } from 'lucide-react'
import { Checked } from './SaveForm'
import UnitChoiceList from './UnitChoiceList'
import { findOrderUnit, type UnitChoice } from '../lib/orderUnits'
import { pieceHolding, takenElsewhere, unitFieldName, withChoice, type ChosenUnit, type UnitChoices, type UnitPiece } from '../lib/unitPicks'
import { scanRefusal } from '../screens/orders/unitScan'

type Shared = {
  locationId: string
  /** The request being accepted, so its held units can be chosen; null on New Order. */
  orderId: string | null
  placeName?: string | null
  /** Every piece on the order, so one unit can't be set twice. */
  allPieces: readonly UnitPiece[]
  chosen: UnitChoices
  onChoose: (key: string, unit: ChosenUnit | null) => void
}

/**
 * One box per piece of a unit-tracked item (166): scan or type the asset tag
 * or serial, or choose from the list. The form's own check blocks saving
 * while any box is empty; a scanner's Enter fills the box, never saves.
 */
export default function UnitBoxes({ pieces, className = '', ...shared }: Shared & { pieces: readonly UnitPiece[]; className?: string }) {
  // The newest choices, updated the moment a box takes a unit: two quick scans of
  // the same tag can't both land before the screen redraws.
  const { chosen, allPieces, onChoose } = shared
  const latest = useRef(chosen)
  useEffect(() => { latest.current = chosen }, [chosen])
  // Sets the unit, or names the piece that already has it.
  const claim = useCallback((key: string, unit: ChosenUnit): UnitPiece | null => {
    const other = pieceHolding(latest.current, allPieces, unit.unitId, key)
    if (other) return other
    latest.current = withChoice(latest.current, key, unit)
    onChoose(key, unit)
    return null
  }, [allPieces, onChoose])
  if (pieces.length === 0) return null
  return (
    <div className={`grid gap-1.5 ${className}`}>
      {pieces.map((piece) => <UnitBox key={piece.key} piece={piece} claim={claim} {...shared} />)}
    </div>
  )
}

const HOW: Record<ChosenUnit['how'], string> = { scanned: 'Scanned', list: 'From list' }

type Claim = (key: string, unit: ChosenUnit) => UnitPiece | null

function UnitBox({ piece, locationId, orderId, placeName, chosen, onChoose, claim }: Shared & { piece: UnitPiece; claim: Claim }) {
  const current = chosen[piece.key]
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [looking, setLooking] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [focusInput, setFocusInput] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const label = `Unit ${piece.index} of ${piece.count}`
  const what = `${piece.itemName}, ${label.toLowerCase()}`

  useEffect(() => {
    if (focusInput && !current) { input.current?.focus(); setFocusInput(false) }
  }, [focusInput, current])

  // A unit already on another box of this order can't be set again.
  const take = useCallback((unit: ChosenUnit): boolean => {
    const other = claim(piece.key, unit)
    if (other) {
      setError(`${unit.label} is already on ${other.itemName} (unit ${other.index} of ${other.count}).`)
      return false
    }
    setError('')
    setCode('')
    return true
  }, [claim, piece.key])

  // After a refusal the cursor stays in the box with the code selected, so the next scan replaces it.
  const keepScanning = () => { input.current?.focus(); input.current?.select() }

  /** Looks up the typed code; `then` is a Save button clicked meanwhile, pressed again once the unit is set. */
  const lookup = async (then?: HTMLButtonElement | null) => {
    const value = code.trim()
    if (!value || looking) return
    setLooking(true)
    setError('')
    try {
      const found = await findOrderUnit(locationId, piece.itemId, value, orderId)
      if (!found.ok || !found.unit_id) {
        setError(scanRefusal(found))
        keepScanning()
        return
      }
      const set = take({ unitId: found.unit_id, label: found.unit_label ?? value, serial: found.serial_number ?? null, how: 'scanned' })
      // Wait for the screen to show the unit, so the form's check sees it.
      if (!set) keepScanning()
      if (set && then?.form) setTimeout(() => then.form?.requestSubmit(then), 0)
    } catch (lookupError) {
      setError((lookupError as Error).message)
      keepScanning()
    } finally {
      setLooking(false)
    }
  }

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    // A scanner ends with Enter: fill this box, never submit the order.
    event.preventDefault()
    event.stopPropagation()
    void lookup()
  }

  const pick = (choice: UnitChoice) => {
    if (take({ unitId: choice.unit_id, label: choice.unit_label, serial: choice.serial_number, how: 'list' })) setListOpen(false)
  }
  const closeList = useCallback(() => setListOpen(false), [])

  if (current) {
    const serial = current.serial && current.serial !== current.label ? current.serial : null
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="w-20 shrink-0 text-xs text-slate-500">{label}</span>
        <button type="button" aria-label={`Change the unit for ${what}`}
          onClick={() => { onChoose(piece.key, null); setFocusInput(true) }}
          className="group inline-flex items-center gap-2 rounded-lg px-1 py-0.5 hover:bg-blue-50">
          <span className="font-medium text-slate-900">{current.label}</span>
          {serial && <span className="text-slate-500">SN {serial}</span>}
          <Pencil size={12} className="text-slate-400 group-hover:text-blue-600" aria-hidden="true" />
        </button>
        <span className="rounded-full bg-slate-100 px-2 py-px text-[11px] text-slate-500">{HOW[current.how]}</span>
      </div>
    )
  }

  return (
    <div ref={box} className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-20 shrink-0 text-xs text-slate-500">{label}</span>
        <Checked name={unitFieldName(piece.key)} message={false}>
          <input ref={input} value={code} aria-label={`Asset tag or serial for ${what}`} placeholder="Scan or type tag or serial"
            autoComplete="off" readOnly={looking} aria-busy={looking || undefined}
            onChange={(e) => { setCode(e.target.value); setError('') }} onKeyDown={keyDown}
            onBlur={(e) => {
              const next = e.relatedTarget as HTMLElement | null
              if (box.current?.contains(next)) return
              void lookup(next instanceof HTMLButtonElement && next.type === 'submit' ? next : null)
            }}
            className="w-48 max-w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 read-only:bg-slate-50" />
        </Checked>
        <span className="text-xs text-slate-400">or</span>
        <button type="button" aria-expanded={listOpen} onClick={() => setListOpen((open) => !open)}
          className={`rounded-lg border bg-white px-2 py-1 text-sm text-slate-700 hover:bg-slate-50 ${listOpen ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-300'}`}>
          Choose from list {listOpen ? '▴' : '▾'}
        </button>
        {looking && <span className="text-xs text-slate-500">Looking up…</span>}
      </div>
      {error && <p role="alert" className="pl-[5.375rem] text-xs text-red-700">{error}</p>}
      {listOpen && (
        <div className="pl-[5.375rem]">
          <UnitChoiceList locationId={locationId} itemId={piece.itemId} itemName={piece.itemName} orderId={orderId} placeName={placeName}
            exclude={takenElsewhere(chosen, piece.key)} onPick={pick} onClose={closeList} />
        </div>
      )}
    </div>
  )
}
