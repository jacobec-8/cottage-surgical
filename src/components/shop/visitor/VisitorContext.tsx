'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { publicSupabase } from '../../../lib/publicSupabase'
import {
  EMPTY_VISITOR, LOCATION_CHOOSER, readStoreParam, withoutStoreParam,
  type FulfillmentChoice, type ItemOffer, type Visitor, type VisitorPharmacy,
} from '../../../lib/locationChooser'
import ChooseLocation from './ChooseLocation'
import FindPharmacy, { type FinderItem } from './FindPharmacy'

// The ZIP lasts across visits; the pharmacy lasts for this visit (board rule 2).
const ZIP_KEY = 'visitor_zip_v1'
const PHARMACY_KEY = 'visitor_pharmacy_v1'

type Ctx = {
  enabled: boolean
  /** The saved choices have been read (the prompt waits for this). */
  loaded: boolean
  visitor: Visitor
  setZip: (zip: string) => void
  confirmZip: () => void
  dismissPrompt: () => void
  choosePharmacy: (pharmacy: VisitorPharmacy, fulfillment?: FulfillmentChoice) => void
  setFulfillment: (fulfillment: FulfillmentChoice) => void
  openChooser: () => void
  openFinder: (item: FinderItem | null) => void
}

const OFF: Ctx = {
  enabled: false, loaded: false, visitor: EMPTY_VISITOR,
  setZip: () => {}, confirmZip: () => {}, dismissPrompt: () => {}, choosePharmacy: () => {},
  setFulfillment: () => {}, openChooser: () => {}, openFinder: () => {},
}

const VisitorContext = createContext<Ctx>(OFF)

function read<T>(storage: () => Storage, key: string): Partial<T> {
  try {
    const raw = storage().getItem(key)
    return raw ? (JSON.parse(raw) as Partial<T>) : {}
  } catch {
    return {}
  }
}

function write(storage: () => Storage, key: string, value: unknown) {
  try {
    storage().setItem(key, JSON.stringify(value))
  } catch {
    // Private windows can refuse storage; the choice just won't outlast this page.
  }
}

export function VisitorProvider({ children }: { children: ReactNode }) {
  if (!LOCATION_CHOOSER) return <>{children}</>
  return <VisitorProviderOn>{children}</VisitorProviderOn>
}

function VisitorProviderOn({ children }: { children: ReactNode }) {
  const [visitor, setVisitor] = useState<Visitor>(EMPTY_VISITOR)
  const [loaded, setLoaded] = useState(false)
  const [chooserOpen, setChooserOpen] = useState(false)
  const [finder, setFinder] = useState<{ open: boolean; item: FinderItem | null }>({ open: false, item: null })

  // Saved choices first, then a pharmacy link in the address, then a ZIP guess.
  useEffect(() => {
    const saved: Visitor = {
      ...EMPTY_VISITOR,
      ...read<Visitor>(() => localStorage, ZIP_KEY),
      ...read<Visitor>(() => sessionStorage, PHARMACY_KEY),
    }
    setVisitor(saved)
    setLoaded(true)

    const link = readStoreParam(window.location.search)
    if (link) {
      window.history.replaceState(window.history.state, '', withoutStoreParam(window.location.pathname, window.location.search))
      void publicSupabase.from('website_locations').select('id,slug,name,phone').eq('slug', link.slug).maybeSingle()
        .then(({ data, error }) => {
          if (error) { console.error('Pharmacy link could not be read:', error.message); return }
          if (!data) return
          const pharmacy = data as VisitorPharmacy
          setVisitor((v) => ({ ...v, pharmacy, entry: link.entry, referredId: pharmacy.id }))
        })
    }

    if (!saved.zip) {
      void fetch('/api/visitor-zip').then((r) => (r.ok ? r.json() : null)).then((body: { zip: string | null } | null) => {
        if (body?.zip) setVisitor((v) => (v.zip ? v : { ...v, zip: body.zip, zipConfirmed: false }))
      }).catch(() => { /* no guess: the top bar asks for a ZIP instead */ })
    }
  }, [])

  useEffect(() => {
    if (!loaded) return
    write(() => localStorage, ZIP_KEY, { zip: visitor.zip, zipConfirmed: visitor.zipConfirmed, promptSeen: visitor.promptSeen })
    write(() => sessionStorage, PHARMACY_KEY, {
      pharmacy: visitor.pharmacy, entry: visitor.entry, referredId: visitor.referredId, fulfillment: visitor.fulfillment,
    })
  }, [loaded, visitor])

  const setZip = useCallback((zip: string) => setVisitor((v) => ({ ...v, zip, zipConfirmed: true, promptSeen: true, fulfillment: 'delivery' })), [])
  const confirmZip = useCallback(() => setVisitor((v) => ({ ...v, zipConfirmed: true, promptSeen: true })), [])
  const dismissPrompt = useCallback(() => setVisitor((v) => ({ ...v, promptSeen: true })), [])
  const choosePharmacy = useCallback((pharmacy: VisitorPharmacy, fulfillment?: FulfillmentChoice) =>
    setVisitor((v) => ({ ...v, pharmacy, fulfillment: fulfillment ?? v.fulfillment })), [])
  const setFulfillment = useCallback((fulfillment: FulfillmentChoice) => setVisitor((v) => ({ ...v, fulfillment })), [])

  const value = useMemo<Ctx>(() => ({
    enabled: true, loaded, visitor, setZip, confirmZip, dismissPrompt, choosePharmacy, setFulfillment,
    openChooser: () => setChooserOpen(true),
    openFinder: (item) => setFinder({ open: true, item }),
  }), [loaded, visitor, setZip, confirmZip, dismissPrompt, choosePharmacy, setFulfillment])

  return (
    <VisitorContext.Provider value={value}>
      {children}
      <ChooseLocation open={chooserOpen} onClose={() => setChooserOpen(false)} />
      <FindPharmacy open={finder.open} item={finder.item} onClose={() => setFinder((f) => ({ ...f, open: false }))} />
    </VisitorContext.Provider>
  )
}

export function useVisitor(): Ctx {
  return useContext(VisitorContext)
}

/** One product's pharmacies for a ZIP (website_item_offer, 168). itemId null lists pharmacies only. */
export function useItemOffer(itemId: string | null, zip: string | null, preferredId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['website_item_offer', itemId, zip, preferredId],
    enabled: LOCATION_CHOOSER && enabled,
    staleTime: 30_000,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const { data, error } = await publicSupabase.rpc('website_item_offer', { p_item: itemId, p_zip: zip, p_preferred: preferredId })
      if (error) throw error
      return data as ItemOffer
    },
  })
}
