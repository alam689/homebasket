import { useCallback, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { api, CUSTOMER_CANCELLABLE } from '../api'
import { AddressText } from '../components/AddressForm'
import { Countdown, OrderTimeline } from '../components/OrderBits'
import { Alert, Empty, PaymentBadge, ProductImage, Spinner, StatusBadge } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { useAsync } from '../lib/useAsync'
import { useAuth } from '../state/auth'
import { useCatalog } from '../state/catalog'
import { useToast } from '../state/toast'
import { cardLabel, type Order } from '@hb/shared'

export default function OrderDetail() {
  const { id = '' } = useParams()
  const { t, L, money, num, date } = useI18n()
  const { customer, ready } = useAuth()
  const catalog = useCatalog()
  const toast = useToast()
  const navigate = useNavigate()
  const { data: order, error, reload, setData } = useAsync(() => (customer ? api.getOrder(id) : Promise.resolve(undefined)), [id, customer?.mobile])
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [devCode, setDevCode] = useState('')
  const [otp, setOtp] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')

  const onExpire = useCallback(() => {
    reload()
    catalog.reload()
  }, [reload, catalog])

  if (!ready) return <Spinner />
  if (!customer) return <Navigate to={`/login?next=/orders/${id}`} replace />
  if (error) return <Empty action={<Link to="/orders" className="btn-primary">{t('nav.orders')}</Link>}>{error.message}</Empty>
  if (!order) return <Spinner />

  const run = async (fn: () => Promise<Order>, ok?: string) => {
    setBusy(true)
    setActionError('')
    try {
      setData(await fn())
      catalog.reload()
      if (ok) toast(ok)
    } catch (e) {
      setActionError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const held = ['AWAITING_PAYMENT', 'PAYMENT_FAILED', 'AWAITING_VERIFICATION'].includes(order.status) && order.holdExpiresAt
  const canCancel = CUSTOMER_CANCELLABLE.includes(order.status)
  const delivered = order.status === 'DELIVERED' || order.status === 'PARTIALLY_DELIVERED'

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{t('order.number', { n: order.number })}</h1>
          <StatusBadge status={order.status} />
        </div>
        <p className="-mt-4 text-sm text-slate-500">{t('order.placed', { d: date(order.createdAt) })}</p>

        {held && (
          <Alert tone="warn">
            {t('order.holdExpires', { t: '\u0000' }).split('\u0000')[0]}
            <Countdown until={order.holdExpiresAt!} onExpire={onExpire} />
            {t('order.holdExpires', { t: '\u0000' }).split('\u0000')[1]}
          </Alert>
        )}

        {(order.status === 'AWAITING_PAYMENT' || order.status === 'PAYMENT_FAILED') && (
          <section className="card space-y-3 p-5">
            {order.status === 'PAYMENT_FAILED' && <Alert tone="error">{t('status.PAYMENT_FAILED')}</Alert>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn bg-pink-600 text-white hover:bg-pink-700" onClick={() => navigate(`/pay/${order.id}`)}>
                {order.status === 'PAYMENT_FAILED' ? t('order.retryPay') : t('order.payNow')}
              </button>
              <button type="button" className="btn bg-slate-800 text-white hover:bg-slate-900" onClick={() => navigate(`/pay/card/${order.id}`)}>
                {t('order.payCard')}
              </button>
              <button type="button" className="btn-outline" disabled={busy} onClick={() => run(() => api.switchToCod(order.id))}>
                {t('order.switchCod')}
              </button>
            </div>
          </section>
        )}

        {order.status === 'AWAITING_VERIFICATION' && (
          <section className="card space-y-3 p-5">
            <h2 className="font-semibold">{t('order.verifyCod')}</h2>
            <p className="text-sm text-slate-600">{t('order.verifyCodHint', { m: order.customerMobile })}</p>
            {!devCode ? (
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={async () => {
                  try {
                    setDevCode((await api.sendCodOtp(order.id)).devCode)
                  } catch (e) {
                    setActionError((e as Error).message)
                  }
                }}
              >
                {t('auth.sendOtp')}
              </button>
            ) : (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void run(() => api.verifyCod(order.id, otp), t('status.CONFIRMED'))
                }}
              >
                <input className="input w-40 tracking-widest" inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} required />
                <button className="btn-primary" disabled={busy || otp.length !== 6}>{t('auth.verify')}</button>
                <span className="w-full text-xs text-slate-500">{t('auth.devCode', { c: devCode })}</span>
              </form>
            )}
          </section>
        )}

        {actionError && <Alert tone="error">{actionError}</Alert>}

        {order.paymentStatus === 'REFUND_PENDING' && <Alert tone="info">{t('order.refundNote', { a: money(order.totalPaisa) })}</Alert>}
        {order.cancelReason && order.status === 'CANCELLED' && <Alert tone="info">{order.cancelReason}</Alert>}

        <section className="card divide-y divide-slate-100">
          <h2 className="px-5 py-3 font-semibold">{t('order.items')}</h2>
          {order.lines.map((l) => (
            <div key={l.variantId} className="flex items-center gap-4 px-5 py-3 text-sm">
              <ProductImage image={l.image} photo={l.photo} bg={l.bg} size="sm" />
              <div className="flex-1">
                <p className="font-medium">{L(l.name)}</p>
                <p className="text-xs text-slate-500">{L(l.variantLabel)} · {l.sku} · {money(l.unitPricePaisa)} × {num(l.qty)}</p>
              </div>
              <span className="font-semibold">{money(l.unitPricePaisa * l.qty)}</span>
            </div>
          ))}
          <dl className="space-y-1 px-5 py-3 text-sm">
            <div className="flex justify-between"><dt>{t('cart.subtotal')}</dt><dd>{money(order.subtotalPaisa)}</dd></div>
            {order.discountPaisa > 0 && <div className="flex justify-between text-brand-700"><dt>{t('cart.discount')} ({order.couponCode})</dt><dd>−{money(order.discountPaisa)}</dd></div>}
            <div className="flex justify-between"><dt>{t('cart.delivery')}</dt><dd>{money(order.deliveryFeePaisa)}</dd></div>
            <div className="flex justify-between pt-1 text-base font-bold"><dt>{t('cart.total')}</dt><dd>{money(order.totalPaisa)}</dd></div>
          </dl>
        </section>

        <div className="flex flex-wrap gap-2">
          {delivered && <Link to={`/orders/${order.id}/return`} className="btn-outline">{t('order.requestReturn')}</Link>}
          {canCancel && !cancelling && (
            <button type="button" className="btn-danger" onClick={() => setCancelling(true)}>{t('order.cancel')}</button>
          )}
        </div>
        {cancelling && (
          <form
            className="card space-y-3 p-5"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => api.cancelOrder(order.id, reason), t('status.CANCELLED')).then(() => setCancelling(false))
            }}
          >
            <label className="block">
              <span className="label">{t('order.cancelReason')}</span>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} required />
            </label>
            <div className="flex gap-2">
              <button className="btn-danger" disabled={busy}>{t('order.cancelConfirm')}</button>
              <button type="button" className="btn-outline" onClick={() => setCancelling(false)}>{t('common.close')}</button>
            </div>
          </form>
        )}
      </div>

      <aside className="space-y-4">
        <section className="card space-y-2 p-5 text-sm">
          <h2 className="font-semibold">{t('order.payment')}</h2>
          <p>{order.paymentMethod === 'BKASH' ? t('checkout.bkash') : order.paymentMethod === 'CARD' ? (order.card ? cardLabel(order.card) : t('checkout.card')) : t('checkout.cod')} · <PaymentBadge status={order.paymentStatus} /></p>
          <h2 className="pt-2 font-semibold">{t('order.deliverTo')}</h2>
          <p>{order.address.recipientName} · {order.address.mobile}</p>
          <p className="text-slate-600"><AddressText a={order.address} /></p>
          {order.deliveryDeadline && !['DELIVERED', 'CANCELLED', 'RETURNED_TO_ORIGIN'].includes(order.status) && (
            <p className="pt-2 text-xs font-medium text-slate-700">{t('order.deadline', { d: date(order.deliveryDeadline, false) })}</p>
          )}
          {order.handoverDeadline && ['CONFIRMED', 'PACKING'].includes(order.status) && (
            <p className="text-xs text-slate-500">{t('order.handover', { d: date(order.handoverDeadline) })}</p>
          )}
          {order.deliveryAttempts > 0 && <p className="text-xs text-slate-500">{t('order.attempts', { n: order.deliveryAttempts })}</p>}
        </section>

        <section className="card p-5">
          <h2 className="mb-4 font-semibold">{t('order.timeline')}</h2>
          <OrderTimeline order={order} />
        </section>

        {!['DELIVERED', 'CANCELLED', 'RETURNED_TO_ORIGIN', 'PARTIALLY_DELIVERED'].includes(order.status) && (
          <p className="rounded-xl border border-dashed border-slate-300 p-4 text-xs text-slate-500">
            Demo: staff move this order forward in the <a href={`${import.meta.env.BASE_URL}admin/`} className="underline" target="_blank" rel="noreferrer">Admin panel</a>. Refresh to see changes.
          </p>
        )}
      </aside>
    </div>
  )
}
