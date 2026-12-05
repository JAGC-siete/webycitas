/**
 * Panel del pedido: líneas con + / −, datos de entrega y el botón que abre WhatsApp.
 * No cobra ni guarda nada en el servidor; nombre y dirección viven solo en memoria.
 */

import { useState, type FormEvent } from 'react'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { Dialog } from '../../ui/dialog'
import {
  CART_MAX_QTY_PER_LINE,
  CHECKOUT_ADDRESS_MAX,
  CHECKOUT_NAME_MAX,
  CHECKOUT_NOTE_MAX,
  DELIVERY_OPTION_LABELS,
  PAYMENT_METHOD_LABELS,
  orderWhatsappHref,
  validateCheckout,
  type CartCheckoutDetails,
} from '../../../lib/landings/cart'
import { formatInventoryPrice } from '../../../lib/landings/inventory'
import { cn } from '../../../lib/utils'
import { useCart, type CartState } from './CartProvider'

const fieldClass =
  'mt-1 w-full rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-white/55 focus:border-lp-accent focus:outline-none focus:ring-2 focus:ring-lp-accent/40'
const errorClass = 'mt-1 text-xs text-red-300'
const accentButton =
  'inline-flex w-full items-center justify-center rounded-lg bg-lp-accent px-4 py-3 text-sm font-semibold text-[color:var(--lp-on-accent)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70'

type Errors = Partial<Record<keyof CartCheckoutDetails, string>>

export default function CartDialog() {
  const cart = useCart()
  if (!cart || !cart.isOpen) return null
  return <CartDialogPanel cart={cart} />
}

function CartDialogPanel({ cart }: { cart: CartState }) {
  const { summary, commerce, business } = cart
  const [details, setDetails] = useState<CartCheckoutDetails>({
    name: '',
    delivery: commerce.delivery.length === 1 ? commerce.delivery[0] : undefined,
    payment: commerce.paymentMethods.length === 1 ? commerce.paymentMethods[0] : undefined,
  })
  const [errors, setErrors] = useState<Errors>({})
  const [confirmClear, setConfirmClear] = useState(false)
  const [sent, setSent] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)

  function update<K extends keyof CartCheckoutDetails>(key: K, value: CartCheckoutDetails[K]) {
    setDetails((current) => ({ ...current, [key]: value }))
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }))
  }

  function close() {
    cart.setOpen(false)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const found = validateCheckout(details, commerce)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    const href = orderWhatsappHref(business, summary, details)
    if (!href) {
      setLinkError('Este negocio todavía no tiene WhatsApp en su página. Escríbele por otro medio.')
      return
    }
    setLinkError(null)
    const opened = window.open(href, '_blank')
    if (opened) opened.opener = null
    else window.location.href = href
    setSent(true)
  }

  if (summary.lines.length === 0) {
    return (
      <Dialog title="Tu pedido" onClose={close}>
        <p className="text-sm text-white/75">Todavía no agregas productos. Toca “Agregar” en los que te gusten.</p>
        <button type="button" className={accentButton} onClick={close}>
          Ver productos
        </button>
      </Dialog>
    )
  }

  if (sent) {
    return (
      <Dialog title="Tu pedido va a WhatsApp" onClose={close}>
        <p className="text-sm text-white/75">
          Abrimos WhatsApp con tu pedido ya escrito. Solo toca Enviar y {business.name} te confirma disponibilidad,
          entrega y pago por el chat.
        </p>
        <div className="space-y-2">
          <button
            type="button"
            className={accentButton}
            onClick={() => {
              cart.clear()
              close()
            }}
          >
            Ya lo envié, vaciar mi pedido
          </button>
          <button
            type="button"
            className="w-full rounded-lg px-4 py-2 text-sm text-white/75 hover:bg-white/10 hover:text-white"
            onClick={() => setSent(false)}
          >
            Volver a mi pedido
          </button>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title="Tu pedido" onClose={close} className="max-w-lg">
      <ul className="divide-y divide-white/10" aria-label="Productos en tu pedido">
        {summary.lines.map((line) => (
          <li key={line.key} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{line.name}</p>
              <p className="text-xs text-white/65">
                {line.lineTotal === null ? 'Precio a confirmar' : formatInventoryPrice(line.lineTotal)}
              </p>
            </div>
            <QtyStepper cart={cart} itemKey={line.key} name={line.name} qty={line.qty} />
            <button
              type="button"
              onClick={() => cart.remove(line.key)}
              aria-label={`Quitar ${line.name}`}
              className="rounded-md p-2 text-white/65 hover:bg-white/10 hover:text-white"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between border-t border-white/10 pt-3">
        <div>
          <p className="text-sm text-white/75">
            {summary.unpricedCount === summary.lines.length ? 'Total' : 'Total estimado'}
          </p>
          {summary.unpricedCount > 0 && summary.unpricedCount < summary.lines.length ? (
            <p className="text-xs text-white/65">
              + {summary.unpricedCount} {summary.unpricedCount === 1 ? 'producto' : 'productos'} por confirmar
            </p>
          ) : null}
        </div>
        <p className="text-lg font-semibold">
          {summary.unpricedCount === summary.lines.length ? 'A confirmar' : formatInventoryPrice(summary.subtotal)}
        </p>
      </div>

      {confirmClear ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-white/5 p-3 text-sm">
          <span>
            ¿Quitar {summary.lines.length === 1 ? 'el producto' : `los ${summary.lines.length} productos`} de tu
            pedido?
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              className="rounded-md px-3 py-1.5 text-white/75 hover:bg-white/10 hover:text-white"
              onClick={() => setConfirmClear(false)}
            >
              No
            </button>
            <button
              type="button"
              className="rounded-md bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700"
              onClick={() => {
                cart.clear()
                setConfirmClear(false)
              }}
            >
              Sí, vaciar
            </button>
          </span>
        </div>
      ) : (
        <button
          type="button"
          className="text-xs text-white/65 underline-offset-4 hover:text-white hover:underline"
          onClick={() => setConfirmClear(true)}
        >
          Vaciar pedido
        </button>
      )}

      <form noValidate onSubmit={submit} className="space-y-4 border-t border-white/10 pt-4">
        <p className="text-sm text-white/75">
          Para enviar tu pedido, llena estos datos. No pagas nada aquí: lo acuerdas por WhatsApp con el negocio.
        </p>

        <div>
          <label htmlFor="cart-name" className="text-sm font-medium">
            Tu nombre
          </label>
          <input
            id="cart-name"
            className={fieldClass}
            value={details.name}
            maxLength={CHECKOUT_NAME_MAX}
            autoComplete="name"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? 'cart-name-error' : undefined}
            onChange={(event) => update('name', event.target.value)}
          />
          {errors.name ? (
            <p id="cart-name-error" className={errorClass}>
              {errors.name}
            </p>
          ) : null}
        </div>

        {commerce.delivery.length > 0 ? (
          <ChoiceGroup
            name="cart-delivery"
            legend="¿Cómo lo quieres recibir?"
            options={commerce.delivery.map((value) => ({ value, label: DELIVERY_OPTION_LABELS[value] }))}
            value={details.delivery}
            error={errors.delivery}
            onChange={(value) => update('delivery', value)}
          />
        ) : null}

        {details.delivery === 'envio' ? (
          <div>
            <label htmlFor="cart-address" className="text-sm font-medium">
              Dirección de entrega
            </label>
            <textarea
              id="cart-address"
              rows={2}
              className={fieldClass}
              value={details.address ?? ''}
              maxLength={CHECKOUT_ADDRESS_MAX}
              autoComplete="street-address"
              placeholder="Colonia, calle y una referencia"
              aria-invalid={Boolean(errors.address)}
              aria-describedby={errors.address ? 'cart-address-error' : undefined}
              onChange={(event) => update('address', event.target.value)}
            />
            {errors.address ? (
              <p id="cart-address-error" className={errorClass}>
                {errors.address}
              </p>
            ) : null}
          </div>
        ) : null}

        {commerce.paymentMethods.length > 0 ? (
          <ChoiceGroup
            name="cart-payment"
            legend="¿Cómo quieres pagar?"
            options={commerce.paymentMethods.map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] }))}
            value={details.payment}
            error={errors.payment}
            onChange={(value) => update('payment', value)}
          />
        ) : null}

        <div>
          <label htmlFor="cart-note" className="text-sm font-medium">
            Nota para el negocio <span className="font-normal text-white/65">(opcional)</span>
          </label>
          <input
            id="cart-note"
            className={fieldClass}
            value={details.note ?? ''}
            maxLength={CHECKOUT_NOTE_MAX}
            placeholder="Ejemplo: es para regalo"
            onChange={(event) => update('note', event.target.value)}
          />
          {errors.note ? <p className={errorClass}>{errors.note}</p> : null}
        </div>

        {linkError ? (
          <p role="alert" className="text-sm text-red-300">
            {linkError}
          </p>
        ) : null}

        <button type="submit" className={accentButton}>
          Enviar pedido por WhatsApp
        </button>
      </form>
    </Dialog>
  )
}

function ChoiceGroup<T extends string>({
  name,
  legend,
  options,
  value,
  error,
  onChange,
}: {
  name: string
  legend: string
  options: { value: T; label: string }[]
  value: T | undefined
  error?: string
  // eslint-disable-next-line no-unused-vars -- falso positivo: es un parámetro en posición de tipo
  onChange: (value: T) => void
}) {
  return (
    <fieldset aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'cursor-pointer rounded-lg border px-3 py-2 text-sm transition-colors',
              value === option.value
                ? 'border-lp-accent bg-white/15 text-white'
                : 'border-white/20 text-white/80 hover:bg-white/10'
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
      {error ? (
        <p id={`${name}-error`} className={errorClass}>
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}

export function QtyStepper({
  cart,
  itemKey,
  name,
  qty,
  className,
}: {
  cart: CartState
  itemKey: string
  name: string
  qty: number
  className?: string
}) {
  const item = cart.catalog.get(itemKey)
  const atMax = qty >= Math.min(CART_MAX_QTY_PER_LINE, item?.maxQty ?? CART_MAX_QTY_PER_LINE)
  return (
    <div className={cn('inline-flex items-center rounded-lg border border-white/20', className)}>
      <button
        type="button"
        onClick={() => cart.decrement(itemKey)}
        aria-label={qty === 1 ? `Quitar ${name}` : `Uno menos de ${name}`}
        className="p-2 hover:opacity-75"
      >
        <Minus className="h-4 w-4" />
      </button>
      <span className="min-w-[2ch] text-center text-sm font-semibold tabular-nums" aria-live="polite">
        {qty}
      </span>
      <button
        type="button"
        onClick={() => cart.add(itemKey)}
        disabled={atMax}
        aria-label={`Uno más de ${name}`}
        className="p-2 hover:opacity-75 disabled:opacity-40"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  )
}
