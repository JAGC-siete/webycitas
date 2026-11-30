/**
 * Cliente del panel owner para /api/suite/inventory.
 */

import { suiteFetch } from '../auth/client-session'
import type {
  CreateInventoryProductInput,
  RecordSalesInput,
  UpdateInventoryProductInput,
} from '../landings/inventory-schema'
import type { DecantPrices, InventoryProductView } from '../landings/inventory'
import type { SaleView } from '../landings/sales'
import {
  SUITE_INVENTORY_API,
  SUITE_INVENTORY_SETTINGS_API,
  SUITE_SALES_API,
  suiteInventoryProductApi,
  suiteInventoryMovementApi,
  suiteSaleApi,
} from './paths'

export interface InventorySettingsView {
  packagingCost: DecantPrices
  hideSoldOut: boolean
}

async function readError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  return body.error || fallback
}

export async function fetchSuiteInventory(): Promise<{ products: InventoryProductView[] }> {
  const res = await suiteFetch(SUITE_INVENTORY_API)
  if (!res.ok) throw new Error(await readError(res, 'No se pudo cargar el inventario'))
  return (await res.json()) as { products: InventoryProductView[] }
}

export async function createSuiteInventoryProduct(
  input: CreateInventoryProductInput
): Promise<{ product: InventoryProductView | null }> {
  const res = await suiteFetch(SUITE_INVENTORY_API, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error(await readError(res, 'No se pudo crear el producto'))
  return (await res.json()) as { product: InventoryProductView | null }
}

export async function updateSuiteInventoryProduct(
  productId: string,
  input: UpdateInventoryProductInput
): Promise<{ product: InventoryProductView }> {
  const res = await suiteFetch(suiteInventoryProductApi(productId), {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error(await readError(res, 'No se pudo guardar'))
  return (await res.json()) as { product: InventoryProductView }
}

export async function deleteSuiteInventoryProduct(productId: string): Promise<{ success: true }> {
  const res = await suiteFetch(suiteInventoryProductApi(productId), { method: 'DELETE' })
  if (!res.ok) throw new Error(await readError(res, 'No se pudo borrar'))
  return (await res.json()) as { success: true }
}

export async function moveSuiteInventoryStock(
  productId: string,
  delta: number
): Promise<{ product: InventoryProductView }> {
  const res = await suiteFetch(suiteInventoryMovementApi(productId), {
    method: 'POST',
    body: JSON.stringify({ delta }),
  })
  if (!res.ok) throw new Error(await readError(res, 'No se pudo mover el stock'))
  return (await res.json()) as { product: InventoryProductView }
}

export async function fetchSuiteInventorySettings(): Promise<{ settings: InventorySettingsView }> {
  const res = await suiteFetch(SUITE_INVENTORY_SETTINGS_API)
  if (!res.ok) throw new Error(await readError(res, 'No se pudieron cargar los ajustes'))
  return (await res.json()) as { settings: InventorySettingsView }
}

export async function saveSuiteInventorySettings(
  settings: InventorySettingsView
): Promise<{ settings: InventorySettingsView }> {
  const res = await suiteFetch(SUITE_INVENTORY_SETTINGS_API, { method: 'PUT', body: JSON.stringify(settings) })
  if (!res.ok) throw new Error(await readError(res, 'No se pudieron guardar los ajustes'))
  return (await res.json()) as { settings: InventorySettingsView }
}

export async function fetchSuiteSales(date: string): Promise<{ date: string; sales: SaleView[] }> {
  const res = await suiteFetch(`${SUITE_SALES_API}?date=${encodeURIComponent(date)}`)
  if (!res.ok) throw new Error(await readError(res, 'No se pudieron cargar las ventas'))
  return (await res.json()) as { date: string; sales: SaleView[] }
}

export async function recordSuiteSales(input: RecordSalesInput): Promise<{ recorded: number }> {
  const res = await suiteFetch(SUITE_SALES_API, { method: 'POST', body: JSON.stringify(input) })
  if (!res.ok) throw new Error(await readError(res, 'No se pudo guardar'))
  return (await res.json()) as { recorded: number }
}

export async function voidSuiteSale(saleId: string): Promise<{ sale: SaleView | null }> {
  const res = await suiteFetch(suiteSaleApi(saleId), { method: 'DELETE' })
  if (!res.ok) throw new Error(await readError(res, 'No se pudo anular la venta'))
  return (await res.json()) as { sale: SaleView | null }
}
