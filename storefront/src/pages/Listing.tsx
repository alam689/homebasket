import { useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { ProductGrid } from '../components/ProductCard'
import { Empty, Spinner } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { searchProducts } from '@hb/shared'
import { useCatalog } from '../state/catalog'
import type { ProductView } from '@hb/shared'

type Sort = 'relevance' | 'priceAsc' | 'priceDesc' | 'name'

/** Category page, all-products page and search results share this view. */
export default function Listing({ mode }: { mode: 'category' | 'all' | 'search' }) {
  const { t, L, lang } = useI18n()
  const { slug } = useParams()
  const [params] = useSearchParams()
  const q = params.get('q') ?? ''
  const { categories, brands, products, loading } = useCatalog()
  const [sort, setSort] = useState<Sort>('relevance')
  const [brandIds, setBrandIds] = useState<string[]>([])
  const [inStock, setInStock] = useState(false)

  const category = mode === 'category' ? categories.find((c) => c.slug === slug) : undefined

  const base: ProductView[] = useMemo(() => {
    if (mode === 'search') return searchProducts(products, q) as ProductView[]
    if (mode === 'category') return products.filter((p) => p.categoryId === category?.id)
    return products
  }, [mode, products, q, category])

  const shown = useMemo(() => {
    let xs = base
    if (brandIds.length) xs = xs.filter((p) => brandIds.includes(p.brandId))
    if (inStock) xs = xs.filter((p) => p.variants.some((v) => (p.available[v.id] ?? 0) > 0))
    const price = (p: ProductView) => p.variants[0].pricePaisa
    if (sort === 'priceAsc') xs = [...xs].sort((a, b) => price(a) - price(b))
    if (sort === 'priceDesc') xs = [...xs].sort((a, b) => price(b) - price(a))
    if (sort === 'name') xs = [...xs].sort((a, b) => a.name[lang].localeCompare(b.name[lang], lang))
    return xs
  }, [base, brandIds, inStock, sort, lang])

  if (loading && !products.length) return <Spinner />

  const title = mode === 'search' ? t('search.results', { q }) : category ? L(category.name) : t('list.all')
  const brandOptions = brands.filter((b) => base.some((p) => p.brandId === b.id))

  return (
    <div className="flex flex-col gap-6 md:flex-row">
      <aside className="shrink-0 space-y-5 md:w-56">
        <div className="card space-y-3 p-4">
          <h3 className="text-sm font-semibold">{t('list.brands')}</h3>
          {brandOptions.map((b) => (
            <label key={b.id} className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="accent-brand-700"
                checked={brandIds.includes(b.id)}
                onChange={(e) => setBrandIds((xs) => (e.target.checked ? [...xs, b.id] : xs.filter((x) => x !== b.id)))}
              />
              {L(b.name)}
            </label>
          ))}
          <hr className="border-slate-100" />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="accent-brand-700" checked={inStock} onChange={(e) => setInStock(e.target.checked)} />
            {t('list.inStockOnly')}
          </label>
        </div>
      </aside>

      <section className="min-w-0 flex-1 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">{title}</h1>
            <p className="text-sm text-slate-500">{t('list.count', { n: shown.length })}</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-slate-500">{t('list.sort')}</span>
            <select className="input w-auto py-1.5" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="relevance">{t('list.sort.relevance')}</option>
              <option value="priceAsc">{t('list.sort.priceAsc')}</option>
              <option value="priceDesc">{t('list.sort.priceDesc')}</option>
              <option value="name">{t('list.sort.name')}</option>
            </select>
          </label>
        </div>
        {shown.length ? (
          <ProductGrid products={shown} />
        ) : (
          <Empty>
            {mode === 'search' ? (
              <>
                {t('search.none', { q })}
                <br />
                <span className="text-sm text-slate-500">{t('search.hint')}</span>
              </>
            ) : (
              t('list.count', { n: 0 })
            )}
          </Empty>
        )}
      </section>
    </div>
  )
}
