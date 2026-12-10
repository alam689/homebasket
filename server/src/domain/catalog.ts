/**
 * Catalog reads. Categories, brands and products change rarely, so they are cached in memory and
 * dropped after any transaction that changes them commits. Stock is always read live.
 */
import { Op, type Transaction } from 'sequelize'
import type { Brand, Category, Product, ProductView, Slide, StockRow } from '../../../shared/src/types'
import { brandOut, categoryOut, productOut, productView, slideOut, stockOut } from '../db/mappers'
import { BrandM, CategoryM, ProductM, SlideM, StockM, VariantM, type VariantRow } from '../db/models'

interface Catalog {
  categories: Category[]
  brands: Brand[]
  /** Every product, inactive ones too, in catalog order. */
  products: Product[]
  slides: Slide[]
}

let cached: Promise<Catalog> | null = null

async function load(): Promise<Catalog> {
  const [categories, brands, products, variants, slides] = await Promise.all([
    CategoryM.findAll({ order: [['position', 'ASC']], raw: true }),
    BrandM.findAll({ order: [['position', 'ASC']], raw: true }),
    ProductM.findAll({ order: [['position', 'ASC']], raw: true }),
    VariantM.findAll({ order: [['position', 'ASC']], raw: true }),
    SlideM.findAll({ order: [['position', 'ASC']], raw: true }),
  ])
  const byProduct = new Map<string, VariantRow[]>()
  for (const v of variants) byProduct.set(v.productId, [...(byProduct.get(v.productId) ?? []), v])
  return {
    categories: categories.map(categoryOut),
    brands: brands.map(brandOut),
    products: products.map((p) => productOut(p, byProduct.get(p.id) ?? [])),
    slides: slides.map(slideOut),
  }
}

/** The cached catalog. Callers must not change what it returns. */
export function catalog(): Promise<Catalog> {
  cached ??= load().catch((e) => {
    cached = null
    throw e
  })
  return cached
}

/** Drop the cache once this transaction commits (or right away without one). */
export function catalogChanged(t?: Transaction) {
  if (t) t.afterCommit(() => void (cached = null))
  else cached = null
}

/** Available units (on hand minus reserved) per variant. */
export async function availability(variantIds?: string[], t?: Transaction): Promise<Map<string, number>> {
  const rows = await StockM.findAll({
    attributes: ['variantId', 'onHand', 'reserved'],
    where: variantIds ? { variantId: { [Op.in]: variantIds } } : undefined,
    raw: true,
    transaction: t,
  })
  return new Map(rows.map((r) => [r.variantId, Math.max(0, r.onHand - r.reserved)]))
}

export async function stockMap(t?: Transaction): Promise<Record<string, StockRow>> {
  const rows = await StockM.findAll({ raw: true, transaction: t })
  return Object.fromEntries(rows.map((r) => [r.variantId, stockOut(r)]))
}

export function views(products: Product[], available: Map<string, number>): ProductView[] {
  return products.map((p) => productView(p, (id) => available.get(id) ?? 0))
}

/** The product and variant for a variant id. */
export async function findVariant(variantId: string) {
  const { products } = await catalog()
  for (const product of products) {
    const variant = product.variants.find((v) => v.id === variantId)
    if (variant) return { product, variant }
  }
  return undefined
}
