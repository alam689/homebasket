import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Alert, Empty, ProductImage, QtyStepper, Spinner } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { useAsync } from '../lib/useAsync'
import { MAX_QTY_PER_LINE, useCart } from '../state/cart'

export default function Cart() {
  const { t, L, money } = useI18n()
  const cart = useCart()
  const navigate = useNavigate()
  const [couponInput, setCouponInput] = useState(cart.coupon)
  const { data: q, loading } = useAsync(() => api.quote(cart.lines, undefined, cart.coupon), [cart.lines, cart.coupon])

  if (!cart.lines.length) {
    return <Empty action={<Link to="/products" className="btn-primary">{t('cart.continue')}</Link>}>{t('cart.empty')}</Empty>
  }
  if (!q) return <Spinner />

  const blocked = q.lines.some((l) => l.line.qty > l.available)

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="space-y-3">
        <h1 className="text-2xl font-bold">{t('cart.title')}</h1>
        {q.lines.map(({ line, product, variant, available }) => (
          <div key={variant.id} className="card flex gap-4 p-3">
            <Link to={`/p/${product.slug}`}>
              <ProductImage image={product.image} photo={product.photos[0]} bg={product.bg} size="sm" />
            </Link>
            <div className="min-w-0 flex-1">
              <Link to={`/p/${product.slug}`} className="font-semibold hover:text-brand-700">{L(product.name)}</Link>
              <p className="text-xs text-slate-500">{L(variant.label)} · {money(variant.pricePaisa)}</p>
              {line.qty > available && <p className="mt-1 text-xs font-medium text-red-600">{t('cart.stockShort', { n: available })}</p>}
              <div className="mt-2 flex items-center gap-3">
                <QtyStepper value={line.qty} max={Math.min(available, MAX_QTY_PER_LINE)} onChange={(n) => cart.setQty(variant.id, n)} />
                <button type="button" className="text-xs text-slate-500 hover:text-red-600" onClick={() => cart.remove(variant.id)}>
                  {t('cart.remove')}
                </button>
              </div>
            </div>
            <div className="text-right font-semibold">{money(variant.pricePaisa * line.qty)}</div>
          </div>
        ))}
      </section>

      <aside className="card h-fit space-y-4 p-5 lg:sticky lg:top-36">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            cart.setCoupon(couponInput.trim().toUpperCase())
          }}
        >
          <input className="input" placeholder={t('cart.coupon')} value={couponInput} onChange={(e) => setCouponInput(e.target.value)} />
          <button className="btn-outline">{t('cart.apply')}</button>
        </form>
        {q.couponError && <Alert tone="error">{q.couponError}</Alert>}
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between"><dt>{t('cart.subtotal')}</dt><dd>{money(q.subtotalPaisa)}</dd></div>
          {q.discountPaisa > 0 && (
            <div className="flex justify-between text-brand-700"><dt>{t('cart.discount')} ({q.couponCode})</dt><dd>−{money(q.discountPaisa)}</dd></div>
          )}
          <div className="flex justify-between text-slate-500"><dt>{t('cart.delivery')}</dt><dd>{t('cart.deliveryAtCheckout')}</dd></div>
          <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold">
            <dt>{t('cart.total')}</dt>
            <dd>{money(q.subtotalPaisa - q.discountPaisa)}</dd>
          </div>
        </dl>
        <button type="button" className="btn-primary w-full py-3" disabled={blocked || loading} onClick={() => navigate('/checkout')}>
          {t('cart.checkout')}
        </button>
      </aside>
    </div>
  )
}
