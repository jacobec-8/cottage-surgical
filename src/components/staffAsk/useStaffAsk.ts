'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { answerIntent, storeToday, type AskOrder, type StaffAnswer } from '../../lib/staffAsk/answer'
import type { StaffFocus, StaffIntent } from '../../lib/staffAsk/intent'

// The staff Ask conversation. The server only classifies the question; the
// orders are read here, as the signed-in staff member, so the database's own
// rules decide what they can see. "It" and "he" are filled in here from what
// was last discussed, so no customer name is ever sent to the AI. Nothing is
// kept once the tab closes.

export type StaffTurn =
  | { readonly id: number; readonly role: 'user'; readonly text: string }
  | { readonly id: number; readonly role: 'assistant'; readonly answer: StaffAnswer; readonly intent: StaffIntent }

type ApiResponse = { success: true; data: StaffIntent } | { success: false; error: string }
type Scope = { orderId?: string | null; customerId?: string | null }

const ASK_SELECT =
  'id,order_no,order_type,status,payment_status,created_at,closed_at,' +
  'location:pickup_locations!rental_orders_location_id_fkey(name),' +
  'customer:customers(id,full_name,phone,address_city),' +
  'rental_line_items(quantity,is_active,equipment:equipment_items(name)),' +
  'deliveries(leg_type,status,scheduled_date,window_label,completed_at,driver:drivers!deliveries_driver_id_fkey(first_name,last_name)),' +
  'recurring_charges(amount,status,next_due_date,last_billed_on),' +
  'rental_agreement:rental_agreements(required,accepted_at)'
const OPEN_LIMIT = 2000
const LOOKUP_LIMIT = 500
const FALLBACK = 'Ask can’t answer right now. Please try again shortly.'

export type StaffAskOptions = { locationId: string | null; storeName: string; showMoney: boolean }

/** Escapes a name for a PostgREST ilike pattern. */
const likeWord = (w: string) => `%${w.replace(/[%_\\,()]/g, '')}%`

export function useStaffAsk({ locationId, storeName, showMoney }: StaffAskOptions) {
  const [turns, setTurns] = useState<readonly StaffTurn[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busyRef = useRef(false)
  const focus = useRef<StaffFocus | null>(null)
  const ids = useRef(0)

  // A different store is a different conversation.
  useEffect(() => {
    setTurns([])
    setError(null)
    focus.current = null
  }, [locationId])

  /** All open orders, plus every order for the asked number or customer, at this store. */
  const loadOrders = useCallback(async (intent: StaffIntent, scope: Scope): Promise<{ orders: AskOrder[]; capped: boolean }> => {
    const base = () => {
      const q = supabase.from('rental_orders').select(ASK_SELECT)
      return locationId ? q.eq('location_id', locationId) : q
    }
    const run = async (q: ReturnType<typeof base>): Promise<AskOrder[]> => {
      const { data, error: loadError } = await q.overrideTypes<AskOrder[], { merge: false }>()
      if (loadError) throw loadError
      return data
    }
    const lookups: Promise<AskOrder[]>[] = [run(base().not('status', 'in', '(closed,cancelled)').order('created_at', { ascending: false }).limit(OPEN_LIMIT))]
    if (intent.order_no) lookups.push(run(base().eq('order_no', intent.order_no).limit(20)))
    if (scope.orderId) lookups.push(run(base().eq('id', scope.orderId)))
    if (scope.customerId) lookups.push(run(base().eq('customer_id', scope.customerId).order('created_at', { ascending: false }).limit(LOOKUP_LIMIT)))
    if (intent.intent === 'recent_closed') lookups.push(run(base().eq('status', 'closed').order('closed_at', { ascending: false, nullsFirst: false }).limit(20)))
    if (intent.customer && !scope.customerId) {
      const words = intent.customer.split(/\s+/).filter((w) => w.length > 1).slice(0, 4)
      let customers = supabase.from('customers').select('id').limit(25)
      for (const w of words) customers = customers.ilike('full_name', likeWord(w))
      if (locationId) customers = customers.eq('location_id', locationId)
      const { data: found, error: customerError } = await customers
      if (customerError) throw customerError
      const idsFound = (found ?? []).map((c) => c.id as string)
      if (idsFound.length) lookups.push(run(base().in('customer_id', idsFound).order('created_at', { ascending: false }).limit(LOOKUP_LIMIT)))
    }
    const [open, ...rest] = await Promise.all(lookups)
    const orders = [...new Map([...open, ...rest.flat()].map((o) => [o.id, o])).values()]
    return { orders, capped: open.length >= OPEN_LIMIT }
  }, [locationId])

  const respond = useCallback((intent: StaffIntent, orders: AskOrder[], capped: boolean, scope: Scope) => {
    const found = answerIntent(intent, orders, { today: storeToday(), showMoney, storeName, allStores: !locationId, ...scope })
    const answer = capped ? { ...found, text: `${found.text} (Looked at the newest ${OPEN_LIMIT} open orders.)` } : found
    if (answer.focus) focus.current = answer.focus
    setTurns((previous) => [...previous.slice(-30), { id: ++ids.current, role: 'assistant', answer, intent }])
  }, [showMoney, storeName, locationId])

  const run = useCallback(async (label: string, work: () => Promise<void>): Promise<boolean> => {
    if (busyRef.current) return false
    busyRef.current = true
    const asked: StaffTurn = { id: ++ids.current, role: 'user', text: label }
    setTurns((previous) => [...previous, asked])
    setError(null)
    setBusy(true)
    try {
      await work()
      return true
    } catch (failure) {
      // The question comes back out so a retry doesn't repeat it in the log.
      setTurns((previous) => previous.filter((t) => t.id !== asked.id))
      setError(failure instanceof Error && failure.message ? failure.message : FALLBACK)
      return false
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [])

  const ask = useCallback((text: string): Promise<boolean> => {
    const question = text.trim().slice(0, 300)
    if (!question) return Promise.resolve(false)
    return run(question, async () => {
      const { data: session } = await supabase.auth.getSession()
      const token = session.session?.access_token
      if (!token) throw new Error('Sign in again to use Ask.')
      const response = await fetch('/api/staff-ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ question, has_focus: focus.current !== null, location_id: locationId }),
      })
      const body = (await response.json().catch(() => null)) as ApiResponse | null
      if (!body || 'error' in body || !body.success) throw new Error(body && 'error' in body ? body.error : FALLBACK)
      // "It" / "he": the app fills in what was last discussed; the AI never saw it.
      const remembered = body.data.uses_focus ? focus.current : null
      const intent: StaffIntent = remembered ? { ...body.data, order_no: remembered.order_id ? null : remembered.order_no } : body.data
      const scope: Scope = remembered ? { orderId: remembered.order_id, customerId: remembered.order_id ? null : remembered.customer_id } : {}
      const { orders, capped } = await loadOrders(intent, scope)
      respond(intent, orders, capped, scope)
    })
  }, [run, loadOrders, respond, locationId])

  /** Picking one of several customers with the same name answers without asking the AI again. */
  const pickCustomer = useCallback((intent: StaffIntent, customerId: string, label: string): Promise<boolean> =>
    run(label, async () => {
      const scope: Scope = { customerId }
      const { orders, capped } = await loadOrders(intent, scope)
      respond(intent, orders, capped, scope)
    }), [run, loadOrders, respond])

  return { turns, busy, error, ask, pickCustomer }
}
