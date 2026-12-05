/**
 * Turns the price text owners already wrote ("L. 1,450", "5 ml L. 125 · 10 ml L. 235",
 * "Agotado") into the fields the cart adds up. Used once per site when turning the cart on.
 * Never overwrites a field the owner already set, and skips inventory-linked products.
 */

import type { LandingPageContent } from './page-schema'

export interface CartFieldsFromLabel {
  price?: number
  variants?: { label: string; price: number }[]
  soldOut?: true
}

function toAmount(raw: string): number | null {
  const value = Number(raw.replace(/,/g, ''))
  return Number.isFinite(value) && value >= 0 ? value : null
}

const SIZE_PRICE = /(\d+(?:[.,]\d+)?)\s*ml\s*L\.?\s*(\d[\d,]*(?:\.\d{1,2})?)/gi

/** null = the text is not a plain price ("Desde L. 900", "A convenir"): leave it alone. */
export function cartFieldsFromPriceLabel(label: string | undefined): CartFieldsFromLabel | null {
  const text = label?.trim()
  if (!text) return null
  if (/^agotado$/i.test(text)) return { soldOut: true }

  const single = /^L\.?\s*(\d[\d,]*(?:\.\d{1,2})?)$/i.exec(text)
  if (single) {
    const price = toAmount(single[1])
    return price === null ? null : { price }
  }

  const variants: { label: string; price: number }[] = []
  for (const match of text.matchAll(SIZE_PRICE)) {
    const price = toAmount(match[2])
    if (price === null) return null
    variants.push({ label: `${match[1].replace(',', '.')} ml`, price })
  }
  // Anything left besides separators means the text says more than sizes and prices.
  const rest = text.replace(SIZE_PRICE, '').replace(/[·|/,;\s-]/g, '')
  if (variants.length === 0 || rest.length > 0) return null
  return { variants }
}

export interface CartBackfillChange {
  blockId: string
  name: string
  priceLabel: string
  fields: CartFieldsFromLabel
}

export interface CartBackfillResult {
  content: LandingPageContent
  changes: CartBackfillChange[]
  /** Products with a price text we could not read: the owner sets them by hand. */
  skipped: { blockId: string; name: string; priceLabel: string }[]
}

export function backfillCartFields(content: LandingPageContent): CartBackfillResult {
  const changes: CartBackfillChange[] = []
  const skipped: CartBackfillResult['skipped'] = []
  const blocks = content.blocks.map((block) => {
    if (block.kind !== 'items') return block
    const items = block.items.map((item) => {
      if (item.inventoryProductId) return item
      if (item.price !== undefined || item.variants?.length || item.soldOut !== undefined) return item
      const fields = cartFieldsFromPriceLabel(item.priceLabel)
      if (!fields) {
        if (item.priceLabel) skipped.push({ blockId: block.id, name: item.name, priceLabel: item.priceLabel })
        return item
      }
      changes.push({ blockId: block.id, name: item.name, priceLabel: item.priceLabel ?? '', fields })
      return { ...item, ...fields }
    })
    return { ...block, items }
  })
  return { content: { ...content, blocks }, changes, skipped }
}
