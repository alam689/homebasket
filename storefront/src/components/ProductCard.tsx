import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n'
import { MAX_QTY_PER_LINE, useCart } from '../state/cart'
import { useToast } from '../state/toast'
import { useWishlist } from '../state/wishlist'
import type { ProductView } from '@hb/shared'
import { ProductImage, QtyStepper } from './ui'

export function ProductCard({ product }: { product: ProductView }) {
  const { t, L, money } = useI18n()
  const cart = useCart()
  const wish = useWishlist()
  const toast = useToast()
  const [variantId, setVariantId] = useState(product.variants[0].id)
  const variant = product.variants.find((v) => v.id === variantId)!
  const stock = product.available[variant.id] ?? 0
  const inCart = cart.qtyOf(variant.id)
  const off = variant.mrpPaisa ? Math.round(((variant.mrpPaisa - variant.pricePaisa) / variant.mrpPaisa) * 100) : 0

  return (
    <div className="card group relative flex flex-col p-3 transition hover:shadow-md">
      {off > 0 && <span className="absolute left-3 top-3 z-10 rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white">-{off}%</span>}
      <button
        type="button"
        onClick={() => wish.toggle(product.id)}
        className={`absolute right-3 top-3 z-10 rounded-full bg-white/90 p-1.5 text-lg leading-none ${wish.has(product.id) ? 'text-red-600' : 'text-slate-400 hover:text-red-500'}`}
        aria-label={t('nav.wishlist')}
        aria-pressed={wish.has(product.id)}
      >
        {wish.has(product.id) ? '♥' : '♡'}
      </button>
      <Link to={`/p/${product.slug}`} className="block">
        <ProductImage image={product.image} bg={product.bg} />
        <h3 className="mt-3 line-clamp-2 min-h-10 text-sm font-semibold text-slate-800 group-hover:text-brand-700">{L(product.name)}</h3>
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
