/**
 * Piezas del carrito que cada plantilla coloca a su manera: el botón de cada producto
 * y el botón que abre el pedido. Sin carrito activo no pintan nada.
 */

import { ShoppingBag } from 'lucide-react'
import { cartItemKey } from '../../../lib/landings/cart'
import { cn } from '../../../lib/utils'
import { QtyStepper } from './CartDialog'
import { useCart } from './CartProvider'

/** "Agregar" o, si ya está en el pedido, el selector de cantidad. null si el producto no se puede pedir. */
export function CartItemControl({
  blockId,
  item,
  addClassName,
  stepperClassName,
}: {
  blockId: string
  item: { name: string; inventoryProductId?: string }
  addClassName?: string
  stepperClassName?: string
}) {
  const cart = useCart()
  if (!cart) return null
  const key = cartItemKey(blockId, item)
  if (!cart.catalog.has(key)) return null
  const qty = cart.qtyOf(key)
  if (qty > 0) {
    return <QtyStepper cart={cart} itemKey={key} name={item.name} qty={qty} className={stepperClassName} />
  }
  return (
    <button
      type="button"
      onClick={() => cart.add(key)}
      aria-label={`Agregar ${item.name} a tu pedido`}
      className={addClassName}
    >
      Agregar
    </button>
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
