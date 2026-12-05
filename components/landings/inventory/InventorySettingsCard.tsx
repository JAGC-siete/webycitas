/**
 * Shop-wide inventory settings: atomizer cost per decant size (for margins) and whether
 * sold-out products hide from the public page.
 */

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '../../ui/button'
import { Card, CardContent } from '../../ui/card'
import { Input } from '../../ui/input'
import { parseAmountInput } from '../../../lib/landings/inventory'
import type { InventorySettingsView } from '../../../lib/suite/inventory-api'
import { FORM_DECANT_SIZES } from './InventoryPanel'

export function InventorySettingsCard({
  settings,
  onSave,
}: {
  settings: InventorySettingsView
  onSave: (next: InventorySettingsView) => Promise<void>
}) {
  const [costs, setCosts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      FORM_DECANT_SIZES.map((ml) => [String(ml), settings.packagingCost[String(ml)]?.toString() ?? ''])
    )
  )
  const [hideSoldOut, setHideSoldOut] = useState(settings.hideSoldOut)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  async function submit() {
    const packagingCost: Record<string, number> = {}
    for (const [ml, raw] of Object.entries(costs)) {
      if (raw.trim() === '') continue
      const value = parseAmountInput(raw)
      if (value === null) {
        setMessage({ tone: 'error', text: `Revisa el costo del atomizador de ${ml} ml.` })
        return
      }
      packagingCost[ml] = value
    }
    setSaving(true)
    setMessage(null)
    try {
      await onSave({ packagingCost, hideSoldOut })
      setMessage({ tone: 'ok', text: 'Ajustes guardados.' })
    } catch (err: unknown) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'No se pudieron guardar los ajustes' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card variant="liquid">
      <CardContent className="space-y-4 p-4">
        <div>
          <h2 className="text-base font-semibold">Ajustes</h2>
          <p className="text-sm text-white/60">
            Lo que te cuesta cada atomizador vacío, igual para todos tus perfumes. Se suma al costo de cada decant
            para calcular tu ganancia.
          </p>
          <p className="mt-1 text-sm text-white/60">
            El costo de cada perfume va en su producto: toca «Editar» en ese perfume y llena «Costo del frasco».
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          {FORM_DECANT_SIZES.map((ml) => (
            <label key={ml} className="block text-sm text-white/80">
              Atomizador {ml} ml (L.)
              <Input
                value={costs[String(ml)]}
                onChange={(event) => setCosts((current) => ({ ...current, [String(ml)]: event.target.value }))}
                inputMode="decimal"
                placeholder="0"
                className="input-glass mt-1 h-auto shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
              />
            </label>
          ))}
        </div>
        <label className="flex items-start gap-3 text-sm text-white/80">
          <input
            type="checkbox"
            checked={hideSoldOut}
            onChange={(event) => setHideSoldOut(event.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            Ocultar de mi página lo que se agote
            <span className="block text-xs text-white/55">
              Si lo dejas sin marcar, el producto sigue visible con la etiqueta «Agotado».
            </span>
          </span>
        </label>
        {message ? (
          <p className={message.tone === 'ok' ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>{message.text}</p>
        ) : null}
        <Button type="button" onClick={() => void submit()} disabled={saving}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Guardar ajustes
        </Button>
      </CardContent>
    </Card>
  )
}
