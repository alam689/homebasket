import { adminApi, handoverState, type Order, type OrderStatus } from '@hb/shared'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { OrderActionBar } from '../components/OrderActions'
import { Empty, OrderSla, PageHeader, PaymentBadge, SlaBadge, Spinner, STATUS_LABEL, StatusBadge } from '../components/ui'
import { ago, courierName, money, payLabel } from '../lib/format'
import { useAsync } from '../lib/useAsync'

export default function Orders() {
  const [params, setParams] = useSearchParams()
  const status = (params.get('status') ?? '') as OrderStatus | ''
  const [q, setQ] = useState('')
  const [method, setMethod] = useState('')
  const { data, reload } = useAsync(() => adminApi.listOrders(), [])

  const rows = useMemo(() => {
    let xs = data ?? []
    if (status) xs = xs.filter((o) => o.status === status)
    if (method) xs = xs.filter((o) => o.paymentMethod === method)
    const s = q.trim().toLowerCase()
    if (s) xs = xs.filter((o) => o.number.toLowerCase().includes(s) || o.customerMobile.includes(s) || o.address.recipientName.toLowerCase().includes(s))
    return xs
  }, [data, status, method, q])

  if (!data) return <Spinner />

  return (
    <div>
      <PageHeader title="Orders" sub={`${rows.length} of ${data.length} orders`} />
      <div className="mb-3 flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Order no., mobile or name" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-auto" value={status} onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {})}>
          <option value="">All statuses</option>
          {(Object.keys(STATUS_LABEL) as OrderStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select className="input w-auto" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">All payment methods</option>
          <option value="COD">Cash on delivery</option>
          <option value="BKASH">bKash</option>
          <option value="CARD">Card (debit / credit)</option>
        </select>
      </div>
      <OrderTable orders={rows} onChange={reload} />
    </div>
  )
}

export function OrderTable({ orders, onChange, showActions = true }: { orders: Order[]; onChange: () => void; showActions?: boolean }) {
  if (!orders.length) return <div className="card"><Empty>No orders here.</Empty></div>
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="th">Order</th>
            <th className="th">Customer</th>
            <th className="th">Status</th>
            <th className="th text-right">Total</th>
            <th className="th">Payment</th>
            <th className="th">Deadline</th>
            {showActions && <th className="th">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => {
            const ho = handoverState(o)
            return (
              <tr key={o.id} className="hover:bg-slate-50">
                <td className="td">
                  <Link to={`/admin/orders/${o.id}`} className="font-semibold text-brand-800 hover:underline">{o.number}</Link>
                  <span className="block text-xs text-slate-500">{ago(o.createdAt)} · {o.lines.length} items</span>
                </td>
                <td className="td">
                  {o.address.recipientName}
                  <span className="block text-xs text-slate-500">{o.customerMobile}</span>
                </td>
                <td className="td">
                  <StatusBadge status={o.status} packed={o.packed} />
                  {o.courier && <span className="block pt-0.5 text-xs text-slate-500">{courierName[o.courier.provider]}</span>}
                  {!!o.pendingReceipt?.length && <span className="block pt-0.5 text-xs font-semibold text-amber-700">Goods to receive</span>}
                </td>
                <td className="td text-right font-semibold tabular-nums">{money(o.totalPaisa)}</td>
                <td className="td">
                  <span className="block text-xs text-slate-500">{payLabel(o, true)}</span>
                  <PaymentBadge status={o.paymentStatus} />
                </td>
                <td className="td">
                  <OrderSla order={o} />
                  {(ho === 'BREACHED' || ho === 'AT_RISK') && <span className="block text-xs">Handover: <SlaBadge state={ho} /></span>}
                </td>
                {showActions && <td className="td"><OrderActionBar order={o} onDone={onChange} compact /></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
