/**
 * Sales of the owner's shop: list a day, or record several lines at once.
 */

import type { NextApiRequest, NextApiResponse } from 'next'
import { logger } from '../../../../lib/logger'
import { recordSalesSchema, toSalesRpcLines } from '../../../../lib/landings/inventory-schema'
import { SALE_COLUMNS, SALES_TABLE, salesErrorMessage, toSaleView, type SaleRow } from '../../../../lib/landings/sales'
import { hondurasTodayDate } from '../../../../lib/suite/schemas'
import { requireSuiteApi } from '../../../../lib/suite/tenant'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const ctx = await requireSuiteApi(req, res, { module: 'inventario' })
  if (!ctx) return
  if (!ctx.tenant.site) return res.status(400).json({ error: 'Sin sitio' })
  const siteId = ctx.tenant.site.id

  try {
    if (req.method === 'GET') {
      const raw = Array.isArray(req.query.date) ? req.query.date[0] : req.query.date
      const day = raw && DATE_RE.test(raw) ? raw : hondurasTodayDate()
      const { data, error } = await ctx.supabase
        .from(SALES_TABLE)
        .select(SALE_COLUMNS)
        .eq('site_id', siteId)
        .eq('sold_on', day)
        .order('created_at', { ascending: false })
      if (error) {
        logger.error('Error listando ventas', { siteId, error: error.message })
        return res.status(500).json({ error: 'No se pudieron cargar las ventas' })
      }
      return res.status(200).json({ date: day, sales: ((data ?? []) as SaleRow[]).map(toSaleView) })
    }

    if (req.method === 'POST') {
      const parsed = recordSalesSchema.safeParse(req.body)
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Revisa las ventas.' })
      }
      const { data, error } = await ctx.supabase.rpc('sales_record_batch', {
        p_sold_on: parsed.data.soldOn,
        p_lines: toSalesRpcLines(parsed.data.lines),
      })
      if (error) {
        const mapped = salesErrorMessage(error.message ?? '', error.details)
        if (mapped.status === 500) logger.error('Error registrando ventas', { siteId, error: error.message })
        return res.status(mapped.status).json({ error: mapped.error })
      }
      return res.status(201).json({ recorded: typeof data === 'number' ? data : parsed.data.lines.length })
    }

    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (err: unknown) {
    logger.error('Ventas fallaron', { siteId, error: err instanceof Error ? err.message : 'unknown' })
    return res.status(500).json({ error: 'No se pudo guardar. Intenta de nuevo.' })
  }
}
