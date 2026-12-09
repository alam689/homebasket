import { Link, Navigate } from 'react-router-dom'
import { api } from '../api'
import { Empty, PaymentBadge, Spinner, StatusBadge } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { useAsync } from '../lib/useAsync'
import { useAuth } from '../state/auth'

export default function Orders() {
  const { t, money, date, num, L } = useI18n()
  const { customer, ready } = useAuth()
  const { data: orders } = useAsync(() => (customer ? api.listOrders() : Promise.resolve([])), [customer?.mobile])
  const { data: returns } = useAsync(() => (customer ? api.listReturns() : Promise.resolve([])), [customer?.mobile])

  if (!ready) return <Spinner />
  if (!customer) return <Navigate to="/login?next=/orders" replace />
  if (!orders) return <Spinner />

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h1 className="text-2xl font-bold">{t('nav.orders')}</h1>
        {orders.length === 0 ? (
          <Empty action={<Link to="/products" className="btn-primary">{t('cart.continue')}</Link>}>{t('order.noOrders')}</Empty>
        ) : (
          orders.map((o) => (
            <Link key={o.id} to={`/orders/${o.id}`} className="card flex flex-wrap items-center gap-4 p-4 hover:border-brand-500">
              <div className="flex -space-x-2">
                {o.lines.slice(0, 4).map((l) => (
                  <span key={l.variantId} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-white text-lg" style={{ backgroundColor: l.bg }}>
                    {l.image}
                  </span>
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{o.number}</p>
                <p className="text-xs text-slate-500">{date(o.createdAt)} · {num(o.lines.length)} {t('order.items')}</p>
              </div>
              <div className="text-right">
                <p className="font-bold">{money(o.totalPaisa)}</p>
                <PaymentBadge status={o.paymentStatus} />
              </div>
              <StatusBadge status={o.status} />
            </Link>
          ))
        )}
      </section>

      {returns && returns.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold">{t('return.list')}</h2>
          {returns.map((r) => (
            <div key={r.id} className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div>
                <p className="font-semibold">{r.orderNumber} · {t(`return.reason.${r.reason}`)}</p>
                <p className="text-xs text-slate-500">{date(r.createdAt)} · {r.items.map((i) => `${L(i.name)} × ${num(i.qty)}`).join(', ')}</p>
              </div>
              <span className="font-semibold">{money(r.refundPaisa)}</span>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">{r.status}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
