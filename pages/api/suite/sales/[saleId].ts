/**
 * Void one sale: it stays in the history as voided and its ml go back to the bottle.
 */

import type { NextApiRequest, NextApiResponse } from 'next'
import { logger } from '../../../../lib/logger'
import { salesErrorMessage, toSaleView, type SaleRow } from '../../../../lib/landings/sales'
import { requireSuiteApi } from '../../../../lib/suite/tenant'

const SALE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const ctx = await requireSuiteApi(req, res, { module: 'inventario' })
  if (!ctx) return

  const raw = Array.isArray(req.query.saleId) ? req.query.saleId[0] : req.query.saleId
  if (!raw || !SALE_ID_RE.test(raw)) return res.status(400).json({ error: 'Identificador inválido' })

  if (req.method !== 'DELETE') {
    res.setHeader('Allow', 'DELETE')
    return res.status(405).json({ error: 'Método no permitido' })
  }

  const { data, error } = await ctx.supabase.rpc('sales_void', { p_sale_id: raw })
  if (error) {
    const mapped = salesErrorMessage(error.message ?? '', error.details)
    if (mapped.status === 500) logger.error('Error anulando venta', { saleId: raw, error: error.message })
    return res.status(mapped.status).json({ error: mapped.error })
  }
  const row = (Array.isArray(data) ? data[0] : data) as SaleRow | null
  return res.status(200).json({ sale: row ? toSaleView(row) : null })
}
