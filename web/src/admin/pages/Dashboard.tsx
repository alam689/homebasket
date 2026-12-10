import { adminApi, type DashboardData, type OrderStatus } from '@hb/shared'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Kpi, PageHeader, Spinner, STATUS_LABEL } from '../components/ui'
import { money } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useSession } from '../state/session'

/** Orders per day, single series: one brand hue, no legend, hover tooltip, table view. */
function DailyOrdersChart({ daily }: { daily: DashboardData['daily'] }) {
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)
  const max = Math.max(1, ...daily.map((d) => d.orders))
  const ticks = [0, Math.ceil(max / 2), max]
  const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric' }).format(new Date(iso))
  const H = 160

  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Orders per day, last 7 days</h2>
        <button type="button" className="text-xs text-slate-500 underline" onClick={() => setAsTable((x) => !x)}>
          {asTable ? 'Show chart' : 'Show table'}
        </button>
      </div>
      {asTable ? (
        <table className="w-full text-sm">
          <thead><tr><th className="th">Day</th><th className="th text-right">Orders</th><th className="th text-right">Order value</th></tr></thead>
          <tbody>
            {daily.map((d) => (
              <tr key={d.date}><td className="td">{day(d.date)}</td><td className="td text-right tabular-nums">{d.orders}</td><td className="td text-right tabular-nums">{money(d.gmvPaisa)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="flex gap-2">
          <div className="relative w-6 text-right text-[11px] text-slate-400" style={{ height: H }}>
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: H - (t / max) * H }}>{t}</span>
            ))}
          </div>
          <div className="relative flex-1">
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-slate-100" style={{ top: H - (t / max) * H }} />
            ))}
            <div className="relative flex items-end gap-0.5" style={{ height: H }} onMouseLeave={() => setHover(null)}>
              {daily.map((d, i) => (
                <div key={d.date} className="relative flex h-full flex-1 items-end justify-center" onMouseEnter={() => setHover(i)}>
                  <div
                    className={`w-full max-w-12 rounded-t ${hover === null || hover === i ? 'bg-brand-600' : 'bg-brand-200'}`}
                    style={{ height: `${(d.orders / max) * 100}%`, minHeight: d.orders ? 2 : 0 }}
                  />
                  {hover === i && (
                    <div className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md bg-navy-950 px-2.5 py-1.5 text-xs text-white shadow">
                      <p className="font-semibold">{day(d.date)}</p>
                      <p>{d.orders} orders · {money(d.gmvPaisa)}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-0.5 border-t border-slate-300 pt-1">
              {daily.map((d, i) => (
                <span key={d.date} className={`flex-1 text-center text-[11px] ${i === daily.length - 1 ? 'font-semibold text-slate-700' : 'text-slate-500'}`}>{day(d.date)}</span>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

const PIPELINE: OrderStatus[] = [
  'AWAITING_PAYMENT', 'PAYMENT_FAILED', 'AWAITING_VERIFICATION', 'CONFIRMED', 'PACKING', 'DISPATCHED',
  'OUT_FOR_DELIVERY', 'DELIVERY_FAILED', 'DELIVERED', 'PARTIALLY_DELIVERED', 'RETURNED_TO_ORIGIN', 'CANCELLED',
]

export default function Dashboard() {
  const { staff, can } = useSession()
  const { data } = useAsync(() => adminApi.dashboard(), [])
  if (!data) return <Spinner />
  const k = data.kpis

  return (
    <div className="space-y-5">
      <PageHeader title={`Good day, ${staff?.name.split(' ')[0]}`} sub="Today at Dhaka Central. Figures exclude cancelled and unpaid bKash orders." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Orders today" value={k.ordersToday} to="/admin/orders" />
        <Kpi label="Order value, 7 days" value={money(k.gmv7dPaisa)} />
        <Kpi label="Deadline breaches" value={k.deadlineBreaches} tone={k.deadlineBreaches ? 'bad' : undefined} hint="5-day city / 10-day other" to={can('reports') ? '/reports/sla' : undefined} />
        <Kpi label="Pending approvals" value={k.pendingApprovals} tone={k.pendingApprovals ? 'warn' : undefined} to="/admin/approvals" />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="To verify (COD)" value={k.awaitingVerification} to={can('orders.verify') ? '/ops/verify' : undefined} tone={k.awaitingVerification ? 'warn' : undefined} />
        <Kpi label="To pack" value={k.toPack} to={can('ops.packing') ? '/ops/packing' : undefined} />
        <Kpi label="To dispatch" value={k.toDispatch} to={can('ops.dispatch') ? '/ops/delivery' : undefined} />
        <Kpi label="On the road" value={k.onTheRoad} to={can('ops.dispatch') ? '/ops/delivery' : undefined} />
        <Kpi label="Open returns" value={k.returnsOpen} to="/admin/returns" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <DailyOrdersChart daily={data.daily} />
        <section className="card p-4">
          <h2 className="mb-3 text-sm font-semibold">Orders by status</h2>
          <ul className="space-y-1.5 text-sm">
            {PIPELINE.filter((s) => data.byStatus[s]).map((s) => (
              <li key={s} className="flex justify-between">
                <Link to={`/admin/orders?status=${s}`} className="text-slate-600 hover:text-brand-700">{STATUS_LABEL[s]}</Link>
                <span className="font-semibold tabular-nums">{data.byStatus[s]}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Low-stock variants" value={k.lowStock} tone={k.lowStock ? 'warn' : undefined} hint="At or below reorder level" to={can('inventory.view') ? '/inventory?low=1' : undefined} />
        <Kpi label="COD held by couriers" value={money(k.codWithCourierPaisa)} hint="Awaiting settlement file" to={can('cod.settle') ? '/finance/cod' : undefined} />
      </div>
    </div>
  )
}
