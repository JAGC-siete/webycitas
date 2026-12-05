import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  CART_MAX_HREF_LENGTH,
  CART_MAX_QTY_PER_LINE,
  addToCart,
  buildCartCatalog,
  buildOrderMessage,
  cartItemKey,
  catalogGroup,
  cartStorageKey,
  decrementInCart,
  isCartEnabled,
  orderWhatsappHref,
  parseStoredCart,
  reconcileCart,
  removeFromCart,
  serializeCart,
  summarizeCart,
  validateCheckout,
  type CartLine,
} from '../lib/landings/cart'
import {
  landingPageContentSchema,
  readLandingPageContent,
  type LandingPageContent,
} from '../lib/landings/page-schema'
import { templateContentFor } from '../lib/landings/templates'
import { parseCartPriceInput, suiteEditorFormSchema } from '../lib/landings/editor-form'
import { backfillCartFields, cartFieldsFromPriceLabel } from '../lib/landings/cart-backfill'
import { friendlyErrorPath, friendlyFieldError } from '../lib/landings/editor-labels'

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111'

function shop(): LandingPageContent {
  const base = templateContentFor('perfumeria')
  return landingPageContentSchema.parse({
    ...base,
    business: { ...base.business, name: 'Tienda Sol', whatsapp: '9999-8888' },
    commerce: { cart: true, paymentMethods: ['efectivo', 'transferencia'], delivery: ['recoger', 'envio'] },
    blocks: [
      {
        id: 'catalogo',
        kind: 'items',
        title: 'Catálogo',
        items: [
          { name: 'Camiseta Negra', price: 250, priceLabel: 'L. 250' },
          { name: 'Gorra Clásica', price: 250 },
          { name: 'Arreglo especial', priceLabel: 'A convenir' },
          { name: 'Perfume vivo', price: 1, inventoryProductId: PRODUCT_ID },
        ],
      },
      { id: 'oculto', kind: 'items', title: 'Oculto', visible: false, items: [{ name: 'Secreto', price: 5 }] },
    ],
  })
}

describe('esquema del carrito', () => {
  it('acepta commerce y price, y el carrito viene apagado por defecto', () => {
    const content = shop()
    assert.equal(isCartEnabled(content), true)
    assert.equal(isCartEnabled(templateContentFor('perfumeria')), false)
    const parsed = landingPageContentSchema.parse({ ...templateContentFor('spa'), commerce: {} })
    assert.deepEqual(parsed.commerce, { cart: false, paymentMethods: [], delivery: [] })
  })

  it('rechaza precio negativo al guardar y trata vacío como sin precio', () => {
    const base = shop()
    const block = { id: 'xx', kind: 'items', title: 'X', items: [{ name: 'Algo', price: -1 }] }
    assert.equal(landingPageContentSchema.safeParse({ ...base, blocks: [block] }).success, false)
    const blank = landingPageContentSchema.parse({
      ...base,
      blocks: [{ ...block, items: [{ name: 'Algo', price: '' }] }],
    })
    const first = blank.blocks[0]
    assert.ok(first.kind === 'items')
    assert.equal(first.items[0].price, undefined)
  })

  it('un commerce roto no tumba la página publicada: solo apaga el carrito', () => {
    const raw = { ...shop(), commerce: { cart: 'si', paymentMethods: ['bitcoin'] } }
    const read = readLandingPageContent(raw)
    assert.equal(read.ok, true)
    if (read.ok) assert.equal(isCartEnabled(read.content), false)
  })
})

describe('catálogo y cantidades', () => {
  it('usa el id de inventario o el slug del nombre como clave estable', () => {
    assert.equal(cartItemKey('catalogo', { name: 'Gorra Clásica' }), 'catalogo:gorra-clasica')
    assert.equal(cartItemKey('catalogo', { name: 'X', inventoryProductId: PRODUCT_ID }), `p:${PRODUCT_ID}`)
  })

  it('arma el catálogo con precio vivo, sin agotados ni bloques ocultos', () => {
    const content = shop()
    const live = buildCartCatalog(content, { [PRODUCT_ID]: { precio: 1800, stockActual: 2 } })
    assert.equal(live.get(`p:${PRODUCT_ID}`)?.unitPrice, 1800)
    assert.equal(live.get(`p:${PRODUCT_ID}`)?.maxQty, 2)
    assert.equal(live.get('catalogo:arreglo-especial')?.unitPrice, null)
    assert.equal(live.has('oculto:secreto'), false)

    const soldOut = buildCartCatalog(content, { [PRODUCT_ID]: { precio: 1800, stockActual: 0 } })
    assert.equal(soldOut.has(`p:${PRODUCT_ID}`), false)
  })

  it('un decant del inventario se pide por tamaño, con su precio y lo que alcanza en ml', () => {
    const catalog = buildCartCatalog(shop(), {
      [PRODUCT_ID]: { precio: 30, stockActual: 12, unit: 'ml', decantPrices: { '5': 250, '10': 420, '30': 1100 } },
    })
    const sizes = catalogGroup(catalog, `p:${PRODUCT_ID}`)
    assert.deepEqual(
      sizes.map((s) => [s.key, s.name, s.unitPrice, s.maxQty]),
      [
        [`p:${PRODUCT_ID}#5-ml`, 'Perfume vivo 5 ml', 250, 2],
        [`p:${PRODUCT_ID}#10-ml`, 'Perfume vivo 10 ml', 420, 1],
      ]
    )
  })

  it('un decant sin precios por tamaño entra con precio a confirmar', () => {
    const catalog = buildCartCatalog(shop(), { [PRODUCT_ID]: { precio: 30, stockActual: 90, unit: 'ml' } })
    assert.equal(catalog.get(`p:${PRODUCT_ID}`)?.unitPrice, null)
    assert.equal(catalog.get(`p:${PRODUCT_ID}`)?.maxQty, null)
  })

  it('usa los tamaños que escribió el dueño y salta los agotados a mano', () => {
    const content = landingPageContentSchema.parse({
      ...shop(),
      blocks: [
        {
          id: 'decants',
          kind: 'items',
          title: 'Decants',
          items: [
            {
              name: 'Oud Real',
              price: 999,
              variants: [
                { label: '5 ml', price: 125 },
                { label: '10 ml', price: 235 },
              ],
            },
            { name: 'Rosa de Taif', soldOut: true, variants: [{ label: '5 ml', price: 100 }] },
          ],
        },
      ],
    })
    const catalog = buildCartCatalog(content)
    assert.deepEqual(
      [...catalog.values()].map((i) => [i.key, i.groupKey, i.name, i.variantLabel, i.unitPrice]),
      [
        ['decants:oud-real#5-ml', 'decants:oud-real', 'Oud Real 5 ml', '5 ml', 125],
        ['decants:oud-real#10-ml', 'decants:oud-real', 'Oud Real 10 ml', '10 ml', 235],
      ]
    )
    const summary = summarizeCart(
      [
        { key: 'decants:oud-real#10-ml', qty: 2 },
        { key: 'decants:oud-real#5-ml', qty: 1 },
      ],
      catalog
    )
    const message = buildOrderMessage(content.business, summary, { name: 'Ana' })
    assert.match(message, /• 2x Oud Real 10 ml - L\. 470\.00\n• 1x Oud Real 5 ml - L\. 125\.00/)
    assert.match(message, /Total estimado: L\. 595\.00/)
  })

  it('rechaza más de 6 tamaños o un tamaño sin nombre', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ label: `${i + 1} ml`, price: 1 }))
    const block = (variants: unknown) => ({
      id: 'decants',
      kind: 'items',
      title: 'D',
      items: [{ name: 'X', variants }],
    })
    assert.equal(landingPageContentSchema.safeParse({ ...shop(), blocks: [block(many)] }).success, false)
    assert.equal(landingPageContentSchema.safeParse({ ...shop(), blocks: [block([{ label: '' }])] }).success, false)
  })

  it('suma, resta, quita y no pasa del stock vivo', () => {
    const catalog = buildCartCatalog(shop(), { [PRODUCT_ID]: { precio: 1800, stockActual: 2 } })
    let lines: CartLine[] = []
    lines = addToCart(lines, 'catalogo:camiseta-negra', catalog)
    lines = addToCart(lines, 'catalogo:camiseta-negra', catalog)
    lines = addToCart(lines, `p:${PRODUCT_ID}`, catalog)
    lines = addToCart(lines, `p:${PRODUCT_ID}`, catalog)
    lines = addToCart(lines, `p:${PRODUCT_ID}`, catalog)
    assert.deepEqual(lines, [
      { key: 'catalogo:camiseta-negra', qty: 2 },
      { key: `p:${PRODUCT_ID}`, qty: 2 },
    ])
    assert.equal(addToCart(lines, 'no-existe', catalog), lines)

    lines = decrementInCart(lines, `p:${PRODUCT_ID}`)
    lines = decrementInCart(lines, `p:${PRODUCT_ID}`)
    assert.deepEqual(lines, [{ key: 'catalogo:camiseta-negra', qty: 2 }])
    assert.deepEqual(removeFromCart(lines, 'catalogo:camiseta-negra'), [])
  })

  it('reconcilia lo guardado con la página actual', () => {
    const catalog = buildCartCatalog(shop(), { [PRODUCT_ID]: { precio: 1800, stockActual: 1 } })
    const lines = reconcileCart(
      [
        { key: 'catalogo:camiseta-negra', qty: 500 },
        { key: 'catalogo:camiseta-negra', qty: 1 },
        { key: 'borrado:ya-no-existe', qty: 3 },
        { key: `p:${PRODUCT_ID}`, qty: 4 },
        { key: 'catalogo:gorra-clasica', qty: 0 },
      ],
      catalog
    )
    assert.deepEqual(lines, [
      { key: 'catalogo:camiseta-negra', qty: CART_MAX_QTY_PER_LINE },
      { key: `p:${PRODUCT_ID}`, qty: 1 },
    ])
  })

  it('el subtotal no arrastra errores de decimales y cuenta lo que no tiene precio', () => {
    const content = landingPageContentSchema.parse({
      ...shop(),
      blocks: [
        {
          id: 'cc',
          kind: 'items',
          title: 'C',
          items: [{ name: 'A', price: 0.1 }, { name: 'B', price: 0.2 }, { name: 'C' }],
        },
      ],
    })
    const catalog = buildCartCatalog(content)
    const summary = summarizeCart(
      [
        { key: 'cc:a', qty: 1 },
        { key: 'cc:b', qty: 1 },
        { key: 'cc:c', qty: 2 },
      ],
      catalog
    )
    assert.equal(summary.subtotal, 0.3)
    assert.equal(summary.itemCount, 4)
    assert.equal(summary.unpricedCount, 1)
  })
})

describe('carrito guardado en el navegador', () => {
  it('separa el carrito por site', () => {
    assert.equal(cartStorageKey('tienda-sol'), 'wyc-cart:tienda-sol')
  })

  it('lee lo que guardó y descarta lo vencido, roto o de otra versión', () => {
    const now = Date.UTC(2026, 11, 5)
    const lines = [{ key: 'catalogo:gorra-clasica', qty: 2 }]
    assert.deepEqual(parseStoredCart(serializeCart(lines, now), now), lines)
    assert.deepEqual(parseStoredCart(serializeCart(lines, now), now + 8 * 24 * 60 * 60 * 1000), [])
    assert.deepEqual(parseStoredCart('{no es json', now), [])
    assert.deepEqual(parseStoredCart(JSON.stringify({ v: 99, savedAt: now, lines }), now), [])
    assert.deepEqual(parseStoredCart(null, now), [])
    assert.deepEqual(
      parseStoredCart(JSON.stringify({ v: 1, savedAt: now, lines: [{ key: 1, qty: 2 }, lines[0]] }), now),
      lines
    )
  })
})

describe('datos de entrega', () => {
  const commerce = shop().commerce

  it('pide nombre, forma de entrega, dirección si es envío y forma de pago', () => {
    const errors = validateCheckout({ name: ' ', delivery: 'envio', address: '' }, commerce)
    assert.deepEqual(Object.keys(errors).sort(), ['address', 'name', 'payment'])
    assert.deepEqual(validateCheckout({ name: 'Ana', delivery: 'recoger', payment: 'efectivo' }, commerce), {})
  })

  it('no exige entrega ni pago si el negocio no los configuró', () => {
    assert.deepEqual(validateCheckout({ name: 'Ana' }, { cart: true, paymentMethods: [], delivery: [] }), {})
  })

  it('rechaza opciones que el negocio no ofrece', () => {
    const errors = validateCheckout(
      { name: 'Ana', delivery: 'recoger', payment: 'tarjeta' },
      { cart: true, paymentMethods: ['efectivo'], delivery: ['recoger'] }
    )
    assert.ok(errors.payment)
  })
})

describe('mensaje de WhatsApp', () => {
  const content = shop()
  const catalog = buildCartCatalog(content)
  const summary = summarizeCart(
    [
      { key: 'catalogo:camiseta-negra', qty: 2 },
      { key: 'catalogo:gorra-clasica', qty: 1 },
    ],
    catalog
  )

  it('arma el pedido con líneas, total y datos de entrega', () => {
    const message = buildOrderMessage(content.business, summary, {
      name: 'Ana  López',
      delivery: 'envio',
      address: 'Col. Centro,\n frente al parque',
      payment: 'transferencia',
    })
    assert.equal(
      message,
      [
        'Hola Tienda Sol, me gustaría hacer este pedido:',
        '',
        '• 2x Camiseta Negra - L. 500.00',
        '• 1x Gorra Clásica - L. 250.00',
        '',
        'Total estimado: L. 750.00',
        'Nombre: Ana López',
        'Entrega: Envío a domicilio - Col. Centro, frente al parque',
        'Pago: Transferencia bancaria',
      ].join('\n')
    )
  })

  it('avisa los productos con precio por confirmar', () => {
    const mixed = summarizeCart(
      [
        { key: 'catalogo:gorra-clasica', qty: 1 },
        { key: 'catalogo:arreglo-especial', qty: 1 },
      ],
      catalog
    )
    const message = buildOrderMessage(content.business, mixed, { name: 'Ana' })
    assert.match(message, /• 1x Arreglo especial - precio a confirmar/)
    assert.match(message, /Total estimado: L\. 250\.00 \(\+ 1 producto por confirmar\)/)

    const onlyUnpriced = summarizeCart([{ key: 'catalogo:arreglo-especial', qty: 1 }], catalog)
    assert.match(buildOrderMessage(content.business, onlyUnpriced, { name: 'Ana' }), /Total: a confirmar/)
  })

  it('codifica el mensaje en el enlace wa.me con el 504', () => {
    const href = orderWhatsappHref(content.business, summary, { name: 'Ana' })
    assert.ok(href?.startsWith('https://wa.me/50499998888?text='))
    const text = decodeURIComponent(href!.split('?text=')[1])
    assert.match(text, /• 2x Camiseta Negra - L\. 500\.00\n/)
  })

  it('no arma enlace sin productos o sin número', () => {
    assert.equal(orderWhatsappHref(content.business, summarizeCart([], catalog), { name: 'Ana' }), null)
    assert.equal(orderWhatsappHref({ ...content.business, whatsapp: undefined, phone: undefined }, summary, { name: 'Ana' }), null)
  })

  it('recorta líneas cuando el enlace quedaría demasiado largo, sin cambiar el total', () => {
    const items = Array.from({ length: 24 }, (_, i) => ({
      name: `Fragancia árabe edición número ${i + 1} ñandú`,
      price: 100,
    }))
    const big = landingPageContentSchema.parse({
      ...content,
      blocks: [{ id: 'mucho', kind: 'items', title: 'Mucho', items }],
    })
    const bigCatalog = buildCartCatalog(big)
    const bigSummary = summarizeCart(
      [...bigCatalog.keys()].map((key) => ({ key, qty: 1 })),
      bigCatalog
    )
    const href = orderWhatsappHref(big.business, bigSummary, { name: 'Ana' })
    assert.ok(href)
    assert.ok(href.length <= CART_MAX_HREF_LENGTH)
    const text = decodeURIComponent(href.split('?text=')[1])
    assert.match(text, /…y \d+ productos más/)
    assert.match(text, /Total estimado: L\. 2,400\.00/)
  })
})

describe('editor: pedidos por WhatsApp', () => {
  it('pide WhatsApp o teléfono para encender el carrito', () => {
    const base = shop()
    const noPhone = { ...base, business: { ...base.business, whatsapp: undefined, phone: undefined } }
    const result = landingPageContentSchema.safeParse(noPhone)
    assert.equal(result.success, false)
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.join('.') === 'commerce.cart')
      assert.match(issue?.message ?? '', /agrega tu WhatsApp/)
    }
    const off = { ...noPhone, commerce: { cart: false } }
    assert.equal(landingPageContentSchema.safeParse(off).success, true)
  })

  it('convierte lo que escribe el dueño en un precio en número', () => {
    assert.equal(parseCartPriceInput('1450'), 1450)
    assert.equal(parseCartPriceInput('1,450'), 1450)
    assert.equal(parseCartPriceInput('L. 1,450.50'), 1450.5)
    assert.equal(parseCartPriceInput('l 99'), 99)
    assert.equal(parseCartPriceInput('  '), undefined)
    assert.equal(parseCartPriceInput('Desde L. 900'), 'Desde L. 900')
    assert.equal(parseCartPriceInput(250), 250)
  })

  it('un precio escrito como texto se marca con un error claro', () => {
    const base = shop()
    const form = {
      ...base,
      _title: 'Tienda Sol',
      blocks: [{ id: 'catalogo', kind: 'items', title: 'C', items: [{ name: 'A', price: 'mil' }] }],
    }
    const result = suiteEditorFormSchema.safeParse(form)
    assert.equal(result.success, false)
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.join('.') === 'blocks.0.items.0.price')
      assert.ok(issue)
      assert.equal(friendlyFieldError(issue.message), 'Escribe solo el número, por ejemplo 1450.')
      assert.equal(friendlyErrorPath('blocks.0.items.0.price'), '#1 · #1 · Precio para el pedido')
    }
  })

  it('el formulario acepta las casillas de pago y entrega como lista', () => {
    const base = shop()
    const parsed = suiteEditorFormSchema.parse({
      ...base,
      _title: 'Tienda Sol',
      commerce: { cart: true, paymentMethods: ['transferencia'], delivery: ['envio'] },
    })
    assert.deepEqual(parsed.commerce, { cart: true, paymentMethods: ['transferencia'], delivery: ['envio'] })
  })
})

describe('conversión de precios escritos a campos del carrito', () => {
  it('lee precio simple, tamaños y agotado', () => {
    assert.deepEqual(cartFieldsFromPriceLabel('L. 1,450'), { price: 1450 })
    assert.deepEqual(cartFieldsFromPriceLabel('L 99.50'), { price: 99.5 })
    assert.deepEqual(cartFieldsFromPriceLabel('5 ml L. 125 · 10 ml L. 235'), {
      variants: [
        { label: '5 ml', price: 125 },
        { label: '10 ml', price: 235 },
      ],
    })
    assert.deepEqual(cartFieldsFromPriceLabel('5 ml L. 690 · 10 ml L. 1,350'), {
      variants: [
        { label: '5 ml', price: 690 },
        { label: '10 ml', price: 1350 },
      ],
    })
    assert.deepEqual(cartFieldsFromPriceLabel('5 ml L. 415'), { variants: [{ label: '5 ml', price: 415 }] })
    assert.deepEqual(cartFieldsFromPriceLabel('Agotado'), { soldOut: true })
  })

  it('deja en paz lo que no es un precio claro', () => {
    assert.equal(cartFieldsFromPriceLabel('Desde L. 900'), null)
    assert.equal(cartFieldsFromPriceLabel('A convenir'), null)
    assert.equal(cartFieldsFromPriceLabel('5 ml L. 125 · pregunta por 30 ml'), null)
    assert.equal(cartFieldsFromPriceLabel(undefined), null)
  })

  it('no pisa lo que el dueño ya puso ni los productos del inventario', () => {
    const content = landingPageContentSchema.parse({
      ...shop(),
      blocks: [
        {
          id: 'decants',
          kind: 'items',
          title: 'Decants',
          items: [
            { name: 'A', priceLabel: '5 ml L. 125 · 10 ml L. 235' },
            { name: 'B', priceLabel: 'L. 300', price: 280 },
            { name: 'C', priceLabel: 'L. 300', inventoryProductId: PRODUCT_ID },
            { name: 'D', priceLabel: 'Agotado' },
            { name: 'E', priceLabel: 'Desde L. 900' },
          ],
        },
      ],
    })
    const result = backfillCartFields(content)
    assert.deepEqual(result.changes.map((c) => c.name), ['A', 'D'])
    assert.deepEqual(result.skipped.map((c) => c.name), ['E'])
    const block = result.content.blocks[0]
    assert.ok(block.kind === 'items')
    assert.equal(block.items[1].price, 280)
    assert.equal(block.items[2].price, undefined)
    assert.equal(block.items[3].soldOut, true)
    assert.equal(landingPageContentSchema.safeParse(result.content).success, true)
  })
})
