/**
 * Contratos del panel de inventario. El saldo no entra por aquí: solo un movimiento lo cambia.
 * Límites alineados con CHECK de public.products (client_suite).
 */

import { z } from 'zod'
import { landingUrlSchema } from './page-schema'

const nombre = z
  .string()
  .trim()
  .min(2, 'El nombre necesita al menos 2 caracteres.')
  .max(120, 'El nombre no puede pasar de 120 caracteres.')

const sku = z
  .string()
  .trim()
  .min(1, 'Falta el código del producto.')
  .max(40, 'El código no puede pasar de 40 caracteres.')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    'El código solo admite letras, números, punto, guion y guion bajo.'
  )

const precio = z.number().finite().min(0, 'El precio no puede ser negativo.').max(99_999_999)
const stockMinimo = z.number().int().min(0, 'El mínimo no puede ser negativo.')
const stockInicial = z.number().int().min(0).optional()
const imageUrl = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  landingUrlSchema.nullable().optional()
)

const unit = z.enum(['unidad', 'ml'])
const bottleMl = z
  .number()
  .int('El tamaño del frasco va en ml enteros.')
  .min(1, 'Escribe el tamaño del frasco en ml.')
  .max(5000, 'El frasco no puede pasar de 5000 ml.')
/** What the full bottle cost the shop. The server stores it as cost per ml. */
const bottleCost = z.number().finite().min(0, 'El costo no puede ser negativo.').max(99_999_999).nullable()
const decantPrices = z
  .record(
    z.string().regex(/^[1-9][0-9]{0,2}$/, 'Tamaño de decant inválido.'),
    z.number().finite().min(0, 'El precio no puede ser negativo.').max(99_999_999)
  )
  .refine((value) => Object.keys(value).length <= 6, { message: 'Máximo 6 tamaños de decant.' })

/** A perfume measured in ml needs its bottle size and at least one decant price. */
function requireDecantFields(
  value: { unit?: 'unidad' | 'ml'; bottleMl?: number; decantPrices?: Record<string, number> },
  ctx: z.RefinementCtx
) {
  if (value.unit !== 'ml') return
  if (value.bottleMl === undefined) {
    ctx.addIssue({ code: 'custom', path: ['bottleMl'], message: 'Escribe el tamaño del frasco en ml.' })
  }
  if (!value.decantPrices || Object.keys(value.decantPrices).length === 0) {
    ctx.addIssue({ code: 'custom', path: ['decantPrices'], message: 'Pon al menos el precio de un decant.' })
  }
}

export const createInventoryProductSchema = z
  .object({
    nombre,
    sku,
    precio: precio.optional(),
    stockMinimo,
    stockInicial,
    imageUrl,
    unit: unit.default('unidad'),
    bottleMl: bottleMl.optional(),
    bottleCost: bottleCost.optional(),
    decantPrices: decantPrices.optional(),
  })
  .superRefine((value, ctx) => {
    requireDecantFields(value, ctx)
    if (value.unit === 'unidad' && value.precio === undefined) {
      ctx.addIssue({ code: 'custom', path: ['precio'], message: 'Falta el precio.' })
    }
  })

export const updateInventoryProductSchema = z
  .object({
    nombre: nombre.optional(),
    sku: sku.optional(),
    precio: precio.optional(),
    stockMinimo: stockMinimo.optional(),
    imageUrl,
    unit: unit.optional(),
    bottleMl: bottleMl.optional(),
    bottleCost: bottleCost.optional(),
    decantPrices: decantPrices.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No hay cambios.' })
  .superRefine(requireDecantFields)

/** Cost per ml from what the full bottle cost. Rounded like the column (4 decimals). */
export function costPerMlFrom(bottleCostValue: number | null | undefined, bottleMlValue: number | undefined): number | null {
  if (bottleCostValue === null || bottleCostValue === undefined || !bottleMlValue) return null
  return Math.round((bottleCostValue / bottleMlValue) * 10_000) / 10_000
}

/** The catalog keeps one `precio`: for a ml product it is its cheapest decant. */
export function basePriceFrom(prices: Record<string, number> | undefined): number {
  const values = Object.values(prices ?? {})
  return values.length > 0 ? Math.min(...values) : 0
}

export const inventorySettingsSchema = z.object({
  packagingCost: z
    .record(z.string().regex(/^[1-9][0-9]{0,2}$/), z.number().finite().min(0).max(99_999))
    .default({}),
  hideSoldOut: z.boolean().default(false),
})

const saleBase = {
  quantity: z.number().int().min(1, 'La cantidad mínima es 1.').max(999, 'Máximo 999 por línea.'),
  unitPrice: z.number().finite().min(0, 'El precio no puede ser negativo.').max(99_999_999),
  paymentMethod: z.enum(['efectivo', 'transferencia']),
  note: z.string().trim().max(300).optional(),
}

export const saleLineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('decant'), productId: z.string().uuid(), ml: z.number().int().min(1).max(500), ...saleBase }),
  z.object({ kind: z.literal('unidad'), productId: z.string().uuid(), ...saleBase }),
  z.object({
    kind: z.literal('frasco'),
    itemName: z.string().trim().min(1, 'Escribe qué frasco vendiste.').max(160),
    unitCost: z.number().finite().min(0).max(99_999_999).nullable().optional(),
    ...saleBase,
  }),
])

export const recordSalesSchema = z.object({
  soldOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida.'),
  lines: z.array(saleLineSchema).min(1, 'Agrega al menos una venta.').max(200, 'Máximo 200 ventas por vez.'),
})

/** API shape → what sales_record_batch() reads. */
export function toSalesRpcLines(lines: z.infer<typeof saleLineSchema>[]): Record<string, unknown>[] {
  return lines.map((line) => {
    const base = {
      kind: line.kind,
      quantity: line.quantity,
      unit_price: line.unitPrice,
      payment_method: line.paymentMethod,
      note: line.note ?? null,
    }
    if (line.kind === 'decant') return { ...base, product_id: line.productId, ml: line.ml }
    if (line.kind === 'unidad') return { ...base, product_id: line.productId }
    return { ...base, item_name: line.itemName, unit_cost: line.unitCost ?? null }
  })
}

/** Tope por movimiento: evita un dedazo de 100000 frascos. */
export const INVENTORY_MOVEMENT_MAX = 10_000

export const inventoryMovementSchema = z.object({
  delta: z
    .number()
    .int()
    .min(-INVENTORY_MOVEMENT_MAX)
    .max(INVENTORY_MOVEMENT_MAX)
    .refine((value) => value !== 0),
})

export type MoveKind = 'in' | 'out'

/** Cantidad del diálogo → delta firmado, o el error a mostrar. */
export function movementDelta(
  kind: MoveKind,
  rawQty: string,
  stock: number,
  unit: 'unidad' | 'ml' = 'unidad'
): { delta: number; error: null } | { delta: null; error: string } {
  const qty = Number(rawQty.trim())
  if (!rawQty.trim() || !Number.isInteger(qty) || qty < 1 || qty > INVENTORY_MOVEMENT_MAX) {
    return {
      delta: null,
      error: `Escribe una cantidad entera entre 1 y ${INVENTORY_MOVEMENT_MAX.toLocaleString('es-HN')}.`,
    }
  }
  if (kind === 'out' && qty > stock) {
    return { delta: null, error: unit === 'ml' ? `Solo te quedan ${stock} ml.` : `Solo hay ${stock} en stock.` }
  }
  return { delta: kind === 'in' ? qty : -qty, error: null }
}

export type CreateInventoryProductInput = z.input<typeof createInventoryProductSchema>
export type InventorySettingsInput = z.input<typeof inventorySettingsSchema>
export type SaleLineInput = z.infer<typeof saleLineSchema>
export type RecordSalesInput = z.infer<typeof recordSalesSchema>
export type UpdateInventoryProductInput = z.infer<typeof updateInventoryProductSchema>
