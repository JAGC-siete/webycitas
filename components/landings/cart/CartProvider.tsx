/**
 * Estado del carrito de una página pública. Solo existe si content.commerce.cart está encendido.
 * localStorage se lee después de montar: el HTML del servidor siempre sale con el carrito vacío
 * y así React no ve diferencias al hidratar.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  addToCart,
  buildCartCatalog,
  cartStorageKey,
  decrementInCart,
  isCartEnabled,
  parseStoredCart,
  reconcileCart,
  removeFromCart,
  serializeCart,
  summarizeCart,
  type CartCatalog,
  type CartLine,
  type CartSummary,
} from '../../../lib/landings/cart'
import type { PublicInventoryOffer } from '../../../lib/landings/inventory'
import type { LandingPageBusiness, LandingPageCommerce } from '../../../lib/landings/page-schema'
import type { PublicLandingPage } from '../../../types/landing'

export interface CartState {
  business: LandingPageBusiness
  commerce: LandingPageCommerce
  catalog: CartCatalog
  summary: CartSummary
  qtyOf: (key: string) => number
  add: (key: string) => void
  decrement: (key: string) => void
  remove: (key: string) => void
  clear: () => void
  isOpen: boolean
  setOpen: (open: boolean) => void
}

const CartContext = createContext<CartState | null>(null)

/** null cuando la página no tiene carrito: los renderers siguen con su pedido por producto. */
export function useCart(): CartState | null {
  return useContext(CartContext)
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    // Safari privado o almacenamiento bloqueado: el carrito vive solo en memoria.
    return null
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    /* ver readStorage */
  }
}

export function CartProvider({
  page,
  stockByProductId,
  children,
}: {
  page: PublicLandingPage
  stockByProductId?: Record<string, PublicInventoryOffer>
  children: ReactNode
}) {
  if (!isCartEnabled(page.content) || !page.content.commerce) return <>{children}</>
  return (
    <CartStateProvider page={page} commerce={page.content.commerce} stockByProductId={stockByProductId}>
      {children}
    </CartStateProvider>
  )
}

function CartStateProvider({
  page,
  commerce,
  stockByProductId,
  children,
}: {
  page: PublicLandingPage
  commerce: LandingPageCommerce
  stockByProductId?: Record<string, PublicInventoryOffer>
  children: ReactNode
}) {
  const storageKey = cartStorageKey(page.slug)
  const catalog = useMemo(
    () => buildCartCatalog(page.content, stockByProductId),
    [page.content, stockByProductId]
  )
  const [lines, setLines] = useState<CartLine[]>([])
  const [hydrated, setHydrated] = useState(false)
  const [isOpen, setOpen] = useState(false)

  useEffect(() => {
    setLines(reconcileCart(parseStoredCart(readStorage(storageKey)), catalog))
    setHydrated(true)
  }, [storageKey, catalog])

  useEffect(() => {
    if (!hydrated) return
    writeStorage(storageKey, lines.length > 0 ? serializeCart(lines) : null)
  }, [hydrated, storageKey, lines])

  const add = useCallback((key: string) => setLines((current) => addToCart(current, key, catalog)), [catalog])
  const decrement = useCallback((key: string) => setLines((current) => decrementInCart(current, key)), [])
  const remove = useCallback((key: string) => setLines((current) => removeFromCart(current, key)), [])
  const clear = useCallback(() => setLines([]), [])

  const value = useMemo<CartState>(() => {
    const qty = new Map(lines.map((line) => [line.key, line.qty]))
    return {
      business: page.content.business,
      commerce,
      catalog,
      summary: summarizeCart(lines, catalog),
      qtyOf: (key) => qty.get(key) ?? 0,
      add,
      decrement,
      remove,
      clear,
      isOpen,
      setOpen,
    }
  }, [lines, catalog, commerce, page.content.business, add, decrement, remove, clear, isOpen])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}
