import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ProductGrid } from '../components/ProductCard'
import { ProductGallery } from '../components/Gallery'
import { Empty, QtyStepper, Spinner } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { MAX_QTY_PER_LINE, useCart } from '../state/cart'
import { useCatalog } from '../state/catalog'
import { useToast } from '../state/toast'
import { useWishlist } from '../state/wishlist'

export default function ProductDetail() {
  const { slug } = useParams()
  const { t, L, money } = useI18n()
  const { products, categories, brands, loading } = useCatalog()
  const product = products.find((p) => p.slug === slug)
  const [variantId, setVariantId] = useState<string>()
  const [qty, setQty] = useState(1)
  const cart = useCart()
  const wish = useWishlist()
  const toast = useToast()

  if (loading && !products.length) return <Spinner />
  if (!product) return <Empty action={<Link to="/" className="btn-primary">{t('nav.home')}</Link>}>{t('product.notFound')}</Empty>

  const variant = product.variants.find((v) => v.id === variantId) ?? product.variants[0]
  const stock = product.available[variant.id] ?? 0
  const room = Math.min(stock, MAX_QTY_PER_LINE) - cart.qtyOf(variant.id)
  const category = categories.find((c) => c.id === product.categoryId)
  const brand = brands.find((b) => b.id === product.brandId)
  const related = products.filter((p) => p.categoryId === product.categoryId && p.id !== product.id).slice(0, 5)

  return (
    <div className="space-y-12">
      <nav className="text-sm text-slate-500">
        <Link to="/" className="hover:text-brand-700">{t('nav.home')}</Link>
        {category && (
          <>
            {' / '}
            <Link to={`/c/${category.slug}`} className="hover:text-brand-700">{L(category.name)}</Link>
          </>
        )}
      </nav>

      <div className="grid gap-8 md:grid-cols-2">
        <ProductGallery
          key={product.id}
          product={product}
          name={L(product.name)}
          actions={
            <button
              type="button"
              onClick={() => wish.toggle(product.id)}
              aria-pressed={wish.has(product.id)}
              aria-label={t('nav.wishlist')}
              className={`grid size-10 place-items-center rounded-full bg-white/95 text-xl leading-none shadow-md ring-1 ring-slate-900/5 transition hover:scale-105 ${wish.has(product.id) ? 'text-red-600' : 'text-navy-900 hover:text-red-500'}`}
            >
              {wish.has(product.id) ? '♥' : '♡'}
            </button>
          }
        />
        <div className="space-y-5">
          <div>
            <h1 className="text-2xl font-bold sm:text-3xl">{L(product.name)}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {t('product.brand')}: {brand ? L(brand.name) : '-'} · {t('product.sku')}: {variant.sku}
            </p>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-3xl font-bold text-slate-900">{money(variant.pricePaisa)}</span>
            {variant.mrpPaisa && <span className="text-lg text-slate-400 line-through">{money(variant.mrpPaisa)}</span>}
          </div>
          <p className="text-xs text-slate-500">{t('product.vatIncl')}</p>

          <div>
            <span className="label">{t('product.size')}</span>
            <div className="flex flex-wrap gap-2">
              {product.variants.map((v) => {
                const out = (product.available[v.id] ?? 0) === 0
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setVariantId(v.id)
                      setQty(1)
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-sm ${v.id === variant.id ? 'border-brand-700 bg-brand-50 font-semibold text-brand-800' : 'border-slate-300 bg-white'} ${out ? 'opacity-50' : ''}`}
                  >
                    {L(v.label)}
                  </button>
                )
              })}
            </div>
          </div>

          <p className={`text-sm font-medium ${stock === 0 ? 'text-red-600' : stock <= 5 ? 'text-amber-700' : 'text-brand-700'}`}>
            {stock === 0 ? t('product.outOfStock') : stock <= 5 ? t('product.onlyLeft', { n: stock }) : t('product.inStock')}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <QtyStepper value={qty} max={Math.max(1, room)} onChange={(n) => setQty(Math.max(1, n))} />
            <button
              type="button"
              className="btn-primary px-6"
              disabled={stock === 0 || room <= 0}
              onClick={() => {
                cart.add(product.id, variant.id, Math.min(qty, room))
                toast(t('product.added'))
                setQty(1)
              }}
            >
              {t('product.addToCart')}
            </button>
            <button type="button" className="btn-outline" onClick={() => wish.toggle(product.id)} aria-pressed={wish.has(product.id)}>
              {wish.has(product.id) ? '♥' : '♡'} {t('nav.wishlist')}
            </button>
          </div>

          <p className="leading-relaxed text-slate-600">{L(product.description)}</p>
        </div>
      </div>

      {related.length > 0 && (
        <section>
          <h2 className="mb-4 text-xl font-bold">{t('product.related')}</h2>
          <ProductGrid products={related} />
        </section>
      )}
    </div>
  )
}
