/**
 * Contrato del JSON que se guarda en sites.content_json / published_content_json.
 * El motor de render interpreta este árbol de bloques; nunca se persiste HTML crudo.
 */

import { z } from 'zod'

export const LANDING_SCHEMA_VERSION = 1

export const LANDING_TEMPLATE_KEYS = [
  'papeleria',
  'barberia',
  'salon_belleza',
  'spa',
  'comercial',
  'ferreteria',
  'mercadito',
  'supermercado',
  'clinica',
  'perfumeria',
] as const
export type LandingTemplateKey = (typeof LANDING_TEMPLATE_KEYS)[number]

export const LANDING_PAGE_STATUSES = ['draft', 'published', 'archived'] as const
export type LandingPageStatus = (typeof LANDING_PAGE_STATUSES)[number]

export const LANDING_BLOCK_KINDS = [
  'hero',
  'items',
  'gallery',
  'text',
  'hours',
  'testimonials',
  'faq',
  'leadForm',
  'contact',
  'cta',
  'visit',
  'benefits',
  'areas',
  'team',
] as const
export type LandingBlockKind = (typeof LANDING_BLOCK_KINDS)[number]

export const LANDING_CTA_ACTIONS = ['lead-form', 'whatsapp', 'call', 'maps', 'link'] as const
export type LandingCtaAction = (typeof LANDING_CTA_ACTIONS)[number]

export const MAX_BLOCKS_PER_PAGE = 24
export const MAX_ITEMS_PER_BLOCK = 24
export const MAX_VARIANTS_PER_ITEM = 6

/** Slugs que el shell de marketing/SEO ya usa o reserva para rutas propias. */
export const RESERVED_LANDING_SLUGS: readonly string[] = [
  'admin',
  'api',
  'app',
  'auth',
  'blog',
  'contacto',
  'demo',
  'demo-local',
  'webycitas',
  'health',
  'landing',
  'legal',
  'login',
  'mercado',
  'mercadosanpablosigua',
  'mercadosanpablosiguav2',
  'new',
  'precios',
  'privacidad',
  'public',
  'recursos',
  'sitemap',
  'terminos',
  'tools',
]

const shortText = (max: number) => z.string().trim().min(1).max(max)

/**
 * El editor manda "" al quitar un enlace. Eso equivale a no tener valor.
 * preprocess + optional deja la clave opcional en el tipo de salida.
 */
const blankOr = <T extends z.ZodType<string>>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema.optional()
  )

/** Ítem de lista enlazado a products. Vacío = sin inventario vivo. */
export const optionalInventoryProductIdSchema = blankOr(z.string().uuid())

/** Mismo tope que public.products.precio. Vacío = sin precio sumable. */
export const optionalPriceSchema = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  z.number().finite().min(0, 'El precio no puede ser negativo.').max(99_999_999).optional()
)

/** Acepta URL https absoluta, ruta interna (/img/foo.webp) o ancla de la misma página (#horarios). */
export const landingUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) =>
      /^#[a-z0-9]+(-[a-z0-9]+)*$/.test(value) ||
      (value.startsWith('/') && !value.startsWith('//')) ||
      (value.startsWith('https://') && z.string().url().safeParse(value).success),
    { message: 'Usa una URL https, una ruta interna que empiece con / o una ancla #seccion.' }
  )

export const landingHexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Usa un color hex de 6 dígitos (#1f2937).')

export const landingSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'El slug necesita al menos 3 caracteres.')
  .max(63, 'El slug no puede pasar de 63 caracteres.')
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Solo minúsculas, números y guiones simples.')
  .refine((value) => !RESERVED_LANDING_SLUGS.includes(value), {
    message: 'Ese slug está reservado por el sitio. Elige otro.',
  })

export const landingEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), { message: 'Correo no válido.' })

export const landingPhoneSchema = z
  .string()
  .trim()
  .min(8)
  .max(30)
  .refine((value) => (value.match(/\d/g) || []).length >= 7, {
    message: 'Incluye un número real de teléfono o WhatsApp.',
  })

export const landingCtaSchema = z
  .object({
    label: shortText(40),
    action: z.enum(LANDING_CTA_ACTIONS),
    href: landingUrlSchema.optional(),
    /** Prefill de WhatsApp. Se ignora en el resto de acciones. */
    message: z.string().trim().max(160).optional(),
  })
  .refine((cta) => cta.action !== 'link' || Boolean(cta.href), {
    message: 'Un CTA de tipo link necesita href.',
    path: ['href'],
  })

const blockBase = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'El id del bloque usa minúsculas y guiones.'),
  visible: z.boolean().default(true),
})

export const heroBlockSchema = blockBase.extend({
  kind: z.literal('hero'),
  /** `visit` = recinto retail. `booking` = cita de servicios (salud/belleza). `boutique` = vitrina de perfumería. */
  layout: z.enum(['classic', 'visit', 'booking', 'boutique']).optional(),
  badge: z.string().trim().max(60).optional(),
  headline: shortText(120),
  subheadline: z.string().trim().max(320).optional(),
  imageUrl: landingUrlSchema.optional(),
  searchPlaceholder: z.string().trim().max(80).optional(),
  searchHint: z.string().trim().max(160).optional(),
  searchSubmitLabel: z.string().trim().max(40).optional(),
  primaryCta: landingCtaSchema,
  secondaryCta: landingCtaSchema.optional(),
})

export const itemsBlockSchema = blockBase.extend({
  kind: z.literal('items'),
  title: shortText(90),
  subtitle: z.string().trim().max(240).optional(),
  /** `carousel` solo lo interpreta la vitrina boutique; el render genérico lo pinta como lista. */
  layout: z.enum(['list', 'grid', 'carousel']).default('grid'),
  items: z
    .array(
      z.object({
        name: shortText(80),
        /** Para qué sirve / cómo se siente. No solo "60 min". */
        detail: z.string().trim().max(240).optional(),
        /** Agrupa el menú ("Cabello", "Uñas"). El renderer junta por esta etiqueta. */
        category: z.string().trim().max(40).optional(),
        /** Etiqueta libre ("L. 150", "Desde L. 1,250", "A convenir"): el dueño escribe su realidad. */
        priceLabel: z.string().trim().max(40).optional(),
        /** Precio en lempiras para sumar el carrito. priceLabel es texto y no se suma. */
        price: optionalPriceSchema,
        /** Sizes the cart can pick from ("5 ml", "10 ml"). With sizes, `price` is ignored. */
        variants: z
          .array(z.object({ label: shortText(30), price: optionalPriceSchema }))
          .max(MAX_VARIANTS_PER_ITEM)
          .optional(),
        /** Marked by hand when the product is not linked to inventory. */
        soldOut: z.boolean().optional(),
        imageUrl: landingUrlSchema.optional(),
        /** Enlace a public.products. Con módulo inventory, /p lee precio y stock vivos. */
        inventoryProductId: optionalInventoryProductIdSchema,
      })
    )
    .min(1)
    .max(MAX_ITEMS_PER_BLOCK),
})

export const galleryBlockSchema = blockBase.extend({
  kind: z.literal('gallery'),
  title: z.string().trim().max(90).optional(),
  images: z
    .array(z.object({ url: landingUrlSchema, alt: shortText(120) }))
    .min(1)
    .max(12),
})

export const textBlockSchema = blockBase.extend({
  kind: z.literal('text'),
  title: z.string().trim().max(90).optional(),
  body: shortText(1200),
})

export const hoursBlockSchema = blockBase.extend({
  kind: z.literal('hours'),
  title: shortText(90),
  rows: z
    .array(z.object({ label: shortText(40), value: shortText(60) }))
    .min(1)
    .max(8),
  note: z.string().trim().max(160).optional(),
})

export const testimonialsBlockSchema = blockBase.extend({
  kind: z.literal('testimonials'),
  title: shortText(90),
  items: z
    .array(
      z.object({
        author: shortText(60),
        role: z.string().trim().max(60).optional(),
        quote: shortText(320),
      })
    )
    .min(1)
    .max(9),
})

export const faqBlockSchema = blockBase.extend({
  kind: z.literal('faq'),
  title: shortText(90),
  items: z
    .array(z.object({ question: shortText(140), answer: shortText(600) }))
    .min(1)
    .max(12),
})

export const leadFormBlockSchema = blockBase.extend({
  kind: z.literal('leadForm'),
  title: shortText(90),
  subtitle: z.string().trim().max(240).optional(),
  submitLabel: shortText(40),
  consentText: shortText(320),
  /** `booking` = 3 pasos (servicio → horario → datos). El motor de citas real vive fuera de este JSON. */
  layout: z.enum(['plain', 'booking']).optional(),
  slotHints: z.array(shortText(40)).max(8).optional(),
  fields: z
    .object({
      phone: z.boolean().default(true),
      message: z.boolean().default(true),
    })
    .default({ phone: true, message: true }),
  successTitle: shortText(90),
  successBody: shortText(320),
})

export const contactBlockSchema = blockBase.extend({
  kind: z.literal('contact'),
  title: shortText(90),
  note: z.string().trim().max(240).optional(),
  showWhatsapp: z.boolean().default(true),
  showPhone: z.boolean().default(true),
  showEmail: z.boolean().default(true),
  showAddress: z.boolean().default(true),
  showMap: z.boolean().default(true),
})

export const ctaBlockSchema = blockBase.extend({
  kind: z.literal('cta'),
  headline: shortText(120),
  subheadline: z.string().trim().max(240).optional(),
  /** Banner con foto (producto destacado en boutique). El render genérico la ignora. */
  imageUrl: landingUrlSchema.optional(),
  primaryCta: landingCtaSchema,
})

export const visitBlockSchema = blockBase.extend({
  kind: z.literal('visit'),
  title: shortText(90),
  body: shortText(1200),
  geoLabel: z.string().trim().max(80).optional(),
  mapsCtaLabel: shortText(40),
  hoursCtaLabel: shortText(40),
  mapPlaceholder: z.string().trim().max(80).optional(),
})

export const benefitsBlockSchema = blockBase.extend({
  kind: z.literal('benefits'),
  title: shortText(90),
  items: z
    .array(
      z.object({
        mark: shortText(8),
        title: shortText(80),
        body: shortText(240),
      })
    )
    .min(1)
    .max(MAX_ITEMS_PER_BLOCK),
})

export const teamBlockSchema = blockBase.extend({
  kind: z.literal('team'),
  title: shortText(90),
  subtitle: z.string().trim().max(240).optional(),
  items: z
    .array(
      z.object({
        name: shortText(80),
        role: shortText(80),
        bio: z.string().trim().max(240).optional(),
        imageUrl: landingUrlSchema.optional(),
      })
    )
    .min(1)
    .max(MAX_ITEMS_PER_BLOCK),
})

export const areasBlockSchema = blockBase.extend({
  kind: z.literal('areas'),
  title: shortText(90),
  subtitle: z.string().trim().max(240).optional(),
  emptyMessage: z.string().trim().max(200).optional(),
  items: z
    .array(
      z.object({
        id: z
          .string()
          .trim()
          .min(2)
          .max(40)
          .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'El id del área usa minúsculas y guiones.'),
        title: shortText(80),
        aisle: shortText(80),
        description: shortText(320),
        imageUrl: landingUrlSchema.optional(),
        imageAlt: z.string().trim().max(120).optional(),
        ctaLabel: shortText(40),
        hintLabel: z.string().trim().max(120).optional(),
        needles: z.array(z.string().trim().min(2).max(40)).max(16).default([]),
      })
    )
    .min(1)
    .max(MAX_ITEMS_PER_BLOCK),
})

export const landingBlockSchema = z.discriminatedUnion('kind', [
  heroBlockSchema,
  itemsBlockSchema,
  galleryBlockSchema,
  textBlockSchema,
  hoursBlockSchema,
  testimonialsBlockSchema,
  faqBlockSchema,
  leadFormBlockSchema,
  contactBlockSchema,
  ctaBlockSchema,
  visitBlockSchema,
  benefitsBlockSchema,
  areasBlockSchema,
  teamBlockSchema,
])

export const landingMetaSchema = z.object({
  seoTitle: shortText(70),
  seoDescription: shortText(180),
  keywords: z.string().trim().max(240).optional(),
  ogImageUrl: landingUrlSchema.optional(),
  /** Square icon for the browser tab (favicon) and home screen. */
  iconUrl: landingUrlSchema.optional(),
  noindex: z.boolean().default(false),
})

export const landingThemeSchema = z.object({
  tone: z.enum(['light', 'dark']).default('light'),
  primary: landingHexColorSchema,
  accent: landingHexColorSchema,
  surface: landingHexColorSchema,
  font: z.enum(['sans', 'serif']).default('sans'),
  radius: z.enum(['sm', 'md', 'lg']).default('lg'),
})

export const landingBusinessSchema = z.object({
  name: shortText(120),
  /** Logo with transparent background; templates that support it show it instead of the name. */
  logoUrl: landingUrlSchema.optional(),
  tagline: z.string().trim().max(160).optional(),
  whatsapp: landingPhoneSchema.optional(),
  phone: landingPhoneSchema.optional(),
  email: landingEmailSchema.optional(),
  address: z.string().trim().max(180).optional(),
  city: z.string().trim().max(80).optional(),
  mapsQuery: z.string().trim().max(160).optional(),
  socials: z
    .object({
      instagram: landingUrlSchema.optional(),
      facebook: landingUrlSchema.optional(),
      tiktok: landingUrlSchema.optional(),
    })
    .default({}),
})

export const LANDING_PAYMENT_METHODS = ['efectivo', 'transferencia', 'tarjeta', 'link'] as const
export type LandingPaymentMethod = (typeof LANDING_PAYMENT_METHODS)[number]

export const LANDING_DELIVERY_OPTIONS = ['recoger', 'envio'] as const
export type LandingDeliveryOption = (typeof LANDING_DELIVERY_OPTIONS)[number]

/** Carrito que cierra la venta por WhatsApp. Sin cobro en línea. */
export const landingCommerceSchema = z.object({
  cart: z.boolean().default(false),
  paymentMethods: z.array(z.enum(LANDING_PAYMENT_METHODS)).max(LANDING_PAYMENT_METHODS.length).default([]),
  delivery: z.array(z.enum(LANDING_DELIVERY_OPTIONS)).max(LANDING_DELIVERY_OPTIONS.length).default([]),
})

/** Todo lo que no son bloques. Se valida aparte para poder descartar bloques sueltos. */
export const landingEnvelopeSchema = z.object({
  version: z.literal(LANDING_SCHEMA_VERSION),
  meta: landingMetaSchema,
  theme: landingThemeSchema,
  business: landingBusinessSchema,
  // A broken commerce config must not take the public page down: it just hides the cart.
  commerce: landingCommerceSchema.optional().catch(undefined),
})

export const landingPageContentSchema = z
  .object({
    version: z.literal(LANDING_SCHEMA_VERSION),
    meta: landingMetaSchema,
    theme: landingThemeSchema,
    business: landingBusinessSchema,
    commerce: landingCommerceSchema.optional(),
    blocks: z.array(landingBlockSchema).min(1).max(MAX_BLOCKS_PER_PAGE),
  })
  .superRefine((content, ctx) => {
    // Same fallback as whatsappHref: without a number the order has nowhere to go.
    if (content.commerce?.cart && !content.business.whatsapp && !content.business.phone) {
      ctx.addIssue({
        code: 'custom',
        message: 'Para recibir pedidos, agrega tu WhatsApp en Datos del negocio.',
        path: ['commerce', 'cart'],
      })
    }
    const seen = new Set<string>()
    content.blocks.forEach((block, index) => {
      if (seen.has(block.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `El id de bloque "${block.id}" está duplicado.`,
          path: ['blocks', index, 'id'],
        })
      }
      seen.add(block.id)
    })
  })

export type LandingCta = z.output<typeof landingCtaSchema>
export type LandingBlock = z.output<typeof landingBlockSchema>
export type LandingPageMeta = z.output<typeof landingMetaSchema>
export type LandingPageTheme = z.output<typeof landingThemeSchema>
export type LandingPageBusiness = z.output<typeof landingBusinessSchema>
export type LandingPageCommerce = z.output<typeof landingCommerceSchema>
export type LandingPageContent = z.output<typeof landingPageContentSchema>
export type LandingPageContentInput = z.input<typeof landingPageContentSchema>

/**
 * Validación estricta: se usa al guardar y al publicar.
 * Publicar nunca debe aceptar un JSON del que se pierdan bloques en silencio.
 */
export function parseLandingPageContent(raw: unknown) {
  return landingPageContentSchema.safeParse(raw)
}

/* ------------------------------------------------------------------ *
 * Versionado del JSON
 * ------------------------------------------------------------------ */

/**
 * Migradores acumulativos: la clave es la versión de origen.
 * Al crear la v2, agregar aquí `1: (raw) => ...` y subir LANDING_SCHEMA_VERSION.
 * Cada función recibe un JSON de la versión `clave` y devuelve uno de `clave + 1`.
 */
// eslint-disable-next-line no-unused-vars -- falso positivo: es un parámetro en posición de tipo
type LandingContentUpgrade = (content: Record<string, unknown>) => Record<string, unknown>

const LANDING_CONTENT_UPGRADES: Record<number, LandingContentUpgrade> = {}

export type LandingUpgradeResult =
  | { ok: true; value: unknown; upgradedFrom: number | null }
  | { ok: false; reason: string }

/**
 * Lleva un snapshot guardado a la versión que entiende el código actual.
 * Un JSON más nuevo que el código se rechaza en vez de interpretarse a medias.
 */
export function upgradeLandingContent(raw: unknown): LandingUpgradeResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'El contenido no es un objeto JSON.' }
  }

  const source = raw as Record<string, unknown>
  const version = source.version

  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, reason: 'El contenido no declara una versión válida.' }
  }

  if (version > LANDING_SCHEMA_VERSION) {
    return {
      ok: false,
      reason: `Contenido en versión ${version}; este código entiende hasta la ${LANDING_SCHEMA_VERSION}.`,
    }
  }

  if (version === LANDING_SCHEMA_VERSION) {
    return { ok: true, value: source, upgradedFrom: null }
  }

  let current = source
  for (let from = version; from < LANDING_SCHEMA_VERSION; from += 1) {
    const upgrade = LANDING_CONTENT_UPGRADES[from]
    if (!upgrade) {
      return { ok: false, reason: `Falta el migrador de la versión ${from} a la ${from + 1}.` }
    }
    current = { ...upgrade(current), version: from + 1 }
  }

  return { ok: true, value: current, upgradedFrom: version }
}

/* ------------------------------------------------------------------ *
 * Validación tolerante (lectura pública)
 * ------------------------------------------------------------------ */

export interface DroppedLandingBlock {
  index: number
  /** Puede venir vacío si el bloque ni declara kind. */
  kind: string
  reason: string
}

export type LandingContentReadResult =
  | { ok: true; content: LandingPageContent; dropped: DroppedLandingBlock[]; upgradedFrom: number | null }
  | { ok: false; reason: string }

/**
 * Validación tolerante: se usa al renderizar una página ya publicada.
 * Un bloque roto o de un tipo desconocido se descarta y el resto de la página se sirve igual.
 * Solo falla si el envoltorio (meta/theme/business) es inválido o si no queda ningún bloque.
 */
export function readLandingPageContent(raw: unknown): LandingContentReadResult {
  const upgraded = upgradeLandingContent(raw)
  if (!upgraded.ok) return { ok: false, reason: upgraded.reason }

  const source = upgraded.value as Record<string, unknown>
  const envelope = landingEnvelopeSchema.safeParse(source)
  if (!envelope.success) {
    const first = envelope.error.issues[0]
    const path = first?.path.join('.') || 'content'
    return { ok: false, reason: `Envoltorio inválido en ${path}: ${first?.message ?? 'desconocido'}` }
  }

  if (!Array.isArray(source.blocks)) {
    return { ok: false, reason: 'El contenido no trae un arreglo de bloques.' }
  }

  const blocks: LandingBlock[] = []
  const dropped: DroppedLandingBlock[] = []
  const seenIds = new Set<string>()

  source.blocks.slice(0, MAX_BLOCKS_PER_PAGE).forEach((rawBlock, index) => {
    const kind =
      rawBlock && typeof rawBlock === 'object' && typeof (rawBlock as Record<string, unknown>).kind === 'string'
        ? ((rawBlock as Record<string, unknown>).kind as string)
        : ''

    const parsed = landingBlockSchema.safeParse(rawBlock)
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      const path = first?.path.join('.')
      dropped.push({
        index,
        kind,
        reason: path ? `${path}: ${first?.message ?? 'inválido'}` : (first?.message ?? 'inválido'),
      })
      return
    }

    if (seenIds.has(parsed.data.id)) {
      dropped.push({ index, kind, reason: `id duplicado: ${parsed.data.id}` })
      return
    }

    seenIds.add(parsed.data.id)
    blocks.push(parsed.data)
  })

  if (blocks.length === 0) {
    return { ok: false, reason: 'Ningún bloque válido en el contenido publicado.' }
  }

  return {
    ok: true,
    content: { ...envelope.data, blocks },
    dropped,
    upgradedFrom: upgraded.upgradedFrom,
  }
}

/** Primer mensaje por campo, listo para pintar errores en el editor. */
export function landingContentFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : 'content'
    if (!out[key]) out[key] = issue.message
  }
  return out
}

export function isLandingTemplateKey(value: unknown): value is LandingTemplateKey {
  return typeof value === 'string' && (LANDING_TEMPLATE_KEYS as readonly string[]).includes(value)
}

export function isLandingPageStatus(value: unknown): value is LandingPageStatus {
  return typeof value === 'string' && (LANDING_PAGE_STATUSES as readonly string[]).includes(value)
}

/** Normaliza un nombre de negocio a slug candidato ("Barbería El Corte" -> "barberia-el-corte"). */
export function slugifyBusinessName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/g, '')
}

export function hasLeadFormBlock(content: LandingPageContent): boolean {
  return content.blocks.some((block) => block.kind === 'leadForm' && block.visible)
}
