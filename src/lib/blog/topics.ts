// The nine blog topics, in the order the blog home shows them. `folder` is the
// content/blog sub-folder, `tint` matches the shop's category tiles, `match`
// finds the topic's item in the live catalog by name, and `shopQuery` is the
// storefront search the topic's "Shop" link opens.

export type BlogIcon = 'bed' | 'chair' | 'lift' | 'wheel' | 'roll' | 'wound' | 'sock' | 'bench' | 'boot'

export type BlogTopic = {
  readonly folder: string
  readonly label: string
  readonly tint: string
  readonly icon: BlogIcon
  readonly match: RegExp
  readonly shopQuery: string
  readonly shopLabel: string
}

export const BLOG_TOPICS: readonly BlogTopic[] = [
  { folder: 'hospital-beds', label: 'Hospital Beds', tint: '#f3eee6', icon: 'bed', match: /hospital bed/i, shopQuery: 'bed', shopLabel: 'Shop hospital beds' },
  { folder: 'lift-chairs', label: 'Lift Chairs', tint: '#f1ecf4', icon: 'chair', match: /lift chair/i, shopQuery: 'lift chair', shopLabel: 'Shop lift chairs' },
  { folder: 'hoyer-lifts', label: 'Hoyer Lifts', tint: '#e8f1ee', icon: 'lift', match: /hoyer|patient lift/i, shopQuery: 'lift', shopLabel: 'Shop patient lifts' },
  { folder: 'wheelchairs', label: 'Wheelchairs', tint: '#eaf0f8', icon: 'wheel', match: /wheelchair/i, shopQuery: 'wheelchair', shopLabel: 'Shop wheelchairs' },
  { folder: 'rollators', label: 'Rollators', tint: '#eef1f4', icon: 'roll', match: /rollator/i, shopQuery: 'rollator', shopLabel: 'Shop rollators' },
  { folder: 'wound-care', label: 'Wound Care', tint: '#f6ece9', icon: 'wound', match: /wound|gauze|dressing/i, shopQuery: 'wound', shopLabel: 'Shop wound care' },
  { folder: 'compression-stockings', label: 'Compression Stockings', tint: '#ecf0f6', icon: 'sock', match: /compression|stocking/i, shopQuery: 'compression', shopLabel: 'Shop compression stockings' },
  { folder: 'bath-benches', label: 'Bath Benches', tint: '#e9f2f3', icon: 'bench', match: /bath bench|transfer bench|shower chair/i, shopQuery: 'bench', shopLabel: 'Shop bath benches' },
  { folder: 'unna-boots', label: 'Unna Boots', tint: '#f4efe6', icon: 'boot', match: /unna/i, shopQuery: 'unna', shopLabel: 'Shop Unna boots' },
]

export function topicForFolder(folder: string): BlogTopic | null {
  return BLOG_TOPICS.find((t) => t.folder === folder) ?? null
}

// Parts and add-ons share the main item's name ("Hospital Bed Rail"); the card
// should point at the equipment itself.
const ACCESSORY = /\b(rails?|mattress(es)?|cushions?|covers?|bags?|pads?|slings?|batter(y|ies)|parts?|tables?|trays?|baskets?|holders?)\b/i

/** The catalog item a topic's articles point to: in-stock matches first, then catalog order; accessories never. */
export function matchTopicProduct<T extends { name: string; in_stock?: boolean | null }>(topic: BlogTopic, catalog: readonly T[]): T | null {
  const matches = catalog.filter((p) => topic.match.test(p.name) && !ACCESSORY.test(p.name))
  return matches.find((p) => p.in_stock !== false) ?? matches[0] ?? null
}
