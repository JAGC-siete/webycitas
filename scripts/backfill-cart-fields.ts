/**
 * Reads a site's price texts and fills the cart fields (price, sizes, sold out).
 * Dry run by default: prints what would change and writes nothing.
 *   npm run backfill:cart -- --slug <slug>            # preview
 *   npm run backfill:cart -- --slug <slug> --apply    # writes the draft (content_json) only
 * The public page does not change until the site is published from the editor.
 */
import { backfillCartFields } from '../lib/landings/cart-backfill'
import { SITES_TABLE } from '../lib/landings/db'
import { landingPageContentSchema } from '../lib/landings/page-schema'
import { createAdminClient } from '../lib/supabase/admin'

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function describe(fields: ReturnType<typeof backfillCartFields>['changes'][number]['fields']): string {
  if (fields.soldOut) return 'agotado'
  if (fields.variants) return fields.variants.map((v) => `${v.label} = ${v.price}`).join(', ')
  return `precio = ${fields.price}`
}

async function main() {
  const slug = argValue('--slug')?.trim()
  const apply = process.argv.includes('--apply')
  if (!slug) throw new Error('Usa --slug <slug>')

  const admin = createAdminClient()
  const { data, error } = await admin.from(SITES_TABLE).select('id, slug, content_json').eq('slug', slug).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error(`No existe el site ${slug}`)

  const current = landingPageContentSchema.safeParse(data.content_json)
  if (!current.success) throw new Error('El borrador actual no pasa el esquema; revísalo en el editor primero.')

  const result = backfillCartFields(current.data)
  for (const change of result.changes) {
    console.log(`[${change.blockId}] ${change.name}: "${change.priceLabel}" → ${describe(change.fields)}`)
  }
  for (const skip of result.skipped) {
    console.log(`[${skip.blockId}] ${skip.name}: "${skip.priceLabel}" → sin cambio (no se pudo leer)`)
  }
  console.log(`\n${result.changes.length} productos con cambios, ${result.skipped.length} sin leer.`)

  const next = landingPageContentSchema.safeParse(result.content)
  if (!next.success) throw new Error(`El resultado no pasa el esquema: ${next.error.issues[0]?.message}`)

  if (!apply) {
    console.log('Vista previa: no se escribió nada. Agrega --apply para guardar el borrador.')
    return
  }
  if (result.changes.length === 0) {
    console.log('Nada que guardar.')
    return
  }
  const { error: updateError } = await admin
    .from(SITES_TABLE)
    .update({ content_json: next.data })
    .eq('id', data.id)
  if (updateError) throw new Error(updateError.message)
  console.log('Borrador guardado. Publica el sitio desde el editor para que se vea.')
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
