import { adminApi, areaById, districtById, handoverState, upazilaById, zoneById } from '@hb/shared'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { OrderActionBar } from '../components/OrderActions'
import { Alert, OrderSla, PageHeader, PaymentBadge, SlaBadge, Spinner, STATUS_LABEL, StatusBadge, Thumb } from '../components/ui'
import { courierName, dt, money, payLabel } from '../lib/format'
import { useAsync } from '../lib/useAsync'

export default function OrderDetail() {
  const { id = '' } = useParams()
  const { data, error, reload } = useAsync(() => adminApi.orderDetail(id), [id])
  const { data: staff } = useAsync(() => adminApi.staffList(), [])
  const [note, setNote] = useState('')

  if (error) return <Alert tone="error">{error.message}</Alert>
  if (!data) return <Spinner />
  const { order: o, customer, returns, refunds, customerOrderCount, blacklisted } = data
  const who = (sid: string) => staff?.find((s) => s.id === sid)?.name ?? sid
  const a = o.address
  const live = (l: (typeof o.lines)[number]) => l.qty - l.cancelledQty

  return (
    <div className="space-y-4">
      <PageHeader
        title={o.number}
        sub={<>Placed {dt(o.createdAt)} · <Link to="/admin/orders" className="underline">All orders</Link></>}
        actions={<OrderActionBar order={o} onDone={reload} />}
      />

      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={o.status} packed={o.packed} />
        <span className="text-sm text-slate-600">{payLabel(o)}</span>
        <PaymentBadge status={o.paymentStatus} />
        {blacklisted && <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">Customer blocked from COD</span>}
      </div>

      {o.status === 'AWAITING_PAYMENT' && <Alert tone="warn">Waiting for the customer’s {o.paymentMethod === 'CARD' ? 'card' : 'bKash'} payment. Stock is held until {dt(o.holdExpiresAt)}.</Alert>}
      {(o.refundDuePaisa ?? 0) > 0 && o.paymentStatus === 'REFUND_PENDING' && (
        <Alert tone="warn">Refund due: {money(o.refundDuePaisa!)}. Finance initiates it under Refunds; a second person approves.</Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          <section className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="th">Item</th><th className="th">SKU</th><th className="th text-right">Price</th>
                  <th className="th text-right">Qty</th><th className="th text-right">Picked</th><th className="th text-right">Cancelled</th>
                  <th className="th text-right">Delivered</th><th className="th text-right">Returned</th><th className="th text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {o.lines.map((l) => (
                  <tr key={l.variantId}>
                    <td className="td"><Thumb image={l.image} photo={l.photo} bg={l.bg} />{l.name.en}<span className="block text-xs text-slate-500">{l.name.bn} · {l.variantLabel.en}</span></td>
                    <td className="td font-mono text-xs">{l.sku}</td>
                    <td className="td text-right tabular-nums">{money(l.unitPricePaisa)}</td>
                    <td className="td text-right">{l.qty}</td>
                    <td className="td text-right">{l.pickedQty ?? '—'}</td>
                    <td className={`td text-right ${l.cancelledQty ? 'font-semibold text-red-700' : ''}`}>{l.cancelledQty}</td>
                    <td className="td text-right">{l.deliveredQty}</td>
                    <td className="td text-right">{l.returnedQty}</td>
                    <td className="td text-right font-semibold tabular-nums">{money(l.unitPricePaisa * live(l))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="ml-auto max-w-xs space-y-1 p-4 text-sm">
              <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{money(o.subtotalPaisa)}</dd></div>
              {o.discountPaisa > 0 && <div className="flex justify-between"><dt>Discount {o.couponCode && `(${o.couponCode})`}</dt><dd className="tabular-nums">−{money(o.discountPaisa)}</dd></div>}
              <div className="flex justify-between"><dt>Delivery</dt><dd className="tabular-nums">{money(o.deliveryFeePaisa)}</dd></div>
              <div className="flex justify-between border-t border-slate-200 pt-1 font-bold"><dt>Total</dt><dd className="tabular-nums">{money(o.totalPaisa)}</dd></div>
              {o.codCollectedPaisa !== undefined && <div className="flex justify-between text-slate-600"><dt>COD collected</dt><dd className="tabular-nums">{money(o.codCollectedPaisa)}</dd></div>}
            </dl>
          </section>

          <section className="card p-4">
            <h2 className="mb-3 text-sm font-semibold">History</h2>
            <ol className="space-y-2 border-l-2 border-slate-200 pl-4 text-sm">
              {[...o.history].reverse().map((h, i) => (
                <li key={i}>
                  <span className="font-medium">{STATUS_LABEL[h.status]}</span>
                  <span className="text-xs text-slate-500"> · {dt(h.at)}{h.note ? ` · ${h.note}` : ''}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="card p-4">
            <h2 className="mb-3 text-sm font-semibold">Internal notes</h2>
            <ul className="mb-3 space-y-2 text-sm">
              {(o.notes ?? []).map((n, i) => (
                <li key={i} className="rounded-md bg-slate-50 px-3 py-2">
                  {n.text}
                  <span className="block text-xs text-slate-500">{who(n.by)} · {dt(n.at)}</span>
                </li>
              ))}
              {!o.notes?.length && <li className="text-slate-500">No notes.</li>}
            </ul>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault()
                if (!note.trim()) return
                await adminApi.addNote(o.id, note.trim())
                setNote('')
                reload()
              }}
            >
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note for the team (not visible to the customer)" />
              <button className="btn-outline">Add</button>
            </form>
          </section>
        </div>

        <aside className="space-y-4 text-sm">
          <section className="card space-y-1 p-4">
            <h2 className="mb-1 font-semibold">Customer</h2>
            <p>{customer?.name ?? a.recipientName}</p>
            <p><a href={`tel:${o.customerMobile}`} className="text-brand-700">{o.customerMobile}</a></p>
            <p className="text-xs text-slate-500">{customerOrderCount} order(s) in total</p>
          </section>
          <section className="card space-y-1 p-4">
            <h2 className="mb-1 font-semibold">Delivery</h2>
            <p>{a.recipientName} · {a.mobile}</p>
            <p className="text-slate-600">{a.line}, {areaById(a.areaId)?.name.en}, {upazilaById(a.upazilaId)?.name.en}, {districtById(a.districtId)?.name.en}</p>
            <p className="text-xs text-slate-500">{zoneById(o.zoneId)?.name.en}</p>
            <dl className="mt-2 space-y-1 border-t border-slate-100 pt-2">
              <div className="flex justify-between"><dt>Deadline</dt><dd>{dt(o.deliveryDeadline)} <OrderSla order={o} /></dd></div>
              {o.handoverDeadline && <div className="flex justify-between"><dt>Handover by</dt><dd>{dt(o.handoverDeadline)} <SlaBadge state={handoverState(o)} /></dd></div>}
              {o.courier && <div className="flex justify-between"><dt>Courier</dt><dd>{courierName[o.courier.provider]} {o.courier.trackingId}</dd></div>}
              <div className="flex justify-between"><dt>Attempts</dt><dd>{o.deliveryAttempts}</dd></div>
              {o.proofOfDelivery && <div className="flex justify-between"><dt>Proof</dt><dd>{o.proofOfDelivery}</dd></div>}
            </dl>
          </section>
          {(returns.length > 0 || refunds.length > 0) && (
            <section className="card space-y-2 p-4">
              <h2 className="font-semibold">Returns and refunds</h2>
              {returns.map((r) => <p key={r.id}>Return {r.id}: {r.status} · {money(r.refundPaisa)}</p>)}
              {refunds.map((r) => <p key={r.id}>Refund {r.id}: {r.status} · {money(r.amountPaisa)} via {r.method}</p>)}
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
