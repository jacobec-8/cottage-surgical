// The equipment on an order in a few words: the first item, then how many more units.

export type OrderLines = readonly { quantity: number; equipment: { name: string } | null }[]

/** "Hospital bed", or "Hospital bed +2" when more units go with it. */
export function itemLabel(lines: OrderLines): string {
  const first = lines[0]?.equipment?.name ?? 'Equipment'
  const units = lines.reduce((sum, l) => sum + Math.max(1, l.quantity), 0)
  return units > 1 ? `${first} +${units - 1}` : first
}
