/**
 * Saldo vivo de un site. El precio público sale de aquí, no del JSON publicado.
 */

import type { LandingPageContent } from './page-schema'

/** unidad: stock counts pieces. ml: stock counts the ml left in the open bottle(s). */
export type InventoryUnit = 'unidad' | 'ml'

/** Price per decant size in lempiras, keyed by ml: { "5": 325, "10": 640 }. */
export type DecantPrices = Record<string, number>

export interface InventoryProductView {
  id: string
  nombre: string
  sku: string
  precio: number
  stockActual: number
  stockMinimo: number
  imageUrl: string | null
  low: boolean
  unit: InventoryUnit
  bottleMl: number | null
  costPerMl: number | null
  decantPrices: DecantPrices
}

export interface PublicInventoryOffer {
  precio: number
  stockActual: number
  unit?: InventoryUnit
  decantPrices?: DecantPrices
}

export interface InventoryProductRow {
  id: string
  nombre: string
  sku: string
  precio: number | string
  stock_actual: number
  stock_minimo: number
  image_url?: string | null
  unit?: string | null
  bottle_ml?: number | null
  cost_per_ml?: number | string | null
  decant_prices?: unknown
}

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

/** Keeps only positive integer sizes with a non-negative price. */
export function normalizeDecantPrices(raw: unknown): DecantPrices {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: DecantPrices = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const ml = Number(key)
    const price = toNumber(value as number | string)
    if (Number.isInteger(ml) && ml > 0 && price !== null && price >= 0) out[String(ml)] = price
  }
  return out
}

/** Decant sizes in ml, smallest first. */
export function decantSizes(prices: DecantPrices): number[] {
  return Object.keys(prices)
    .map(Number)
    .sort((a, b) => a - b)
}

export function toInventoryProductView(row: InventoryProductRow): InventoryProductView {
  const precio = typeof row.precio === 'number' ? row.precio : Number(row.precio)
  return {
    id: row.id,
    nombre: row.nombre,
    sku: row.sku,
    precio,
    stockActual: row.stock_actual,
    stockMinimo: row.stock_minimo,
    imageUrl: row.image_url?.trim() ? row.image_url.trim() : null,
    low: row.stock_actual <= row.stock_minimo,
    unit: row.unit === 'ml' ? 'ml' : 'unidad',
    bottleMl: row.bottle_ml ?? null,
    costPerMl: toNumber(row.cost_per_ml),
    decantPrices: normalizeDecantPrices(row.decant_prices),
  }
}

/** Lempiras without cents when they are whole: L. 325, L. 1,350, L. 99.50. */
export function formatLempiras(amount: number): string {
  const whole = Math.round(amount * 100) % 100 === 0
  return `L. ${amount.toLocaleString('es-HN', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

/** "5 ml L. 325 · 10 ml L. 640", the same shape owners wrote by hand in the catalog. */
export function formatDecantPrices(prices: DecantPrices): string {
  return decantSizes(prices)
    .map((ml) => `${ml} ml ${formatLempiras(prices[String(ml)])}`)
    .join(' · ')
}

/** What one decant costs the shop: the perfume it takes plus its atomizer. null without a cost. */
export function decantCost(ml: number, costPerMl: number | null, packagingCost = 0): number | null {
  if (costPerMl === null) return null
  return Math.round((ml * costPerMl + packagingCost) * 100) / 100
}

/** Profit of selling at `price` something that cost `cost`, and its share of the price. */
export interface DecantCostBreakdown {
  perfume: number
  atomizer: number
  total: number
}

/** What one decant costs, split so the owner sees where the number comes from. */
export function decantCostBreakdown(
  ml: number,
  costPerMl: number | null,
  packagingCost = 0
): DecantCostBreakdown | null {
  const total = decantCost(ml, costPerMl, packagingCost)
  if (total === null) return null
  // Derived from the same total the margin uses, so the parts always add up to it.
  return { perfume: Math.round((total - packagingCost) * 100) / 100, atomizer: packagingCost, total }
}

/**
 * Live hint for the product form: cost per ml from what the owner is typing.
 * Reads the amount the same way the inventory page saves it (comma as decimal point).
 */
const PLAIN_AMOUNT = /^\d+(\.\d{1,2})?$/
const GROUPED_AMOUNT = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/

/**
 * Reads an amount the way owners in Honduras write it: "3,000", "3000.50", "L. 1,450".
 * The comma only groups thousands; "3,5" is ambiguous, so it returns null instead of guessing.
 */
export function parseAmountInput(raw: string): number | null {
  const text = raw.trim().replace(/^L\.?\s*/i, '').replace(/\s/g, '')
  if (PLAIN_AMOUNT.test(text)) return Number(text)
  if (GROUPED_AMOUNT.test(text)) return Number(text.replace(/,/g, ''))
  return null
}

export function bottleCostPreview(
  bottleMlRaw: string,
  bottleCostRaw: string
): { costPerMl: number; perfumeFor: (ml: number) => number } | null {
  const bottleMl = Number(bottleMlRaw.trim())
  const bottleCost = parseAmountInput(bottleCostRaw)
  if (bottleCost === null || !Number.isInteger(bottleMl) || bottleMl < 1) return null
  const costPerMl = bottleCost / bottleMl
  return {
    costPerMl: Math.round(costPerMl * 100) / 100,
    perfumeFor: (ml) => Math.round(ml * costPerMl * 100) / 100,
  }
}

export function margin(price: number, cost: number | null): { amount: number; percent: number } | null {
  if (cost === null || price <= 0) return null
  const amount = Math.round((price - cost) * 100) / 100
  return { amount, percent: Math.round((amount / price) * 100) }
}

/** A ml product is sold out when it cannot fill its smallest decant. */
export function offerSoldOut(offer: PublicInventoryOffer): boolean {
  if (offer.unit === 'ml') {
    const sizes = decantSizes(offer.decantPrices ?? {})
    return offer.stockActual < (sizes[0] ?? 1)
  }
  return offer.stockActual <= 0
}

export function offerPriceText(offer: PublicInventoryOffer): string {
  if (offer.unit === 'ml' && decantSizes(offer.decantPrices ?? {}).length > 0) {
    return formatDecantPrices(offer.decantPrices ?? {})
  }
  return formatInventoryPrice(offer.precio)
}

/** "12 en stock" or "45 ml". */
export function stockLabel(product: Pick<InventoryProductView, 'unit' | 'stockActual'>): string {
  return product.unit === 'ml' ? `${product.stockActual} ml` : `${product.stockActual} en stock`
}

export function formatInventoryPrice(amount: number): string {
  const formatted = amount.toLocaleString('es-HN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `L. ${formatted}`
}

/** Ids de products citados por bloques `items` del JSON. */
export function collectInventoryProductIds(content: LandingPageContent): string[] {
  const ids = new Set<string>()
  for (const block of content.blocks) {
    if (block.kind !== 'items') continue
    for (const item of block.items) {
      if (item.inventoryProductId) ids.add(item.inventoryProductId)
    }
  }
  return [...ids]
}

/**
 * Public content without the products that ran out, for shops that chose to hide them.
 * Sections left with no products are dropped too, so the page never shows an empty block.
 */
export function withoutSoldOutItems(
  content: LandingPageContent,
  offers: Record<string, PublicInventoryOffer>
): LandingPageContent {
  type Block = LandingPageContent['blocks'][number]
  const blocks = content.blocks.flatMap((block): Block[] => {
    if (block.kind !== 'items') return [block]
    const items = block.items.filter((item) => {
      const offer = item.inventoryProductId ? offers[item.inventoryProductId] : undefined
      return !offer || !offerSoldOut(offer)
    })
    if (items.length === 0 && block.items.length > 0) return []
    return [{ ...block, items }]
  })
  return { ...content, blocks }
}
