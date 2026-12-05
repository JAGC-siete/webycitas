/**
 * Carrito de la página pública que cierra la venta por WhatsApp.
 * Funciones puras: el componente de React solo guarda el estado y llama a estas.
 * Del navegador solo se persiste clave + cantidad; nombre y precio salen siempre
 * de la página publicada, así un cambio de precio no deja el carrito desfasado.
 */

import { whatsappHref } from './cta'
import { decantSizes, formatInventoryPrice, offerSoldOut, type PublicInventoryOffer } from './inventory'
import {
  slugifyBusinessName,
  type LandingDeliveryOption,
  type LandingPageBusiness,
  type LandingPageCommerce,
  type LandingPageContent,
  type LandingPaymentMethod,
} from './page-schema'

export const CART_MAX_QTY_PER_LINE = 99
export const CART_MAX_LINES = 30
/** wa.me falla o corta el texto con URLs muy largas. */
export const CART_MAX_HREF_LENGTH = 2000
const CART_STORAGE_VERSION = 1
const CART_TTL_MS = 7 * 24 * 60 * 60 * 1000

export const PAYMENT_METHOD_LABELS: Record<LandingPaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia bancaria',
  tarjeta: 'Tarjeta',
  link: 'Link de pago',
}

export const DELIVERY_OPTION_LABELS: Record<LandingDeliveryOption, string> = {
  recoger: 'Recoger en el negocio',
  envio: 'Envío a domicilio',
}

export interface CartLine {
  key: string
  qty: number
}

export interface CartCatalogItem {
  key: string
  /** Clave del producto; igual a `key` cuando no tiene tamaños. Agrupa los tamaños en la tarjeta. */
  groupKey: string
  /** Nombre completo para el pedido: "Oud Real 10 ml". */
  name: string
  /** "10 ml", o null si el producto no tiene tamaños. */
  variantLabel: string | null
  /** null = el producto no tiene precio sumable ("precio a confirmar"). */
  unitPrice: number | null
  /** null = sin inventario vivo, solo aplica el tope general. */
  maxQty: number | null
  imageUrl: string | null
}

export type CartCatalog = Map<string, CartCatalogItem>

export function isCartEnabled(content: Pick<LandingPageContent, 'commerce'>): boolean {
  return content.commerce?.cart === true
}

/** Estable aunque el dueño reordene la lista; el índice no lo es. */
export function cartItemKey(blockId: string, item: { name: string; inventoryProductId?: string }): string {
  if (item.inventoryProductId) return `p:${item.inventoryProductId}`
  return `${blockId}:${slugifyBusinessName(item.name) || 'item'}`
}

export function cartVariantKey(groupKey: string, label: string): string {
  return `${groupKey}#${slugifyBusinessName(label) || 'size'}`
}

type CatalogItemInput = Extract<LandingPageContent['blocks'][number], { kind: 'items' }>['items'][number]

interface SizeOption {
  label: string
  price: number | null
  maxQty: number | null
}

/**
 * Tamaños que se pueden pedir. Un decant vinculado al inventario los toma de ahí
 * (precio por tamaño y cuántos alcanzan con los ml que quedan); si no, de los que
 * escribió el dueño. null = producto sin tamaños.
 */
function sizeOptions(item: CatalogItemInput, offer: PublicInventoryOffer | undefined): SizeOption[] | null {
  if (offer?.unit === 'ml') {
    const prices = offer.decantPrices ?? {}
    const sizes = decantSizes(prices)
    if (sizes.length === 0) return null
    // Each size is capped on its own; mixing sizes may still exceed the bottle, so the shop confirms in chat.
    return sizes
      .map((ml) => ({ label: `${ml} ml`, price: prices[String(ml)] ?? null, maxQty: Math.floor(offer.stockActual / ml) }))
      .filter((size) => size.maxQty >= 1)
  }
  if (!item.variants || item.variants.length === 0) return null
  return item.variants.map((variant) => ({
    label: variant.label,
    price: variant.price ?? null,
    maxQty: offer ? offer.stockActual : null,
  }))
}

/**
 * Productos que se pueden agregar, un renglón por tamaño. Los agotados no entran.
 * Si el mismo producto sale en dos bloques, vale el primero.
 */
export function buildCartCatalog(
  content: Pick<LandingPageContent, 'blocks'>,
  offers?: Record<string, PublicInventoryOffer> | null
): CartCatalog {
  const catalog: CartCatalog = new Map()
  const seenGroups = new Set<string>()
  for (const block of content.blocks) {
    if (block.kind !== 'items' || !block.visible) continue
    for (const item of block.items) {
      const groupKey = cartItemKey(block.id, item)
      if (seenGroups.has(groupKey)) continue
      seenGroups.add(groupKey)
      if (item.soldOut) continue
      const offer = item.inventoryProductId ? offers?.[item.inventoryProductId] : undefined
      if (offer && offerSoldOut(offer)) continue
      const imageUrl = item.imageUrl ?? null

      const sizes = sizeOptions(item, offer)
      if (sizes) {
        for (const size of sizes) {
          const key = cartVariantKey(groupKey, size.label)
          if (catalog.has(key)) continue
          catalog.set(key, {
            key,
            groupKey,
            name: `${item.name} ${size.label}`,
            variantLabel: size.label,
            unitPrice: size.price,
            maxQty: size.maxQty,
            imageUrl,
          })
        }
        continue
      }

      // A decant without size prices: the shop confirms size and price in the chat.
      const byMl = offer?.unit === 'ml'
      catalog.set(groupKey, {
        key: groupKey,
        groupKey,
        name: item.name,
        variantLabel: null,
        unitPrice: byMl ? null : offer ? offer.precio : (item.price ?? null),
        maxQty: byMl ? null : offer ? offer.stockActual : null,
        imageUrl,
      })
    }
  }
  return catalog
}

/** Las entradas de un producto en orden: una sola, o una por tamaño. */
export function catalogGroup(catalog: CartCatalog, groupKey: string): CartCatalogItem[] {
  return [...catalog.values()].filter((item) => item.groupKey === groupKey)
}

function maxQtyFor(item: CartCatalogItem | undefined): number {
  if (!item) return 0
  return Math.min(CART_MAX_QTY_PER_LINE, item.maxQty ?? CART_MAX_QTY_PER_LINE)
}

export function addToCart(lines: CartLine[], key: string, catalog: CartCatalog): CartLine[] {
  const max = maxQtyFor(catalog.get(key))
  if (max === 0) return lines
  const existing = lines.find((line) => line.key === key)
  if (existing) {
    if (existing.qty >= max) return lines
    return lines.map((line) => (line.key === key ? { ...line, qty: line.qty + 1 } : line))
  }
  if (lines.length >= CART_MAX_LINES) return lines
  return [...lines, { key, qty: 1 }]
}

/** Bajar de 1 quita la línea. */
export function decrementInCart(lines: CartLine[], key: string): CartLine[] {
  return lines
    .map((line) => (line.key === key ? { ...line, qty: line.qty - 1 } : line))
    .filter((line) => line.qty > 0)
}

export function removeFromCart(lines: CartLine[], key: string): CartLine[] {
  return lines.filter((line) => line.key !== key)
}

/** Deja el carrito guardado en línea con la página actual: quita lo que ya no existe y respeta el stock. */
export function reconcileCart(lines: CartLine[], catalog: CartCatalog): CartLine[] {
  const out: CartLine[] = []
  const seen = new Set<string>()
  for (const line of lines) {
    if (seen.has(line.key) || out.length >= CART_MAX_LINES) continue
    const max = maxQtyFor(catalog.get(line.key))
    const qty = Math.min(Math.floor(line.qty), max)
    if (qty < 1) continue
    seen.add(line.key)
    out.push({ key: line.key, qty })
  }
  return out
}

export interface CartSummaryLine {
  key: string
  name: string
  qty: number
  unitPrice: number | null
  lineTotal: number | null
}

export interface CartSummary {
  lines: CartSummaryLine[]
  /** Suma solo los productos con precio. */
  subtotal: number
  /** Unidades en el carrito (para el contador del botón). */
  itemCount: number
  /** Líneas sin precio sumable. */
  unpricedCount: number
}

export function summarizeCart(lines: CartLine[], catalog: CartCatalog): CartSummary {
  const summary: CartSummary = { lines: [], subtotal: 0, itemCount: 0, unpricedCount: 0 }
  for (const line of lines) {
    const item = catalog.get(line.key)
    if (!item) continue
    // Centavos enteros para que 0.1 + 0.2 no deje L. 0.30000000000000004.
    const lineTotal = item.unitPrice === null ? null : Math.round(item.unitPrice * 100 * line.qty) / 100
    summary.lines.push({ key: line.key, name: item.name, qty: line.qty, unitPrice: item.unitPrice, lineTotal })
    summary.itemCount += line.qty
    if (lineTotal === null) summary.unpricedCount += 1
    else summary.subtotal = Math.round((summary.subtotal + lineTotal) * 100) / 100
  }
  return summary
}

/* ------------------------------------------------------------------ *
 * Persistencia en localStorage
 * ------------------------------------------------------------------ */

/** Todos los sites comparten host: el slug evita mezclar carritos. */
export function cartStorageKey(slug: string): string {
  return `wyc-cart:${slug}`
}

export function serializeCart(lines: CartLine[], now: number = Date.now()): string {
  return JSON.stringify({ v: CART_STORAGE_VERSION, savedAt: now, lines })
}

/** Cualquier cosa rara (JSON roto, otra versión, vencido) = carrito vacío. */
export function parseStoredCart(raw: string | null, now: number = Date.now()): CartLine[] {
  if (!raw) return []
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return []
  }
  if (!data || typeof data !== 'object') return []
  const record = data as { v?: unknown; savedAt?: unknown; lines?: unknown }
  if (record.v !== CART_STORAGE_VERSION || typeof record.savedAt !== 'number') return []
  if (now - record.savedAt > CART_TTL_MS) return []
  if (!Array.isArray(record.lines)) return []
  return record.lines
    .filter(
      (line): line is CartLine =>
        Boolean(line) &&
        typeof line === 'object' &&
        typeof (line as CartLine).key === 'string' &&
        typeof (line as CartLine).qty === 'number' &&
        Number.isFinite((line as CartLine).qty)
    )
    .slice(0, CART_MAX_LINES)
    .map((line) => ({ key: line.key.slice(0, 200), qty: line.qty }))
}

/* ------------------------------------------------------------------ *
 * Datos de entrega y mensaje de WhatsApp
 * ------------------------------------------------------------------ */

export interface CartCheckoutDetails {
  name: string
  delivery?: LandingDeliveryOption
  address?: string
  payment?: LandingPaymentMethod
  note?: string
}

export const CHECKOUT_NAME_MAX = 80
export const CHECKOUT_ADDRESS_MAX = 200
export const CHECKOUT_NOTE_MAX = 200

/** Errores por campo en palabras del cliente final. Vacío = se puede enviar. */
export function validateCheckout(
  details: CartCheckoutDetails,
  commerce: LandingPageCommerce | undefined
): Partial<Record<keyof CartCheckoutDetails, string>> {
  const errors: Partial<Record<keyof CartCheckoutDetails, string>> = {}
  const name = details.name.trim()
  if (name.length < 2) errors.name = 'Escribe tu nombre para que el negocio sepa quién pide.'
  else if (name.length > CHECKOUT_NAME_MAX) errors.name = `El nombre no puede pasar de ${CHECKOUT_NAME_MAX} letras.`

  const deliveryOptions = commerce?.delivery ?? []
  if (deliveryOptions.length > 0) {
    if (!details.delivery || !deliveryOptions.includes(details.delivery)) {
      errors.delivery = 'Elige cómo quieres recibir tu pedido.'
    } else if (details.delivery === 'envio') {
      const address = details.address?.trim() ?? ''
      if (address.length < 5) errors.address = 'Escribe la dirección de entrega con una referencia.'
      else if (address.length > CHECKOUT_ADDRESS_MAX)
        errors.address = `La dirección no puede pasar de ${CHECKOUT_ADDRESS_MAX} letras.`
    }
  }

  const paymentMethods = commerce?.paymentMethods ?? []
  if (paymentMethods.length > 0 && (!details.payment || !paymentMethods.includes(details.payment))) {
    errors.payment = 'Elige cómo quieres pagar.'
  }

  if ((details.note?.trim().length ?? 0) > CHECKOUT_NOTE_MAX) {
    errors.note = `La nota no puede pasar de ${CHECKOUT_NOTE_MAX} letras.`
  }
  return errors
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function productLine(line: CartSummaryLine): string {
  const price = line.lineTotal === null ? 'precio a confirmar' : formatInventoryPrice(line.lineTotal)
  return `• ${line.qty}x ${line.name} - ${price}`
}

/**
 * Texto del pedido. `maxProductLines` lo usa orderWhatsappHref para recortar
 * cuando el enlace quedaría demasiado largo.
 */
export function buildOrderMessage(
  business: Pick<LandingPageBusiness, 'name'>,
  summary: CartSummary,
  details: CartCheckoutDetails,
  maxProductLines: number = CART_MAX_LINES
): string {
  const shown = summary.lines.slice(0, Math.max(1, maxProductLines))
  const hidden = summary.lines.length - shown.length
  const parts: string[] = [`Hola ${business.name}, me gustaría hacer este pedido:`, '']
  parts.push(...shown.map(productLine))
  if (hidden > 0) parts.push(`• …y ${hidden} ${hidden === 1 ? 'producto más' : 'productos más'}`)
  parts.push('')

  if (summary.unpricedCount === summary.lines.length) {
    parts.push('Total: a confirmar')
  } else {
    let total = `Total estimado: ${formatInventoryPrice(summary.subtotal)}`
    if (summary.unpricedCount > 0) {
      total += ` (+ ${summary.unpricedCount} ${summary.unpricedCount === 1 ? 'producto' : 'productos'} por confirmar)`
    }
    parts.push(total)
  }

  parts.push(`Nombre: ${oneLine(details.name)}`)
  if (details.delivery) {
    const address = details.delivery === 'envio' && details.address ? ` - ${oneLine(details.address)}` : ''
    parts.push(`Entrega: ${DELIVERY_OPTION_LABELS[details.delivery]}${address}`)
  }
  if (details.payment) parts.push(`Pago: ${PAYMENT_METHOD_LABELS[details.payment]}`)
  if (details.note?.trim()) parts.push(`Nota: ${oneLine(details.note)}`)
  return parts.join('\n')
}

/** null si el negocio no tiene WhatsApp o el carrito está vacío. */
export function orderWhatsappHref(
  business: LandingPageBusiness,
  summary: CartSummary,
  details: CartCheckoutDetails
): string | null {
  if (summary.lines.length === 0) return null
  let maxLines = summary.lines.length
  let href = whatsappHref(business, buildOrderMessage(business, summary, details, maxLines))
  while (href && href.length > CART_MAX_HREF_LENGTH && maxLines > 1) {
    maxLines -= 1
    href = whatsappHref(business, buildOrderMessage(business, summary, details, maxLines))
  }
  return href
}
