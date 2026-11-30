/**
 * Inventory settings of the owner's site: atomizer cost per decant size and whether
 * sold-out products hide from the public page.
 */

import type { NextApiRequest, NextApiResponse } from 'next'
import { logger } from '../../../../lib/logger'
import { inventorySettingsSchema } from '../../../../lib/landings/inventory-schema'
import { normalizeDecantPrices } from '../../../../lib/landings/inventory'
import { INVENTORY_SETTINGS_TABLE } from '../../../../lib/landings/inventory-server'
import { requireSuiteApi } from '../../../../lib/suite/tenant'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const ctx = await requireSuiteApi(req, res, { module: 'inventario' })
  if (!ctx) return
  if (!ctx.tenant.site) return res.status(400).json({ error: 'Sin sitio' })
  const siteId = ctx.tenant.site.id

  try {
    if (req.method === 'GET') {
      const { data, error } = await ctx.supabase
        .from(INVENTORY_SETTINGS_TABLE)
        .select('packaging_cost, hide_sold_out')
        .eq('site_id', siteId)
        .maybeSingle()
      if (error) {
        logger.error('Error leyendo ajustes de inventario', { siteId, error: error.message })
        return res.status(500).json({ error: 'No se pudieron cargar los ajustes' })
      }
      const row = data as { packaging_cost?: unknown; hide_sold_out?: boolean } | null
      return res.status(200).json({
        settings: {
          packagingCost: normalizeDecantPrices(row?.packaging_cost),
          hideSoldOut: row?.hide_sold_out ?? false,
        },
      })
    }

    if (req.method === 'PUT') {
      const parsed = inventorySettingsSchema.safeParse(req.body)
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' })
      }
      const { error } = await ctx.supabase.from(INVENTORY_SETTINGS_TABLE).upsert(
        {
          site_id: siteId,
          packaging_cost: parsed.data.packagingCost,
          hide_sold_out: parsed.data.hideSoldOut,
        },
        { onConflict: 'site_id' }
      )
      if (error) {
        logger.error('Error guardando ajustes de inventario', { siteId, error: error.message })
        return res.status(500).json({ error: 'No se pudieron guardar los ajustes' })
      }
      return res.status(200).json({ settings: parsed.data })
    }

    res.setHeader('Allow', 'GET, PUT')
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (err: unknown) {
    logger.error('Ajustes de inventario fallaron', { siteId, error: err instanceof Error ? err.message : 'unknown' })
    return res.status(500).json({ error: 'No se pudieron guardar los ajustes' })
  }
}
