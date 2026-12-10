import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { api, newIdempotencyKey } from '../api'
import { AddressForm, AddressText } from '../components/AddressForm'
import { Alert, ProductImage, Spinner } from '../components/ui'
import { areaById, zoneById } from '@hb/shared'
import { useI18n } from '../lib/i18n'
import { useAsync } from '../lib/useAsync'
import { useAuth } from '../state/auth'
import { useCart } from '../state/cart'
import { useCatalog } from '../state/catalog'
import type { PaymentMethod } from '@hb/shared'

export default function Checkout() {
  const { t, L, money, num } = useI18n()
  const { customer, setCustomer, ready } = useAuth()
  const cart = useCart()
  const catalog = useCatalog()

  const [addressId, setAddressId] = useState<string | undefined>(customer?.addresses[0]?.id)
  const [adding, setAdding] = useState(false)
  const [method, setMethod] = useState<PaymentMethod>('BKASH')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Set once the order exists, so emptying the cart does not bounce us to /cart.
  const [placedPath, setPlacedPath] = useState<string>()
  // One key per checkout attempt: a double-click or network retry replays the same order.
  const idemKey = useMemo(() => newIdempotencyKey(), [])

  const selected = customer?.addresses.find((a) => a.id === (addressId ?? customer.addresses[0]?.id))
  const zoneId = selected ? areaById(selected.areaId)?.zoneId : undefined
  const zone = zoneId ? zoneById(zoneId) : undefined

  const { data: q } = useAsync(() => api.quote(cart.lines, zoneId, cart.coupon), [cart.lines, zoneId, cart.coupon])
  const { data: cod } = useAsync(
    () => (customer && q ? api.codEligibility(q.totalPaisa) : Promise.resolve(undefined)),
    [customer?.mobile, q?.totalPaisa],
  )

  if (!ready) return <Spinner />
  if (!customer) return <Navigate to="/login?next=/checkout" replace />
  if (placedPath) return <Navigate to={placedPath} replace />
  if (!cart.lines.length) return <Navigate to="/cart" replace />
  if (!q) return <Spinner />

  const codBlocked = !!cod?.reason
  const effectiveMethod: PaymentMethod = codBlocked ? 'BKASH' : method

  const place = async () => {
    if (!selected) return setError(t('checkout.address'))
    setBusy(true)
    setError('')
    try {
      const order = await api.placeOrder(
        { lines: cart.lines, addressId: selected.id, paymentMethod: effectiveMethod, coupon: cart.coupon || undefined },
        idemKey,
      )
      setPlacedPath(order.paymentMethod === 'BKASH' ? `/pay/${order.id}` : order.paymentMethod === 'CARD' ? `/pay/card/${order.id}` : `/orders/${order.id}`)
      cart.clear()
      catalog.reload()
    } catch (e) {
      setError((e as Error).message)
      catalog.reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <h1 className="text-2xl font-bold">{t('checkout.title')}</h1>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">{t('checkout.address')}</h2>
          {customer.addresses.length > 0 && !adding && (
            <div className="space-y-2">
              {customer.addresses.map((a) => (
                <label key={a.id} className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${selected?.id === a.id ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>
                  <input type="radio" name="addr" className="mt-1 accent-brand-700" checked={selected?.id === a.id} onChange={() => setAddressId(a.id)} />
                  <span>
                    <span className="font-semibold">{a.label}</span> · {a.recipientName} · {a.mobile}
                    <br />
                    <span className="text-slate-600"><AddressText a={a} /></span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {adding || customer.addresses.length === 0 ? (
            <AddressForm
              defaults={{ mobile: customer.mobile, name: customer.name }}
              onCancel={customer.addresses.length ? () => setAdding(false) : undefined}
              onSaved={(a) => {
                setCustomer({ ...customer, addresses: [...customer.addresses, a] })
                setAddressId(a.id)
                setAdding(false)
              }}
            />
          ) : (
            <button type="button" className="text-sm font-semibold text-brand-700 hover:underline" onClick={() => setAdding(true)}>
              + {t('checkout.newAddress')}
            </button>
          )}
          {zone && <p className="text-xs text-slate-500">{L(zone.name)} · {t('checkout.deadline', { n: zone.sameCity ? 5 : 10 })}</p>}
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">{t('checkout.payment')}</h2>
          {(['BKASH', 'CARD', 'COD'] as const).map((m) => {
            const disabled = m === 'COD' && codBlocked
            return (
              <label key={m} className={`flex gap-3 rounded-lg border p-3 text-sm ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${effectiveMethod === m ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>
                <input type="radio" name="pay" className="mt-1 accent-brand-700" disabled={disabled} checked={effectiveMethod === m} onChange={() => setMethod(m)} />
                <span>
                  <span className="font-semibold">{m === 'BKASH' ? <span className="text-pink-600">{t('checkout.bkash')}</span> : m === 'CARD' ? <>{t('checkout.card')} <span className="ml-1 text-xs font-normal text-slate-500">Visa · Mastercard · Amex · UnionPay</span></> : t('checkout.cod')}</span>
                  <br />
                  <span className="text-slate-600">
                    {disabled
                      ? `${t('checkout.codBlocked')}${cod?.reason === 'COD_LIMIT' ? ` (≤ ${money(cod.limitPaisa)})` : ''}`
                      : t(m === 'BKASH' ? 'checkout.bkashHint' : m === 'CARD' ? 'checkout.cardHint' : 'checkout.codHint')}
                  </span>
                </span>
              </label>
            )
          })}
        </section>
      </div>

      <aside className="card h-fit space-y-4 p-5 lg:sticky lg:top-36">
        <h2 className="font-semibold">{t('checkout.summary')}</h2>
        <ul className="max-h-64 space-y-2 overflow-auto">
          {q.lines.map(({ line, product, variant }) => (
            <li key={variant.id} className="flex items-center gap-3 text-sm">
              <ProductImage image={product.image} photo={product.photos[0]} bg={product.bg} size="sm" />
              <span className="flex-1">
                {L(product.name)}
                <span className="block text-xs text-slate-500">{L(variant.label)} × {num(line.qty)}</span>
              </span>
              <span>{money(variant.pricePaisa * line.qty)}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-2 border-t border-slate-200 pt-3 text-sm">
          <div className="flex justify-between"><dt>{t('cart.subtotal')}</dt><dd>{money(q.subtotalPaisa)}</dd></div>
          {q.discountPaisa > 0 && <div className="flex justify-between text-brand-700"><dt>{t('cart.discount')}</dt><dd>−{money(q.discountPaisa)}</dd></div>}
          <div className="flex justify-between"><dt>{t('cart.delivery')}</dt><dd>{zone ? money(q.deliveryFeePaisa) : '—'}</dd></div>
          <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold"><dt>{t('cart.total')}</dt><dd>{money(q.totalPaisa)}</dd></div>
        </dl>
        <label className="flex gap-2 text-xs text-slate-600">
          <input type="checkbox" className="mt-0.5 accent-brand-700" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            {t('checkout.agree')}{' '}
            <Link to="/policy/terms" className="text-brand-700 underline" target="_blank">{t('policy.terms')}</Link>
          </span>
        </label>
        {error && <Alert tone="error">{error}</Alert>}
        <button type="button" className="btn-primary w-full py-3" disabled={!agree || !selected || busy} onClick={place}>
          {busy ? t('checkout.placing') : `${t('checkout.place')} · ${money(q.totalPaisa)}`}
        </button>
      </aside>
    </div>
  )
}
