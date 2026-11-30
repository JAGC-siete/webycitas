/**
 * What the owner types in "Ventas" → the lines the API records, with the first error in
 * plain words. Pure, so the screen and the tests share the same rules.
 */

import type { InventoryProductView } from './inventory'
import type { SaleLineInput } from './inventory-schema'
import type { PaymentMethod } from './sales'

export const FRASCO_OPTION = 'frasco'

export interface SaleDraft {
  key: string
  /** A product id, or FRASCO_OPTION for a full bottle sold by order. */
  productId: string
  ml: number | null
  quantity: string
  unitPrice: string
  paymentMethod: PaymentMethod
  itemName: string
  unitCost: string
}

export function emptySaleDraft(key: string, paymentMethod: PaymentMethod = 'efectivo'): SaleDraft {
  return { key, productId: '', ml: null, quantity: '1', unitPrice: '', paymentMethod, itemName: '', unitCost: '' }
}

function amount(raw: string): number | null {
  if (raw.trim() === '') return null
  const value = Number(raw.replace(',', '.'))
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** Default price when the owner picks a product or a size. */
export function suggestedPrice(product: InventoryProductView | undefined, ml: number | null): string {
  if (!product) return ''
  if (product.unit === 'ml') return ml !== null && product.decantPrices[String(ml)] !== undefined ? String(product.decantPrices[String(ml)]) : ''
  return String(product.precio)
}

export function buildSaleLines(
  drafts: SaleDraft[],
  products: InventoryProductView[]
): { lines: SaleLineInput[]; error: null } | { lines: null; error: string } {
  const byId = new Map(products.map((product) => [product.id, product]))
  const lines: SaleLineInput[] = []

  for (const [index, draft] of drafts.entries()) {
    const n = index + 1
    const quantity = Number(draft.quantity.trim())
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      return { lines: null, error: `Venta ${n}: la cantidad va de 1 a 999.` }
    }
    const unitPrice = amount(draft.unitPrice)
    if (unitPrice === null) return { lines: null, error: `Venta ${n}: revisa el precio.` }

    if (draft.productId === FRASCO_OPTION) {
      if (!draft.itemName.trim()) return { lines: null, error: `Venta ${n}: escribe qué frasco vendiste.` }
      const unitCost = draft.unitCost.trim() === '' ? null : amount(draft.unitCost)
      if (draft.unitCost.trim() !== '' && unitCost === null) return { lines: null, error: `Venta ${n}: revisa el costo.` }
      lines.push({
        kind: 'frasco',
        itemName: draft.itemName.trim(),
        unitCost,
        quantity,
        unitPrice,
        paymentMethod: draft.paymentMethod,
      })
      continue
    }

    const product = byId.get(draft.productId)
    if (!product) return { lines: null, error: `Venta ${n}: elige un perfume.` }

    if (product.unit === 'ml') {
      if (draft.ml === null) return { lines: null, error: `Venta ${n}: elige el tamaño del decant.` }
      lines.push({ kind: 'decant', productId: product.id, ml: draft.ml, quantity, unitPrice, paymentMethod: draft.paymentMethod })
    } else {
      lines.push({ kind: 'unidad', productId: product.id, quantity, unitPrice, paymentMethod: draft.paymentMethod })
    }
  }

  if (lines.length === 0) return { lines: null, error: 'Agrega al menos una venta.' }
  return { lines, error: null }
}
