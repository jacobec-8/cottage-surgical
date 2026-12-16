'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { PRODUCT_FIELDS, WEBSITE_PRODUCTS, type PickupLocation, type Product } from '../../lib/shop'
import { publicSupabase } from '../../lib/publicSupabase'
import { withLatestProduct } from '../../lib/cartRefresh'
import { clearCheckoutDraft, forgetCheckoutKeys, forgetPendingCheckout, pendingCheckout } from '../../lib/checkoutSession'
import { addLine, removeLine, setLineQty, setLineWay, type ItemWay, type Way } from '../../lib/cartWays'
import { useVisitor } from './visitor/VisitorContext'

type CartMode = 'rent' | 'purchase'
export type CartItem = {
  id: string
  name: string
  image_url: string | null
  category: string
  mode: CartMode
  price: number
  pickup_price: number | null
  delivery_price: number | null
  qty: number
  pickup_enabled: boolean
  delivery_enabled: boolean
  same_day_pickup: boolean
  pickup_locations: PickupLocation[]
  /** How this line is received (cart per item board); unset means delivery. */
  way?: ItemWay
  pickup_location_id?: string | null
  pickup_location_name?: string | null
}

type Ctx = {
  items: CartItem[]
  /** False until the saved cart is read, so an empty list isn't mistaken for an empty cart. */
  hydrated: boolean
  open: boolean
  setOpen: (o: boolean) => void
  add: (i: Omit<CartItem, 'qty'>) => void
  setQty: (id: string, mode: CartMode, qty: number) => void
  /** One line, by lineKey: its quantity, removal, and its way. */
  setLineQty: (key: string, qty: number) => void
  removeLine: (key: string) => void
  setLineWay: (key: string, way: Way) => void
  remove: (id: string, mode: CartMode) => void
  clear: () => void
  count: number
}

const CartContext = createContext<Ctx | null>(null)
const KEY = 'cs_cart_v1'

function sanitizeCart(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return []

  return raw
    .filter((item): item is CartItem => {
      if (!item || typeof item !== 'object') return false
      const cartItem = item as Partial<CartItem>
      return (
        typeof cartItem.id === 'string' &&
        typeof cartItem.name === 'string' &&
        typeof cartItem.category === 'string' &&
        typeof cartItem.price === 'number' &&
        Number.isFinite(cartItem.price) &&
        (cartItem.mode === 'rent' || cartItem.mode === 'purchase')
      )
    })
    .map((item) => ({
      ...item,
      image_url: typeof item.image_url === 'string' ? item.image_url : null,
      qty: Math.min(Math.max(1, Number(item.qty) || 1), 20),
      pickup_enabled: item.pickup_enabled === true,
      delivery_enabled: item.delivery_enabled !== false,
      same_day_pickup: item.same_day_pickup === true,
      pickup_locations: Array.isArray(item.pickup_locations) ? item.pickup_locations : [],
      way: item.way === 'pickup' || item.way === 'delivery' ? item.way : undefined,
      pickup_location_id: typeof item.pickup_location_id === 'string' ? item.pickup_location_id : null,
      pickup_location_name: typeof item.pickup_location_name === 'string' ? item.pickup_location_name : null,
      pickup_price: typeof item.pickup_price === 'number' ? item.pickup_price : item.price,
      delivery_price: typeof item.delivery_price === 'number' ? item.delivery_price : item.price,
    }))
}

export function CartProvider({ children }: { children: ReactNode }) {
  // Always render the same initial cart on the server and the browser. Reading
  // localStorage in a state initializer creates a hydration mismatch and can
  // let the first persistence effect erase a visitor's saved cart.
  const [items, setItems] = useState<CartItem[]>([])
  const [hydrated, setHydrated] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    try {
      setItems(sanitizeCart(JSON.parse(window.localStorage.getItem(KEY) || '[]')))
    } catch {
      setItems([])
    }
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(KEY, JSON.stringify(items))
    } catch {
      /* ignore */
    }
  }, [hydrated, items])

  // Availability can change while a cart sits open or saved: staff turn pickup
  // on or off, change prices or pickup stores. Re-read the storefront fields
  // after hydration, every time the cart opens, and when the tab regains focus.
  const itemsRef = useRef(items)
  useEffect(() => { itemsRef.current = items }, [items])
  const refreshFromStore = useCallback(() => {
    const itemIds = [...new Set(itemsRef.current.map((item) => item.id))]
    if (itemIds.length === 0) return
    void publicSupabase.from(WEBSITE_PRODUCTS).select(PRODUCT_FIELDS)
      .in('id', itemIds)
      .then(({ data, error }) => {
        if (error || !data) return
        const products = new Map((data as unknown as Product[]).map((product) => [product.id, product]))
        setItems((current) => current.map((item) => {
          const product = products.get(item.id)
          return product ? withLatestProduct(item, product) : item
        }))
      })
  }, [])
  useEffect(() => { if (hydrated) refreshFromStore() }, [hydrated, refreshFromStore])
  useEffect(() => { if (hydrated && open) refreshFromStore() }, [hydrated, open, refreshFromStore])
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') refreshFromStore() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refreshFromStore])

  // A rental and a purchase paid together (128): the cart stays until Stripe confirms
  // payment. Paid, then closed the tab before the confirmation page: empty the cart so
  // the same order isn't placed twice.
  useEffect(() => {
    if (!hydrated) return
    const ref = pendingCheckout()
    if (!ref) return
    void publicSupabase.rpc('verify_stripe_payment', { p_order_id: ref }).then(({ data, error }) => {
      if (error || !data?.ok) return // Couldn't tell; ask again next visit.
      if (!data.paid && data.state) return // Still open in Stripe; they may yet pay.
      if (pendingCheckout() !== ref) return // A newer checkout has started since.
      if (data.paid) {
        setItems([])
        clearCheckoutDraft()
      }
      // Paid, or the order was closed without payment: either way it is settled.
      forgetPendingCheckout()
      forgetCheckoutKeys()
    }, () => { /* Offline: ask again next visit. */ })
  }, [hydrated])

  // A line is the product, rent or buy, and its way (cartWays): the same product
  // picked up and delivered stays two lines.
  const { enabled: located, visitor } = useVisitor()
  const add: Ctx['add'] = (i) => {
    // An item added without a way (product grid, Goes well with) that can only be picked up
    // goes to the visitor's pharmacy when that pharmacy offers it.
    const mine = located && !i.way && !i.delivery_enabled ? i.pickup_locations.find((l) => l.id === visitor.pharmacy?.id) : undefined
    const line = mine ? { ...i, way: 'pickup' as const, pickup_location_id: mine.id, pickup_location_name: mine.name } : i
    setItems((cur) => addLine(cur, line))
    setOpen(true)
  }
  const setLineQtyFn: Ctx['setLineQty'] = (key, qty) => setItems((cur) => setLineQty(cur, key, qty))
  const removeLineFn: Ctx['removeLine'] = (key) => setItems((cur) => removeLine(cur, key))
  const setLineWayFn: Ctx['setLineWay'] = (key, way) => setItems((cur) => setLineWay(cur, key, way))
  const setQty: Ctx['setQty'] = (id, mode, qty) =>
    setItems((cur) =>
      cur.map((c) => (c.id === id && c.mode === mode ? { ...c, qty: Math.min(Math.max(1, qty), 20) } : c)),
    )
  const remove: Ctx['remove'] = (id, mode) => setItems((cur) => cur.filter((c) => !(c.id === id && c.mode === mode)))
  // Saved at once, not on the next render: checkout empties the cart right before
  // leaving for Stripe, and the page may be gone before the save effect runs.
  const clear = () => {
    setItems([])
    try { window.localStorage.setItem(KEY, '[]') } catch { /* ignore */ }
  }
  const count = items.reduce((n, c) => n + c.qty, 0)

  return (
    <CartContext.Provider value={{ items, hydrated, open, setOpen, add, setQty, remove, clear, count, setLineQty: setLineQtyFn, removeLine: removeLineFn, setLineWay: setLineWayFn }}>
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const c = useContext(CartContext)
  if (!c) throw new Error('useCart must be used within CartProvider')
  return c
}
