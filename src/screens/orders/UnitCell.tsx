'use client'

import { useCallback, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Checked, SaveForm, SubmitButton, useSavePending } from '../../components/SaveForm'
import { unitCodeProblems } from '../../lib/formChecks/operationsChecks'
import { invalidateOrderWorkflow } from '../../lib/workflowKeys'
import { scanRefusal, scanSuccess, type ScanResult } from './unitScan'
import UnitChoiceList from '../../components/UnitChoiceList'
import type { UnitChoice } from '../../lib/orderUnits'

type Args = { code: string; recordSerial: boolean }

/** Where the line's units come from, for "Choose from list" (166). */
type ListSource = { locationId?: string | null; itemId?: string | null; placeName?: string | null }

/** The unit on a line; a pencil next to it scans, types or chooses another one in place. */
export function UnitCell({ lineId, itemName, label, onMessage, ...source }: { lineId: string; itemName: string; label: string | null; onMessage: (msg: string) => void } & ListSource) {
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <button type="button" aria-label={`Change unit for ${itemName}`} onClick={() => { onMessage(''); setOpen(true) }}
        className="group -mx-1 inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 hover:bg-blue-50">
        {label ?? <span className="text-slate-300">—</span>}
        <Pencil size={12} className="shrink-0 text-slate-400 group-hover:text-blue-600" />
      </button>
    )
  }
  return <UnitEditor lineId={lineId} itemName={itemName} onMessage={onMessage} done={() => setOpen(false)} {...source} />
}

function UnitEditor({ lineId, itemName, onMessage, done, locationId, itemId, placeName }: { lineId: string; itemName: string; onMessage: (msg: string) => void; done: () => void } & ListSource) {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [code, setCode] = useState('')
  const [recordOn, setRecordOn] = useState<{ code: string; unit: string } | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const closeList = useCallback(() => setListOpen(false), [])
  const scan = useMutation({
    mutationFn: async ({ code: value, recordSerial }: Args) => {
      const { data, error: rpcError } = await supabase.rpc('set_line_unit', { p_line_item_id: lineId, p_code: value, p_record_serial: recordSerial })
      if (rpcError) throw rpcError
      return data as ScanResult | null
    },
  })
  // One form, two submit buttons: Save tries the code as typed; the second
  // button (shown after a refusal) records the code as that unit's serial.
  const save = async (submitter: HTMLElement | null) => {
    const recordSerial = submitter?.getAttribute('name') === 'record-serial' && recordOn !== null
    const value = recordSerial ? recordOn!.code : code
    setRecordOn(null)
    const res = await scan.mutateAsync({ code: value, recordSerial })
    if (!res?.ok) {
      setRecordOn(res?.can_record_serial && res.unit_label ? { code: value, unit: res.unit_label } : null)
      // A scanner types over whatever is selected, so the next scan starts clean.
      input.current?.select()
      // A refusal is a failed save: SaveForm shows it as "Not saved." with the reason.
      throw new Error(scanRefusal(res))
    }
    invalidateOrderWorkflow(qc)
    onMessage(scanSuccess(res))
  }
  // A unit from the list goes through the same check as a scan, by its tag or serial.
  const pickFromList = async (choice: UnitChoice) => {
    const value = choice.asset_tag ?? choice.serial_number
    if (!value) return
    setListOpen(false)
    try {
      const res = await scan.mutateAsync({ code: value, recordSerial: false })
      if (!res?.ok) { onMessage(scanRefusal(res)); return }
      invalidateOrderWorkflow(qc)
      onMessage(scanSuccess(res))
      done()
    } catch (pickError) {
      console.error('set_line_unit from the list failed', { lineId, error: pickError })
      onMessage('Couldn’t change the unit. Please try again.')
    }
  }
  return (
    // A scanner ends with Enter, which submits. SaveForm ignores a second Enter while the first is saving.
    <SaveForm aria-label={`Unit for ${itemName}`} size="compact" onSave={save} validate={() => unitCodeProblems(code)} onSaved={done} savedMessage={null}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done() } }}
      className="flex flex-wrap items-center gap-1.5 font-sans">
      <Checked name="code" message={false}><input ref={input} autoFocus aria-label={`Asset tag or serial for ${itemName}`} placeholder="Scan or type tag or serial" value={code}
        onChange={(e) => { setCode(e.target.value); setRecordOn(null) }}
        className="w-48 max-w-full rounded-lg border border-slate-300 px-2 py-1 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-blue-500" /></Checked>
      <SubmitButton className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50">{(pending) => pending ? 'Saving…' : 'Save'}</SubmitButton>
      {locationId && itemId && (
        <button type="button" aria-expanded={listOpen} onClick={() => setListOpen((v) => !v)}
          className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50">Choose from list {listOpen ? '▴' : '▾'}</button>
      )}
      <CancelButton done={done} />
      {recordOn && (
        <SubmitButton name="record-serial" className="text-left text-xs text-blue-600 hover:underline disabled:opacity-50">
          Save {recordOn.code.trim()} as the serial for {recordOn.unit}
        </SubmitButton>
      )}
      {listOpen && locationId && itemId && (
        <div className="w-full">
          <UnitChoiceList locationId={locationId} itemId={itemId} itemName={itemName} orderId={null} placeName={placeName}
            exclude={new Set()} onPick={(choice) => void pickFromList(choice)} onClose={closeList}
            disabledReason={(c) => (c.asset_tag || c.serial_number ? null : 'No tag or serial')} />
        </div>
      )}
    </SaveForm>
  )
}

function CancelButton({ done }: { done: () => void }) {
  const pending = useSavePending()
  return <button type="button" onClick={done} disabled={pending} className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100">Cancel</button>
}
