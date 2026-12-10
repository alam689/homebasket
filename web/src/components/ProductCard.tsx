import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n'
import { MAX_QTY_PER_LINE, useCart } from '../state/cart'
import { useToast } from '../state/toast'
import { useWishlist } from '../state/wishlist'
import type { ProductView } from '@hb/shared'
import { galleryOf } from '../lib/gallery'
import { Lightbox, ViewArt } from './Gallery'
import { Icon } from './icons'
import { QtyStepper } from './ui'

export function ProductCard({ product }: { product: ProductView }) {
  const { t, L, money } = useI18n()
  const cart = useCart()
  const wish = useWishlist()
  const toast = useToast()
  const [variantId, setVariantId] = useState(product.variants[0].id)
  const [quickView, setQuickView] = useState(false)
  const views = galleryOf(product)
  const variant = product.variants.find((v) => v.id === variantId)!
  const stock = product.available[variant.id] ?? 0
  const inCart = cart.qtyOf(variant.id)
  const off = variant.mrpPaisa ? Math.round(((variant.mrpPaisa - variant.pricePaisa) / variant.mrpPaisa) * 100) : 0

  return (
    <div className="card group relative flex flex-col p-3 transition duration-300 hover:-translate-y-1 hover:border-slate-300 hover:shadow-xl hover:shadow-navy-900/10">
      {off > 0 && <span className="absolute left-5 top-5 z-10 rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white">-{off}%</span>}
      <button
        type="button"
        onClick={() => wish.toggle(product.id)}
        className={`absolute right-5 top-5 z-10 grid size-9 place-items-center rounded-full bg-white/95 text-lg leading-none shadow-sm ring-1 ring-slate-900/5 transition hover:scale-110 ${wish.has(product.id) ? 'text-red-600' : 'text-slate-500 hover:text-red-500'}`}
        aria-label={t('nav.wishlist')}
        aria-pressed={wish.has(product.id)}
      >
        {wish.has(product.id) ? '♥' : '♡'}
      </button>
      <div className="relative">
        <Link to={`/p/${product.slug}`} className="block aspect-square overflow-hidden rounded-lg" tabIndex={-1} aria-hidden>
          <ViewArt view={views[0]} className="transition-transform duration-500 ease-out group-hover:scale-110" />
        </Link>
        <button
          type="button"
          onClick={() => setQuickView(true)}
          aria-label={`${t('gallery.quickView')}: ${L(product.name)}`}
          title={t('gallery.quickView')}
          className="absolute bottom-2 left-2 grid size-10 place-items-center rounded-full bg-white/95 text-navy-900 shadow-md ring-1 ring-slate-900/5 transition duration-300 hover:scale-110 focus-visible:opacity-100 [@media(hover:hover)]:translate-y-2 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-hover:opacity-100"
        >
          {Icon.zoom}
        </button>
      </div>
      <Link to={`/p/${product.slug}`} className="block">
        <h3 className="mt-3 line-clamp-2 min-h-10 text-sm font-semibold text-slate-800 group-hover:text-navy-600">{L(product.name)}</h3>
      </Link>

      {product.variants.length > 1 ? (
        <select className="input mt-2 py-1 text-xs" value={variantId} onChange={(e) => setVariantId(e.target.value)} aria-label={t('product.size')}>
          {product.variants.map((v) => (
            <option key={v.id} value={v.id}>
              {L(v.label)}
            </option>
          ))}
        </select>
      ) : (
        <p className="mt-2 py-1 text-xs text-slate-500">{L(variant.label)}</p>
      )}

      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-base font-bold text-slate-900">{money(variant.pricePaisa)}</span>
        {variant.mrpPaisa && <span className="text-xs text-slate-400 line-through">{money(variant.mrpPaisa)}</span>}
      </div>
      <p className={`text-xs ${stock === 0 ? 'text-red-600' : stock <= 5 ? 'text-amber-700' : 'text-slate-400'}`}>
        {stock === 0 ? t('product.outOfStock') : stock <= 5 ? t('product.onlyLeft', { n: stock }) : t('product.inStock')}
      </p>

      <div className="mt-auto pt-3">
        {inCart > 0 ? (
          <QtyStepper value={inCart} max={Math.min(stock, MAX_QTY_PER_LINE)} onChange={(n) => cart.setQty(variant.id, n)} />
        ) : (
          <button
            type="button"
            className="btn-primary w-full"
            disabled={stock === 0}
            onClick={() => {
              cart.add(product.id, variant.id)
              toast(t('product.added'))
            }}
          >
            {stock === 0 ? t('product.outOfStock') : t('product.addToCart')}
          </button>
        )}
      </div>
      {quickView && <Lightbox views={views} name={L(product.name)} onClose={() => setQuickView(false)} />}
    </div>
  )
}

export function ProductGrid({ products }: { products: ProductView[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {products.map((p) => (
        <ProductCard key={p.id} product={p} />
      ))}
    </div>
  )
}
