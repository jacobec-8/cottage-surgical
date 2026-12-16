// Each cart line keeps its own way to get it: delivered, or picked up at one
// pharmacy (cart per item board, 2026-12-15). The cart and checkout group lines
// by way, so they always say the same thing. Every function returns a new list.

export type ItemWay = 'delivery' | 'pickup'

/** The cart fields these rules read; CartItem has all of them. */
export type WayItem = {
  id: string
  mode: 'rent' | 'purchase'
  qty: number
  delivery_enabled: boolean
  pickup_locations: ReadonlyArray<{ id: string; name: string }>
  way?: ItemWay
  pickup_location_id?: string | null
  pickup_location_name?: string | null
}

export type Way =
  | { method: 'delivery' }
  | { method: 'pickup'; locationId: string; locationName: string }

const MAX_QTY = 20

/** The way a line is received: its own choice, else delivery, else pickup when it can only be picked up. */
export function effectiveWay(item: WayItem): Way {
  if (item.way === 'pickup' && item.pickup_location_id) {
    return { method: 'pickup', locationId: item.pickup_location_id, locationName: item.pickup_location_name ?? '' }
  }
  if (!item.delivery_enabled && item.pickup_locations[0]) {
    return { method: 'pickup', locationId: item.pickup_locations[0].id, locationName: item.pickup_locations[0].name }
  }
  return { method: 'delivery' }
}

export function wayKey(way: Way): string {
  return way.method === 'pickup' ? `pickup:${way.locationId}` : 'delivery'
}

export function lineKey(item: WayItem): string {
  return `${item.id}|${item.mode}|${wayKey(effectiveWay(item))}`
}

function withWay<T extends WayItem>(item: T, way: Way): T {
  return way.method === 'pickup'
    ? { ...item, way: 'pickup', pickup_location_id: way.locationId, pickup_location_name: way.locationName }
    : { ...item, way: 'delivery', pickup_location_id: null, pickup_location_name: null }
}

/** Same product, same way: one more on that line. Otherwise a new line. */
export function addLine<T extends WayItem>(items: readonly T[], item: Omit<T, 'qty'> & { qty?: number }): T[] {
  const added = { ...item, qty: item.qty ?? 1 } as T
  const key = lineKey(added)
  if (items.some((line) => lineKey(line) === key)) {
    return items.map((line) => (lineKey(line) === key ? { ...line, qty: Math.min(line.qty + added.qty, MAX_QTY) } : line))
  }
  return [...items, added]
}

export function setLineQty<T extends WayItem>(items: readonly T[], key: string, qty: number): T[] {
  return items.map((line) => (lineKey(line) === key ? { ...line, qty: Math.min(Math.max(1, qty), MAX_QTY) } : line))
}

export function removeLine<T extends WayItem>(items: readonly T[], key: string): T[] {
  return items.filter((line) => lineKey(line) !== key)
}

/** Moves one line to another way; a line already going that way takes its quantity. */
export function setLineWay<T extends WayItem>(items: readonly T[], key: string, way: Way): T[] {
  const line = items.find((item) => lineKey(item) === key)
  if (!line) return [...items]
  const moved = withWay(line, way)
  const target = lineKey(moved)
  if (target === key) return [...items]
  // Joins a line already going that way; otherwise stays where it was in the cart.
  if (items.some((item) => lineKey(item) === target)) {
    return removeLine(items, key).map((item) => (lineKey(item) === target ? { ...item, qty: Math.min(item.qty + line.qty, MAX_QTY) } : item))
  }
  return items.map((item) => (lineKey(item) === key ? moved : item))
}

export type CartGroup<T extends WayItem> = { key: string; way: Way; items: T[] }

/** Lines grouped by way: delivery first, then each pickup pharmacy by name. */
export function cartGroups<T extends WayItem>(items: readonly T[]): CartGroup<T>[] {
  const groups = new Map<string, CartGroup<T>>()
  for (const item of items) {
    const way = effectiveWay(item)
    const key = wayKey(way)
    const group = groups.get(key) ?? { key, way, items: [] }
    groups.set(key, { ...group, items: [...group.items, item] })
  }
  const name = (g: CartGroup<T>) => (g.way.method === 'pickup' ? g.way.locationName : '')
  return [...groups.values()].sort((a, b) =>
    a.way.method === b.way.method ? name(a).localeCompare(name(b)) : a.way.method === 'delivery' ? -1 : 1)
}
