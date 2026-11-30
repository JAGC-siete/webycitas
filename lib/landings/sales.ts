/**
 * Daily sales of a shop: the view the panel shows and the totals of a day.
 */

export const SALES_TABLE = 'sales'

export type SaleKind = 'decant' | 'frasco' | 'unidad'
export type PaymentMethod = 'efectivo' | 'transferencia'

export interface SaleRow {
  id: string
  product_id: string | null
  kind: SaleKind
  item_name: string
  ml: number | null
  quantity: number
  unit_price: number | string
  unit_cost: number | string | null
  payment_method: PaymentMethod
  sold_on: string
  note: string | null
  voided_at: string | null
  created_at: string
}

export interface SaleView {
  id: string
  productId: string | null
  kind: SaleKind
  itemName: string
  ml: number | null
  quantity: number
  unitPrice: number
  unitCost: number | null
  total: number
  profit: number | null
  paymentMethod: PaymentMethod
  soldOn: string
  note: string | null
  voided: boolean
  createdAt: string
}

export const SALE_COLUMNS =
  'id, product_id, kind, item_name, ml, quantity, unit_price, unit_cost, payment_method, sold_on, note, voided_at, created_at'

function money(value: number | string | null): number | null {
  if (value === null) return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function toSaleView(row: SaleRow): SaleView {
  const unitPrice = money(row.unit_price) ?? 0
  const unitCost = money(row.unit_cost)
  const total = round2(unitPrice * row.quantity)
  return {
    id: row.id,
    productId: row.product_id,
    kind: row.kind,
    itemName: row.item_name,
    ml: row.ml,
    quantity: row.quantity,
    unitPrice,
    unitCost,
    total,
    profit: unitCost === null ? null : round2(total - unitCost * row.quantity),
    paymentMethod: row.payment_method,
    soldOn: row.sold_on,
    note: row.note,
    voided: row.voided_at !== null,
    createdAt: row.created_at,
  }
}

export interface DayTotals {
  total: number
  efectivo: number
  transferencia: number
  /** Profit of the lines that have a cost. */
  profit: number
  /** Lines without a cost, so the owner knows the profit is partial. */
  withoutCost: number
  count: number
}

/** Totals of a day. Voided sales do not count. */
export function dayTotals(sales: SaleView[]): DayTotals {
  const totals: DayTotals = { total: 0, efectivo: 0, transferencia: 0, profit: 0, withoutCost: 0, count: 0 }
  for (const sale of sales) {
    if (sale.voided) continue
    totals.count += 1
    totals.total = round2(totals.total + sale.total)
    totals[sale.paymentMethod] = round2(totals[sale.paymentMethod] + sale.total)
    if (sale.profit === null) totals.withoutCost += 1
    else totals.profit = round2(totals.profit + sale.profit)
  }
  return totals
}

/** Database errors from sales_record_batch / sales_void → owner words. */
export function salesErrorMessage(message: string, detail?: string | null): { status: number; error: string } {
  if (message.includes('stock_negative')) {
    return {
      status: 409,
      error: detail
        ? `No alcanza lo que queda de ${detail}. Revisa la cantidad o el tamaño; no se guardó ninguna venta.`
        : 'No alcanza lo que queda de un perfume. No se guardó ninguna venta.',
    }
  }
  if (message.includes('sold_on_out_of_range')) {
    return { status: 400, error: 'La fecha tiene que ser de hoy o de los últimos 12 meses.' }
  }
  if (message.includes('product_not_ml')) {
    return { status: 400, error: `${detail ?? 'Ese producto'} no se vende por mililitros.` }
  }
  if (message.includes('product_not_found') || message.includes('sale_not_found')) {
    return { status: 404, error: 'No encontramos ese producto o esa venta. Recarga la página.' }
  }
  if (message.includes('sale_already_voided')) {
    return { status: 409, error: 'Esa venta ya estaba anulada.' }
  }
  return { status: 500, error: 'No se pudo guardar. Intenta de nuevo.' }
}
