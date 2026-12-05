/**
 * Tabla, alta/edición, botones +/− y movimientos por cantidad del inventario del site.
 */

import { useState } from 'react'
import { ArrowLeftRight, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '../../ui/button'
import { Dialog } from '../../ui/dialog'
import { Input } from '../../ui/input'
import ImageUploadField from '../../suite/ImageUploadField'
import {
  bottleCostPreview,
  decantCostBreakdown,
  decantSizes,
  formatLempiras,
  margin,
  offerPriceText,
  type DecantPrices,
  type InventoryProductView,
} from '../../../lib/landings/inventory'
import { movementDelta, type MoveKind } from '../../../lib/landings/inventory-schema'

export function StockStepper({
  stock,
  pending,
  onDelta,
}: {
  stock: number
  pending: boolean
  onDelta: (delta: 1 | -1) => void
}) {
  return (
    <div className="inline-flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Sacar una unidad"
        disabled={pending || stock <= 0}
        onClick={() => onDelta(-1)}
      >
        −
      </Button>
      <span className="min-w-8 text-center font-mono text-sm text-white">{stock}</span>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Entrar una unidad"
        disabled={pending}
        onClick={() => onDelta(1)}
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : '+'}
      </Button>
    </div>
  )
}

export function InventoryTable({
  products,
  pendingId,
  packagingCost = {},
  onEdit,
  onDelta,
  onMove,
}: {
  products: InventoryProductView[]
  pendingId: string | null
  /** Atomizer cost per decant size, for the margin of ml products. */
  packagingCost?: DecantPrices
  onEdit: (product: InventoryProductView) => void
  onDelta: (product: InventoryProductView, delta: 1 | -1) => void
  onMove: (product: InventoryProductView) => void
}) {
  if (products.length === 0) {
    return <p className="text-sm text-white/55">Todavía no hay productos en tu inventario.</p>
  }

  return (
    <>
      <ul className="space-y-3 sm:hidden">
        {products.map((product) => (
          <li key={product.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="flex items-start gap-3">
              <ProductThumb imageUrl={product.imageUrl} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-white">{product.nombre}</p>
                <p className="font-mono text-xs text-gray-400">{product.sku}</p>
                <p className="mt-1 text-sm text-gray-200">{offerPriceText(product)}</p>
                {product.unit === 'ml' ? <MlLeft product={product} /> : null}
                <DecantMargins product={product} packagingCost={packagingCost} onEdit={() => onEdit(product)} />
              </div>
              <EditButton onClick={() => onEdit(product)} />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <StockControls product={product} pendingId={pendingId} onDelta={onDelta} onMove={onMove} />
              {product.low ? <LowBadge /> : null}
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-left text-sm text-gray-200">
          <thead>
            <tr className="border-b border-white/10 text-xs uppercase tracking-wide text-gray-400">
              <th className="px-3 py-2 font-medium">Foto</th>
              <th className="px-3 py-2 font-medium">Código</th>
              <th className="px-3 py-2 font-medium">Nombre</th>
              <th className="px-3 py-2 font-medium">Precio y margen</th>
              <th className="px-3 py-2 font-medium">Te queda</th>
              <th className="px-3 py-2 font-medium">Aviso</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.id} className="border-b border-white/5">
                <td className="px-3 py-3">
                  <ProductThumb imageUrl={product.imageUrl} />
                </td>
                <td className="px-3 py-3 font-mono text-xs">{product.sku}</td>
                <td className="px-3 py-3">{product.nombre}</td>
                <td className="px-3 py-3">
                  <span className="whitespace-nowrap">{offerPriceText(product)}</span>
                  <DecantMargins product={product} packagingCost={packagingCost} onEdit={() => onEdit(product)} />
                </td>
                <td className="px-3 py-3">
                  {product.unit === 'ml' ? <MlLeft product={product} /> : null}
                  <StockControls product={product} pendingId={pendingId} onDelta={onDelta} onMove={onMove} />
                </td>
                <td className="px-3 py-3">
                  {product.low ? <LowBadge /> : <span className="text-gray-500">—</span>}
                </td>
                <td className="px-3 py-3 text-right">
                  <EditButton onClick={() => onEdit(product)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function ProductThumb({ imageUrl }: { imageUrl: string | null }) {
  return imageUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-md border border-white/10 object-cover" />
  ) : (
    <span className="inline-block h-10 w-10 shrink-0 rounded-md border border-dashed border-white/15" />
  )
}

function LowBadge() {
  return (
    <span className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">Bajo mínimo</span>
  )
}

/** "45 ml de 100" with a small bar, so the owner sees at a glance how full the bottle is. */
function MlLeft({ product }: { product: InventoryProductView }) {
  const bottle = product.bottleMl ?? 0
  const share = bottle > 0 ? Math.min(100, Math.round((product.stockActual / bottle) * 100)) : 0
  return (
    <div className="mt-1 space-y-1">
      <p className="text-xs text-white/70">
        <span className="font-mono text-white">{product.stockActual} ml</span>
        {bottle > 0 ? ` de ${bottle} ml` : null}
      </p>
      {bottle > 0 ? (
        <div className="h-1.5 w-28 overflow-hidden rounded bg-white/10" aria-hidden>
          <div className="h-full rounded bg-brand-400" style={{ width: `${share}%` }} />
        </div>
      ) : null}
    </div>
  )
}

/** Profit per decant size with its cost split, or a button to add the bottle cost. */
function DecantMargins({
  product,
  packagingCost,
  onEdit,
}: {
  product: InventoryProductView
  packagingCost: DecantPrices
  onEdit: () => void
}) {
  if (product.unit !== 'ml') return null
  if (product.costPerMl === null) {
    return (
      <button
        type="button"
        onClick={onEdit}
        className="mt-1 block text-left text-xs text-brand-300 underline-offset-4 hover:text-brand-200 hover:underline"
      >
        Agrega el costo del frasco para ver cuánto ganas
      </button>
    )
  }
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-white/70">
      {decantSizes(product.decantPrices).map((ml) => {
        const price = product.decantPrices[String(ml)]
        const cost = decantCostBreakdown(ml, product.costPerMl, packagingCost[String(ml)] ?? 0)
        const result = margin(price, cost?.total ?? null)
        return (
          <li key={ml}>
            {ml} ml: te cuesta {cost === null ? '—' : formatLempiras(cost.total)}
            {result ? (
              <span className={result.amount >= 0 ? 'text-emerald-300' : 'text-red-300'}>
                {' · '}ganas {formatLempiras(result.amount)} ({result.percent} %)
              </span>
            ) : null}
            {cost ? (
              <span className="block text-white/55">
                perfume {formatLempiras(cost.perfume)}
                {cost.atomizer > 0 ? ` + atomizador ${formatLempiras(cost.atomizer)}` : ' · sin costo de atomizador'}
              </span>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

function EditButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onClick}>
      <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
      Editar
    </Button>
  )
}

function StockControls({
  product,
  pendingId,
  onDelta,
  onMove,
}: {
  product: InventoryProductView
  pendingId: string | null
  onDelta: (product: InventoryProductView, delta: 1 | -1) => void
  onMove: (product: InventoryProductView) => void
}) {
  return (
    <div className="flex items-center gap-2">
      {product.unit === 'ml' ? null : (
        <StockStepper
          stock={product.stockActual}
          pending={pendingId === product.id}
          onDelta={(delta) => onDelta(product, delta)}
        />
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pendingId === product.id}
        onClick={() => onMove(product)}
      >
        <ArrowLeftRight className="mr-1.5 h-4 w-4" />
        Mover
      </Button>
    </div>
  )
}

export interface InventoryDraft {
  nombre: string
  sku: string
  precio: string
  stockMinimo: string
  stockInicial: string
  imageUrl: string
  unit: 'unidad' | 'ml'
  bottleMl: string
  bottleCost: string
  price5: string
  price10: string
}

const EMPTY_DRAFT: InventoryDraft = {
  nombre: '',
  sku: '',
  precio: '',
  stockMinimo: '0',
  stockInicial: '',
  imageUrl: '',
  unit: 'unidad',
  bottleMl: '',
  bottleCost: '',
  price5: '',
  price10: '',
}

/** The two decant sizes the form asks for. */
export const FORM_DECANT_SIZES = [5, 10] as const

function bottleCostOf(product: InventoryProductView): string {
  if (product.costPerMl === null || !product.bottleMl) return ''
  return String(Math.round(product.costPerMl * product.bottleMl * 100) / 100)
}

/** Live "cada ml te cuesta…" under the bottle cost, so the owner checks the number before saving. */
function BottleCostHint({
  bottleMl,
  bottleCost,
  packagingCost,
}: {
  bottleMl: string
  bottleCost: string
  packagingCost: DecantPrices
}) {
  const preview = bottleCostPreview(bottleMl, bottleCost)
  if (!preview) {
    return (
      <p className="text-xs text-white/55">
        Lo que pagaste por el frasco completo. Con eso calculamos cuánto te cuesta cada decant de este perfume.
      </p>
    )
  }
  return (
    <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/70" aria-live="polite">
      <p>
        Cada ml te cuesta <span className="font-semibold text-white">{formatLempiras(preview.costPerMl)}</span>.
      </p>
      <ul className="mt-1 space-y-0.5">
        {FORM_DECANT_SIZES.map((ml) => {
          const atomizer = packagingCost[String(ml)] ?? 0
          const perfume = preview.perfumeFor(ml)
          return (
            <li key={ml}>
              Decant de {ml} ml: perfume {formatLempiras(perfume)}
              {atomizer > 0
                ? ` + atomizador ${formatLempiras(atomizer)} = ${formatLempiras(Math.round((perfume + atomizer) * 100) / 100)}`
                : ''}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function InventoryProductDialog({
  mode,
  product,
  siteId,
  saving,
  error,
  onClose,
  onSubmit,
  onDelete,
  packagingCost = {},
}: {
  mode: 'create' | 'edit'
  product: InventoryProductView | null
  siteId: string
  /** Atomizer cost per size, for the live cost hint. */
  packagingCost?: DecantPrices
  saving: boolean
  error: string | null
  onClose: () => void
  onSubmit: (draft: InventoryDraft) => void
  onDelete: () => void
}) {
  const [draft, setDraft] = useState<InventoryDraft>(() =>
    mode === 'edit' && product
      ? {
          nombre: product.nombre,
          sku: product.sku,
          precio: String(product.precio),
          stockMinimo: String(product.stockMinimo),
          stockInicial: '',
          imageUrl: product.imageUrl ?? '',
          unit: product.unit,
          bottleMl: product.bottleMl ? String(product.bottleMl) : '',
          bottleCost: bottleCostOf(product),
          price5: product.decantPrices['5'] !== undefined ? String(product.decantPrices['5']) : '',
          price10: product.decantPrices['10'] !== undefined ? String(product.decantPrices['10']) : '',
        }
      : EMPTY_DRAFT
  )
  const ml = draft.unit === 'ml'
  const inputClass = 'input-glass mt-1 h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0'

  function unitClass(active: boolean) {
    return active
      ? 'border-brand-400/40 bg-brand-600/25 font-semibold text-white'
      : 'border-white/15 bg-white/5 text-white/70 hover:bg-white/10'
  }

  function setField(key: keyof InventoryDraft, value: string) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  return (
    <Dialog title={mode === 'create' ? 'Nuevo producto' : 'Editar producto'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit(draft)
        }}
      >
        <div className="space-y-1 text-sm text-white/80">
          <span className="block">¿Cómo lo vendes?</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cómo lo vendes">
            <button
              type="button"
              role="radio"
              aria-checked={!ml}
              className={`rounded-xl border px-3 py-2 text-sm ${unitClass(!ml)}`}
              onClick={() => setField('unit', 'unidad')}
            >
              Por unidad
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={ml}
              className={`rounded-xl border px-3 py-2 text-sm ${unitClass(ml)}`}
              onClick={() => setField('unit', 'ml')}
            >
              En decants (por ml)
            </button>
          </div>
        </div>
        <label className="block text-sm text-white/80">
          Nombre
          <Input
            value={draft.nombre}
            onChange={(event) => setField('nombre', event.target.value)}
            className="input-glass mt-1 h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
            required
          />
        </label>
        <label className="block text-sm text-white/80">
          Código
          <span className="block text-xs text-white/55">Una clave corta para reconocerlo, por ejemplo YSL-LIBRE-5ML.</span>
          <Input
            value={draft.sku}
            onChange={(event) => setField('sku', event.target.value)}
            className="input-glass mt-1 h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
            required
          />
        </label>
        <div className="block text-sm text-white/80">
          <span className="mb-1 block">Foto</span>
          <ImageUploadField
            value={draft.imageUrl}
            onChange={(next) => setField('imageUrl', next)}
            siteId={siteId}
            kind="product"
            label="foto"
            showUrl={false}
            inputClassName="input-glass h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
        </div>
        {ml ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-white/80">
                Tamaño del frasco (ml)
                <Input
                  value={draft.bottleMl}
                  onChange={(event) => setField('bottleMl', event.target.value)}
                  inputMode="numeric"
                  placeholder="100"
                  className={inputClass}
                  required
                />
              </label>
              <label className="block text-sm text-white/80">
                Costo del frasco (L.)
                <Input
                  value={draft.bottleCost}
                  onChange={(event) => setField('bottleCost', event.target.value)}
                  inputMode="decimal"
                  placeholder="3000"
                  className={inputClass}
                />
              </label>
            </div>
            <BottleCostHint bottleMl={draft.bottleMl} bottleCost={draft.bottleCost} packagingCost={packagingCost} />
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-white/80">
                Precio decant 5 ml (L.)
                <Input
                  value={draft.price5}
                  onChange={(event) => setField('price5', event.target.value)}
                  inputMode="decimal"
                  className={inputClass}
                />
              </label>
              <label className="block text-sm text-white/80">
                Precio decant 10 ml (L.)
                <Input
                  value={draft.price10}
                  onChange={(event) => setField('price10', event.target.value)}
                  inputMode="decimal"
                  className={inputClass}
                />
              </label>
            </div>
            <p className="text-xs text-white/55">Deja vacío el tamaño que no vendes. Estos precios salen en tu página.</p>
          </>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          {ml ? null : (
            <label className="block text-sm text-white/80">
              Precio
              <Input
                value={draft.precio}
                onChange={(event) => setField('precio', event.target.value)}
                inputMode="decimal"
                className={inputClass}
                required
              />
            </label>
          )}
          <label className="block text-sm text-white/80">
            Avisarme si quedan
            <Input
              value={draft.stockMinimo}
              onChange={(event) => setField('stockMinimo', event.target.value)}
              inputMode="numeric"
              aria-describedby="stock-minimo-hint"
              className="input-glass mt-1 h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
              required
            />
            <span id="stock-minimo-hint" className="mt-1 block text-xs text-white/55">
              {ml ? 'ml o menos' : 'unidades o menos'}
            </span>
          </label>
        </div>
        {mode === 'create' ? (
          <label className="block text-sm text-white/80">
            {ml ? 'ml que te quedan ahora' : 'Stock inicial'}
            <Input
              value={draft.stockInicial}
              onChange={(event) => setField('stockInicial', event.target.value)}
              inputMode="numeric"
              placeholder="0"
              className="input-glass mt-1 h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
            />
          </label>
        ) : (
          <p className="text-xs text-white/55">
            {ml
              ? 'Los ml bajan solos con cada venta. Para abrir un frasco nuevo o corregir, usa «Mover».'
              : 'El saldo se mueve desde la tabla: + y − de a uno, o «Mover» para varias unidades.'}
          </p>
        )}
        {error ? <p className="text-sm text-red-300">{error}</p> : null}
        <div className="flex items-center justify-between gap-2">
          {mode === 'edit' ? (
            <Button type="button" variant="ghost" onClick={onDelete} disabled={saving}>
              <Trash2 className="mr-2 h-4 w-4" />
              Borrar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              Guardar
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  )
}

export function InventoryMoveDialog({
  product,
  saving,
  error,
  onClose,
  onSubmit,
}: {
  product: InventoryProductView
  saving: boolean
  error: string | null
  onClose: () => void
  onSubmit: (delta: number) => void
}) {
  const [kind, setKind] = useState<MoveKind>('in')
  const [qty, setQty] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const ml = product.unit === 'ml'
  const parsed = movementDelta(kind, qty, product.stockActual, product.unit)
  const after = parsed.delta === null ? null : product.stockActual + parsed.delta

  function kindClass(active: boolean) {
    return active
      ? 'border-brand-400/40 bg-brand-600/25 font-semibold text-white'
      : 'border-white/15 bg-white/5 text-white/70 hover:bg-white/10'
  }

  return (
    <Dialog title="Mover stock" onClose={onClose} className="max-w-sm">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (parsed.delta === null) {
            setLocalError(parsed.error)
            return
          }
          setLocalError(null)
          onSubmit(parsed.delta)
        }}
      >
        <p className="-mt-2 text-sm text-white/60">{product.nombre}</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de movimiento">
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'in'}
            disabled={saving}
            className={`rounded-xl border px-3 py-2 text-sm ${kindClass(kind === 'in')}`}
            onClick={() => setKind('in')}
          >
            Entrada
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'out'}
            disabled={saving}
            className={`rounded-xl border px-3 py-2 text-sm ${kindClass(kind === 'out')}`}
            onClick={() => setKind('out')}
          >
            Salida
          </button>
        </div>
        <label className="block text-sm text-white/80">
          {ml ? 'Cantidad (ml)' : 'Cantidad'}
          <Input
            value={qty}
            onChange={(event) => {
              setQty(event.target.value)
              setLocalError(null)
            }}
            inputMode="numeric"
            placeholder={ml ? `Ej. ${product.bottleMl ?? 100} al abrir un frasco nuevo` : 'Ej. 24'}
            disabled={saving}
            data-autofocus
            className="input-glass mt-1 h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
        </label>
        <p className="text-sm text-white/70">
          {ml ? 'Te quedan' : 'Stock actual'}: <span className="font-mono text-white">{product.stockActual}{ml ? ' ml' : ''}</span>
          {after !== null ? (
            <>
              {' '}→ quedará: <span className="font-mono text-white">{after}{ml ? ' ml' : ''}</span>
            </>
          ) : null}
        </p>
        {localError || error ? <p className="text-sm text-red-300">{localError ?? error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {kind === 'in' ? 'Registrar entrada' : 'Registrar salida'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
