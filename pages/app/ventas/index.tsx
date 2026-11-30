/**
 * "Ventas": the owner writes down the day's sales from the phone and saves them together.
 * Each decant takes its ml from the bottle; a voided sale gives them back.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import type { GetServerSideProps } from 'next'
import { Loader2, Plus, Trash2, Undo2 } from 'lucide-react'
import Notices from '../../../components/suite/Notices'
import SuiteShell from '../../../components/suite/SuiteShell'
import { useNotice } from '../../../components/suite/useNotice'
import { Button } from '../../../components/ui/button'
import { Card, CardContent } from '../../../components/ui/card'
import { Input } from '../../../components/ui/input'
import { decantSizes, formatLempiras, type InventoryProductView } from '../../../lib/landings/inventory'
import { dayTotals, type PaymentMethod, type SaleView } from '../../../lib/landings/sales'
import {
  FRASCO_OPTION,
  buildSaleLines,
  emptySaleDraft,
  suggestedPrice,
  type SaleDraft,
} from '../../../lib/landings/sales-draft'
import { fetchSuiteInventory, fetchSuiteSales, recordSuiteSales, voidSuiteSale } from '../../../lib/suite/inventory-api'
import { SUITE_INVENTARIO_PATH } from '../../../lib/suite/paths'
import { hondurasTodayDate } from '../../../lib/suite/schemas'
import { requireSuitePage, tenantProps, type SuiteTenant } from '../../../lib/suite/tenant'

export const getServerSideProps: GetServerSideProps = async (ctx) => {
  const auth = await requireSuitePage(ctx, { module: 'inventario' })
  if (!auth.ok) return { redirect: auth.redirect }
  return { props: tenantProps(auth.context.tenant) }
}

const fieldClass = 'input-glass mt-1 h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0'

function chipClass(active: boolean) {
  return active
    ? 'border-brand-400/40 bg-brand-600/25 font-semibold text-white'
    : 'border-white/15 bg-white/5 text-white/70 hover:bg-white/10'
}

function saleLabel(sale: SaleView): string {
  const size = sale.kind === 'decant' && sale.ml ? ` · decant ${sale.ml} ml` : sale.kind === 'frasco' ? ' · frasco' : ''
  return `${sale.quantity} × ${sale.itemName}${size}`
}

export default function SuiteVentasPage({ tenant }: { tenant: SuiteTenant }) {
  const today = hondurasTodayDate()
  const [date, setDate] = useState(today)
  const [products, setProducts] = useState<InventoryProductView[]>([])
  const [sales, setSales] = useState<SaleView[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [voidingId, setVoidingId] = useState<string | null>(null)
  const keyRef = useRef(1)
  const [drafts, setDrafts] = useState<SaleDraft[]>([emptySaleDraft('0')])
  const { notice, error, succeed, fail } = useNotice()

  const load = useCallback(
    async (day: string) => {
      setLoading(true)
      try {
        const [inventory, daySales] = await Promise.all([fetchSuiteInventory(), fetchSuiteSales(day)])
        setProducts(inventory.products)
        setSales(daySales.sales)
      } catch (err: unknown) {
        fail(err instanceof Error ? err.message : 'No se pudieron cargar las ventas')
      } finally {
        setLoading(false)
      }
    },
    [fail]
  )

  useEffect(() => {
    void load(date)
  }, [date, load])

  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products])
  const totals = dayTotals(sales)
  const draftTotal = drafts.reduce((sum, draft) => {
    const qty = Number(draft.quantity)
    const price = Number(draft.unitPrice.replace(',', '.'))
    return Number.isFinite(qty) && Number.isFinite(price) ? sum + qty * price : sum
  }, 0)

  function updateDraft(key: string, patch: Partial<SaleDraft>) {
    setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)))
  }

  function pickProduct(key: string, productId: string) {
    const product = byId.get(productId)
    const ml = product?.unit === 'ml' ? (decantSizes(product.decantPrices)[0] ?? null) : null
    updateDraft(key, { productId, ml, unitPrice: suggestedPrice(product, ml), itemName: '', unitCost: '' })
  }

  function addDraft() {
    const last = drafts[drafts.length - 1]
    const key = String(keyRef.current++)
    setDrafts((current) => [...current, emptySaleDraft(key, last?.paymentMethod ?? 'efectivo')])
  }

  async function save() {
    const built = buildSaleLines(drafts, products)
    if (built.error !== null) {
      fail(built.error)
      return
    }
    setSaving(true)
    try {
      const result = await recordSuiteSales({ soldOn: date, lines: built.lines })
      succeed(result.recorded === 1 ? 'Venta guardada.' : `${result.recorded} ventas guardadas.`)
      setDrafts([emptySaleDraft(String(keyRef.current++), drafts[drafts.length - 1]?.paymentMethod)])
      await load(date)
    } catch (err: unknown) {
      fail(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setSaving(false)
    }
  }

  async function voidSale(sale: SaleView) {
    const back = sale.kind === 'decant' && sale.ml ? ` Los ${sale.ml * sale.quantity} ml vuelven al frasco.` : ''
    if (!window.confirm(`¿Anular la venta «${saleLabel(sale)}» por ${formatLempiras(sale.total)}?${back}`)) return
    setVoidingId(sale.id)
    try {
      await voidSuiteSale(sale.id)
      succeed('Venta anulada.')
      await load(date)
    } catch (err: unknown) {
      fail(err instanceof Error ? err.message : 'No se pudo anular la venta')
    } finally {
      setVoidingId(null)
    }
  }

  const sellable = products.filter((product) => product.unit === 'unidad' || decantSizes(product.decantPrices).length > 0)
  const ml = sellable.filter((product) => product.unit === 'ml')
  const units = sellable.filter((product) => product.unit === 'unidad')
  const isToday = date === today

  return (
    <SuiteShell tenant={tenant}>
      <Head>
        <title>Ventas · {tenant.businessName}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <div className="space-y-5 px-4 py-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Ventas</h1>
            <p className="text-sm text-white/60">Anota lo que vendiste y guárdalo todo junto.</p>
          </div>
          <label className="text-sm text-white/80">
            Día
            <Input
              type="date"
              value={date}
              max={today}
              onChange={(event) => event.target.value && setDate(event.target.value)}
              className={fieldClass}
            />
          </label>
        </header>

        <Notices notice={notice} error={error} />

        <section aria-label="Totales del día" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: isToday ? 'Vendido hoy' : 'Vendido ese día', value: formatLempiras(totals.total) },
            { label: 'Efectivo', value: formatLempiras(totals.efectivo) },
            { label: 'Transferencia', value: formatLempiras(totals.transferencia) },
            { label: 'Ganancia', value: formatLempiras(totals.profit) },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-xs text-white/60">{item.label}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-white">{item.value}</p>
            </div>
          ))}
        </section>
        {totals.withoutCost > 0 ? (
          <p className="-mt-2 text-xs text-white/55">
            La ganancia no incluye {totals.withoutCost === 1 ? '1 venta' : `${totals.withoutCost} ventas`} sin costo.
            Agrega el costo del frasco en Inventario para verla completa.
          </p>
        ) : null}

        <Card variant="liquid">
          <CardContent className="space-y-4 p-4">
            <h2 className="text-base font-semibold">Anotar ventas</h2>
            {loading ? (
              <p className="flex items-center gap-2 text-sm text-white/70">
                <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
              </p>
            ) : sellable.length === 0 ? (
              <p className="text-sm text-white/70">
                Primero agrega tus perfumes en{' '}
                <Link href={SUITE_INVENTARIO_PATH} className="underline">
                  Inventario
                </Link>
                , con el tamaño del frasco y los precios de cada decant.
              </p>
            ) : (
              <>
                <ol className="space-y-3">
                  {drafts.map((draft, index) => {
                    const product = byId.get(draft.productId)
                    const frasco = draft.productId === FRASCO_OPTION
                    return (
                      <li key={draft.key} className="space-y-3 rounded-xl border border-white/10 bg-white/5 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wide text-white/60">Venta {index + 1}</span>
                          {drafts.length > 1 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Quitar venta ${index + 1}`}
                              onClick={() => setDrafts((current) => current.filter((item) => item.key !== draft.key))}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          ) : null}
                        </div>
                        <label className="block text-sm text-white/80">
                          Qué vendiste
                          <select
                            value={draft.productId}
                            onChange={(event) => pickProduct(draft.key, event.target.value)}
                            className={`${fieldClass} w-full rounded-md px-3 py-2 text-sm`}
                          >
                            <option value="">Elige…</option>
                            {ml.length > 0 ? (
                              <optgroup label="Decants">
                                {ml.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.nombre} · quedan {item.stockActual} ml
                                  </option>
                                ))}
                              </optgroup>
                            ) : null}
                            {units.length > 0 ? (
                              <optgroup label="Por unidad">
                                {units.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.nombre} · quedan {item.stockActual}
                                  </option>
                                ))}
                              </optgroup>
                            ) : null}
                            <option value={FRASCO_OPTION}>Frasco completo (por pedido)</option>
                          </select>
                        </label>

                        {product?.unit === 'ml' ? (
                          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tamaño">
                            {decantSizes(product.decantPrices).map((size) => (
                              <button
                                key={size}
                                type="button"
                                role="radio"
                                aria-checked={draft.ml === size}
                                className={`rounded-xl border px-3 py-2 text-sm ${chipClass(draft.ml === size)}`}
                                onClick={() => updateDraft(draft.key, { ml: size, unitPrice: suggestedPrice(product, size) })}
                              >
                                {size} ml
                              </button>
                            ))}
                          </div>
                        ) : null}

                        {frasco ? (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="block text-sm text-white/80">
                              Frasco
                              <Input
                                value={draft.itemName}
                                onChange={(event) => updateDraft(draft.key, { itemName: event.target.value })}
                                placeholder="Ej. Creed Aventus 100 ml"
                                className={fieldClass}
                              />
                            </label>
                            <label className="block text-sm text-white/80">
                              Lo que te costó (L.)
                              <Input
                                value={draft.unitCost}
                                onChange={(event) => updateDraft(draft.key, { unitCost: event.target.value })}
                                inputMode="decimal"
                                placeholder="Opcional"
                                className={fieldClass}
                              />
                            </label>
                          </div>
                        ) : null}

                        {draft.productId ? (
                          <>
                            <div className="grid grid-cols-2 gap-3">
                              <label className="block text-sm text-white/80">
                                Cantidad
                                <Input
                                  value={draft.quantity}
                                  onChange={(event) => updateDraft(draft.key, { quantity: event.target.value })}
                                  inputMode="numeric"
                                  className={fieldClass}
                                />
                              </label>
                              <label className="block text-sm text-white/80">
                                Precio c/u (L.)
                                <Input
                                  value={draft.unitPrice}
                                  onChange={(event) => updateDraft(draft.key, { unitPrice: event.target.value })}
                                  inputMode="decimal"
                                  className={fieldClass}
                                />
                              </label>
                            </div>
                            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cómo te pagaron">
                              {(['efectivo', 'transferencia'] as PaymentMethod[]).map((method) => (
                                <button
                                  key={method}
                                  type="button"
                                  role="radio"
                                  aria-checked={draft.paymentMethod === method}
                                  className={`rounded-xl border px-3 py-2 text-sm ${chipClass(draft.paymentMethod === method)}`}
                                  onClick={() => updateDraft(draft.key, { paymentMethod: method })}
                                >
                                  {method === 'efectivo' ? 'Efectivo' : 'Transferencia'}
                                </button>
                              ))}
                            </div>
                          </>
                        ) : null}
                      </li>
                    )
                  })}
                </ol>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Button type="button" variant="outline" onClick={addDraft} disabled={saving}>
                    <Plus className="mr-2 h-4 w-4" />
                    Otra venta
                  </Button>
                  <Button type="button" onClick={() => void save()} disabled={saving}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    Guardar {drafts.length === 1 ? 'venta' : `${drafts.length} ventas`}
                    {draftTotal > 0 ? ` · ${formatLempiras(draftTotal)}` : ''}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card variant="liquid">
          <CardContent className="space-y-3 p-4">
            <h2 className="text-base font-semibold">{isToday ? 'Vendido hoy' : 'Vendido ese día'}</h2>
            {!loading && sales.length === 0 ? (
              <p className="text-sm text-white/60">Todavía no hay ventas anotadas este día.</p>
            ) : null}
            <ul className="divide-y divide-white/10">
              {sales.map((sale) => (
                <li key={sale.id} className="flex items-start justify-between gap-3 py-3">
                  <div className={sale.voided ? 'opacity-55' : undefined}>
                    <p className={`text-sm text-white ${sale.voided ? 'line-through' : ''}`}>{saleLabel(sale)}</p>
                    <p className="text-xs text-white/60">
                      {formatLempiras(sale.total)} · {sale.paymentMethod === 'efectivo' ? 'Efectivo' : 'Transferencia'}
                      {sale.profit !== null && !sale.voided ? ` · ganaste ${formatLempiras(sale.profit)}` : ''}
                      {sale.voided ? ' · anulada' : ''}
                    </p>
                  </div>
                  {sale.voided ? null : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void voidSale(sale)}
                      disabled={voidingId === sale.id}
                    >
                      {voidingId === sale.id ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Undo2 className="mr-1.5 h-4 w-4" />
                      )}
                      Anular
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </SuiteShell>
  )
}
