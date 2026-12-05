/**
 * Piezas del carrito que cada plantilla coloca a su manera: el botón de cada producto
 * y el botón que abre el pedido. Sin carrito activo no pintan nada.
 */

import { useState } from 'react'
import { ShoppingBag } from 'lucide-react'
import { cartItemKey, catalogGroup } from '../../../lib/landings/cart'
import { formatInventoryPrice } from '../../../lib/landings/inventory'
import { cn } from '../../../lib/utils'
import { QtyStepper } from './CartDialog'
import { useCart } from './CartProvider'

/**
 * "Agregar" o, si ya está en el pedido, el selector de cantidad. Con tamaños, primero
 * se elige el tamaño. null si el producto no se puede pedir.
 */
export function CartItemControl({
  blockId,
  item,
  addClassName,
  stepperClassName,
  sizeClassName,
}: {
  blockId: string
  item: { name: string; inventoryProductId?: string }
  addClassName?: string
  stepperClassName?: string
  /** Botón de cada tamaño; el elegido lleva aria-pressed="true". */
  sizeClassName?: string
}) {
  const cart = useCart()
  const groupKey = cartItemKey(blockId, item)
  const options = cart ? catalogGroup(cart.catalog, groupKey) : []
  const [picked, setPicked] = useState<string | null>(null)
  if (!cart || options.length === 0) return null

  const selected = options.find((option) => option.key === picked) ?? options[0]
  const sized = options.some((option) => option.variantLabel !== null)
  const qty = cart.qtyOf(selected.key)

  const action =
    qty > 0 ? (
      <QtyStepper cart={cart} itemKey={selected.key} name={selected.name} qty={qty} className={stepperClassName} />
    ) : (
      <button
        type="button"
        onClick={() => cart.add(selected.key)}
        aria-label={`Agregar ${selected.name} a tu pedido`}
        className={addClassName}
      >
        Agregar
      </button>
    )

  if (!sized) return action

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Tamaño de ${item.name}`}>
        {options.map((option) => (
          <button
            key={option.key}
            type="button"
            aria-pressed={option.key === selected.key}
            onClick={() => setPicked(option.key)}
            className={cn(
              'rounded-md border px-2 py-1 text-xs font-medium transition-colors aria-pressed:bg-lp-accent aria-pressed:text-[color:var(--lp-on-accent)] aria-pressed:border-lp-accent',
              sizeClassName
            )}
          >
            {option.variantLabel}
            {option.unitPrice !== null ? ` · ${formatInventoryPrice(option.unitPrice)}` : ''}
            {cart.qtyOf(option.key) > 0 ? ` (${cart.qtyOf(option.key)})` : ''}
          </button>
        ))}
      </div>
      {action}
    </div>
  )
}

export function cartCountLabel(count: number): string {
  return count === 1 ? '1 producto' : `${count} productos`
}

/** Botón flotante para las plantillas que no tienen barra propia. Solo aparece con algo en el pedido. */
export function CartFloatingButton({ className }: { className?: string }) {
  const cart = useCart()
  if (!cart || cart.summary.itemCount === 0) return null
  return (
    <button
      type="button"
      onClick={() => cart.setOpen(true)}
      className={cn(
        'fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-lp-accent px-5 py-3 text-sm font-semibold text-[color:var(--lp-on-accent)] shadow-lg shadow-black/30 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
        className
      )}
    >
      <ShoppingBag className="h-4 w-4" aria-hidden />
      Ver mi pedido · {cartCountLabel(cart.summary.itemCount)}
    </button>
  )
}
