import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  bottleCostPreview,
  decantCost,
  parseAmountInput,
  decantCostBreakdown,
  formatDecantPrices,
  formatLempiras,
  margin,
  normalizeDecantPrices,
  offerPriceText,
  offerSoldOut,
  stockLabel,
  toInventoryProductView,
  withoutSoldOutItems,
  type InventoryProductView,
} from '../lib/landings/inventory'
import {
  basePriceFrom,
  costPerMlFrom,
  createInventoryProductSchema,
  movementDelta,
  toSalesRpcLines,
  updateInventoryProductSchema,
} from '../lib/landings/inventory-schema'
import { buildSaleLines, emptySaleDraft, FRASCO_OPTION, suggestedPrice } from '../lib/landings/sales-draft'
import { dayTotals, salesErrorMessage, toSaleView, type SaleRow } from '../lib/landings/sales'
import { templateContentFor } from '../lib/landings/templates'

const aventus: InventoryProductView = toInventoryProductView({
  id: '11111111-1111-4111-8111-111111111111',
  nombre: 'Creed Aventus',
  sku: 'CREED-AV',
  precio: '325',
  stock_actual: 45,
  stock_minimo: 10,
  unit: 'ml',
  bottle_ml: 100,
  cost_per_ml: '30.0000',
  decant_prices: { '10': 640, '5': '325', '0': 1, x: 9 },
})

describe('inventario en mililitros', () => {
  it('lee el producto en ml y limpia los tamaños inválidos', () => {
    assert.equal(aventus.unit, 'ml')
    assert.equal(aventus.costPerMl, 30)
    assert.deepEqual(aventus.decantPrices, { '5': 325, '10': 640 })
    assert.deepEqual(normalizeDecantPrices([1, 2]), {})
    assert.equal(stockLabel(aventus), '45 ml')
  })

  it('escribe los precios como en el catálogo', () => {
    assert.equal(formatDecantPrices({ '10': 1350, '5': 690 }), '5 ml L. 690 · 10 ml L. 1,350')
    assert.equal(formatLempiras(99.5), 'L. 99.50')
    assert.equal(offerPriceText(aventus), '5 ml L. 325 · 10 ml L. 640')
    assert.equal(offerPriceText({ precio: 150, stockActual: 3 }), 'L. 150.00')
  })

  it('calcula el costo y la ganancia de un decant (frasco + atomizador)', () => {
    const cost = decantCost(5, aventus.costPerMl, 15)
    assert.equal(cost, 165)
    assert.deepEqual(margin(325, cost), { amount: 160, percent: 49 })
    assert.equal(decantCost(5, null, 15), null)
    assert.equal(margin(325, null), null)
  })

  it('un perfume se agota cuando no alcanza para su decant más chico', () => {
    assert.equal(offerSoldOut({ ...aventus, stockActual: 5 }), false)
    assert.equal(offerSoldOut({ ...aventus, stockActual: 4 }), true)
    assert.equal(offerSoldOut({ precio: 1, stockActual: 0 }), true)
    assert.equal(offerSoldOut({ precio: 1, stockActual: 1 }), false)
  })

  it('oculta los agotados de la página y quita las secciones que quedan vacías', () => {
    const content = templateContentFor('perfumeria')
    const itemsBlocks = content.blocks.filter((block) => block.kind === 'items')
    const first = itemsBlocks[0]
    assert.ok(first && first.kind === 'items')
    const linked = {
      ...content,
      blocks: content.blocks.map((block) =>
        block.id === first.id && block.kind === 'items'
          ? { ...block, items: block.items.map((item) => ({ ...item, inventoryProductId: aventus.id })) }
          : block
      ),
    }
    const hidden = withoutSoldOutItems(linked, { [aventus.id]: { ...aventus, stockActual: 0 } })
    assert.equal(hidden.blocks.some((block) => block.id === first.id), false)
    const visible = withoutSoldOutItems(linked, { [aventus.id]: aventus })
    assert.equal(visible.blocks.some((block) => block.id === first.id), true)
  })

  it('mover ml avisa en ml', () => {
    assert.deepEqual(movementDelta('out', '50', 45, 'ml'), { delta: null, error: 'Solo te quedan 45 ml.' })
    assert.deepEqual(movementDelta('in', '100', 45, 'ml'), { delta: 100, error: null })
  })
})

describe('alta y edición de perfumes en ml', () => {
  const base = { nombre: 'Creed Aventus', sku: 'CREED-AV', stockMinimo: 10 }

  it('pide frasco y al menos un precio de decant', () => {
    const missing = createInventoryProductSchema.safeParse({ ...base, unit: 'ml' })
    assert.equal(missing.success, false)
    const ok = createInventoryProductSchema.safeParse({
      ...base,
      unit: 'ml',
      bottleMl: 100,
      bottleCost: 3000,
      decantPrices: { '5': 325, '10': 640 },
    })
    assert.equal(ok.success, true)
  })

  it('un producto por unidad sigue pidiendo su precio', () => {
    assert.equal(createInventoryProductSchema.safeParse(base).success, false)
    assert.equal(createInventoryProductSchema.safeParse({ ...base, precio: 150 }).success, true)
  })

  it('al pasar a ml en una edición también exige frasco y precios', () => {
    assert.equal(updateInventoryProductSchema.safeParse({ unit: 'ml' }).success, false)
    assert.equal(updateInventoryProductSchema.safeParse({ nombre: 'Otro nombre' }).success, true)
  })

  it('guarda el costo por ml y usa el decant más barato como precio base', () => {
    assert.equal(costPerMlFrom(3000, 100), 30)
    assert.equal(costPerMlFrom(1000, 3), 333.3333)
    assert.equal(costPerMlFrom(null, 100), null)
    assert.equal(basePriceFrom({ '5': 325, '10': 640 }), 325)
    assert.equal(basePriceFrom({}), 0)
  })
})

describe('ventas del día', () => {
  const draft = (patch: Partial<ReturnType<typeof emptySaleDraft>>) => ({ ...emptySaleDraft('k'), ...patch })

  it('arma las líneas para el API', () => {
    const built = buildSaleLines(
      [
        draft({ productId: aventus.id, ml: 5, quantity: '2', unitPrice: '325' }),
        draft({ productId: FRASCO_OPTION, itemName: 'Creed Aventus 100 ml', unitPrice: '9500', unitCost: '', paymentMethod: 'transferencia' }),
      ],
      [aventus]
    )
    assert.equal(built.error, null)
    assert.deepEqual(toSalesRpcLines(built.lines ?? []), [
      { kind: 'decant', quantity: 2, unit_price: 325, payment_method: 'efectivo', note: null, product_id: aventus.id, ml: 5 },
      { kind: 'frasco', quantity: 1, unit_price: 9500, payment_method: 'transferencia', note: null, item_name: 'Creed Aventus 100 ml', unit_cost: null },
    ])
  })

  it('dice qué venta está mal y por qué', () => {
    assert.equal(buildSaleLines([draft({ productId: aventus.id, ml: null, unitPrice: '1' })], [aventus]).error, 'Venta 1: elige el tamaño del decant.')
    assert.equal(buildSaleLines([draft({ productId: aventus.id, ml: 5, quantity: '0', unitPrice: '1' })], [aventus]).error, 'Venta 1: la cantidad va de 1 a 999.')
    assert.equal(buildSaleLines([draft({ productId: '' , unitPrice: '1' })], [aventus]).error, 'Venta 1: elige un perfume.')
    assert.equal(buildSaleLines([draft({ productId: FRASCO_OPTION, unitPrice: '1' })], [aventus]).error, 'Venta 1: escribe qué frasco vendiste.')
  })

  it('sugiere el precio del tamaño elegido', () => {
    assert.equal(suggestedPrice(aventus, 10), '640')
    assert.equal(suggestedPrice(aventus, 3), '')
  })

  it('suma el día sin contar las anuladas y separa efectivo y transferencia', () => {
    const row = (patch: Partial<SaleRow>): SaleRow => ({
      id: 'x', product_id: aventus.id, kind: 'decant', item_name: 'Creed Aventus', ml: 5, quantity: 2,
      unit_price: '325', unit_cost: '165', payment_method: 'efectivo', sold_on: '2026-11-30', note: null,
      voided_at: null, created_at: '2026-11-30T20:00:00Z', ...patch,
    })
    const totals = dayTotals([
      toSaleView(row({})),
      toSaleView(row({ payment_method: 'transferencia', unit_cost: null })),
      toSaleView(row({ voided_at: '2026-11-30T21:00:00Z' })),
    ])
    assert.deepEqual(totals, { total: 1300, efectivo: 650, transferencia: 650, profit: 320, withoutCost: 1, count: 2 })
  })

  it('traduce los errores de la base a palabras del dueño', () => {
    assert.match(salesErrorMessage('stock_negative', 'Creed Aventus').error, /No alcanza lo que queda de Creed Aventus/)
    assert.equal(salesErrorMessage('stock_negative').status, 409)
    assert.equal(salesErrorMessage('sold_on_out_of_range').status, 400)
    assert.equal(salesErrorMessage('algo raro').error, 'No se pudo guardar. Intenta de nuevo.')
  })
})

describe('costo de un decant explicado', () => {
  it('separa perfume y atomizador y suma lo mismo que el margen', () => {
    // Ville's test product: L. 3,000 for 100 ml, atomizers L. 15 (5 ml) and L. 20 (10 ml).
    assert.deepEqual(decantCostBreakdown(5, 30, 15), { perfume: 150, atomizer: 15, total: 165 })
    assert.deepEqual(decantCostBreakdown(10, 30, 20), { perfume: 300, atomizer: 20, total: 320 })
    assert.equal(decantCostBreakdown(10, 30, 20)?.total, decantCost(10, 30, 20))
    assert.deepEqual(decantCostBreakdown(5, 1.2345, 0), { perfume: 6.17, atomizer: 0, total: 6.17 })
    assert.equal(decantCostBreakdown(5, null, 15), null)
  })

  it('muestra en vivo el costo por ml mientras el dueño escribe', () => {
    const preview = bottleCostPreview('100', '3000')
    assert.equal(preview?.costPerMl, 30)
    assert.equal(preview?.perfumeFor(5), 150)
    assert.equal(bottleCostPreview('100', '3,000')?.costPerMl, 30)
    assert.equal(bottleCostPreview('100', '2999.50')?.costPerMl, 30)
    assert.equal(bottleCostPreview('', '3000'), null)
    assert.equal(bottleCostPreview('100', ''), null)
    assert.equal(bottleCostPreview('100', 'mil'), null)
    assert.equal(bottleCostPreview('100', '-5'), null)
  })
})

describe('montos como los escribe el dueño', () => {
  it('lee la coma como separador de miles, no como decimal', () => {
    assert.equal(parseAmountInput('3,000'), 3000)
    assert.equal(parseAmountInput('1,250,000.50'), 1250000.5)
    assert.equal(parseAmountInput('L. 1,450'), 1450)
    assert.equal(parseAmountInput(' 3000.5 '), 3000.5)
    assert.equal(parseAmountInput('0'), 0)
  })

  it('rechaza lo que no se puede leer sin adivinar', () => {
    for (const raw of ['', '3,5', '30,00', '3.000,50', '-5', 'mil', '1.234', '12,34,567']) {
      assert.equal(parseAmountInput(raw), null, raw)
    }
  })
})
