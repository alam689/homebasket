import { adminApi, cardLabel, type CourierId, type Order, type Refund } from '@hb/shared'
import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Alert, ConfirmDialog, Empty, Modal, PageHeader, Spinner, useAction } from '../components/ui'
import { courierName, dt, money, payLabel, toPaisa } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useSession } from '../state/session'

interface QueueItem {
  order: Order
  returnId?: string
  amountPaisa: number
  reason: string
}

export function Refunds() {
  const { can } = useSession()
  const { data, reload } = useAsync(() => adminApi.refundQueue(), [])
  const [item, setItem] = useState<QueueItem | null>(null)
  if (!data) return <Spinner />

  return (
    <div className="space-y-6">
      <PageHeader title="Refunds" sub="Finance initiates; a different person approves under Approvals. Homebusket bears any refund charge." />
      <section>
        <h2 className="mb-2 text-sm font-semibold">Refunds due</h2>
        <div className="card overflow-x-auto">
          {!data.queue.length ? <Empty>Nothing to refund.</Empty> : (
            <table className="w-full text-sm">
              <thead><tr><th className="th">Order</th><th className="th">Why</th><th className="th">Paid by</th><th className="th text-right">Amount</th><th className="th" /></tr></thead>
              <tbody>
                {data.queue.map((q) => (
                  <tr key={q.order.id + (q.returnId ?? '')}>
                    <td className="td"><Link className="text-brand-800 hover:underline" to={`/admin/orders/${q.order.id}`}>{q.order.number}</Link><span className="block text-xs text-slate-500">{q.order.customerMobile}</span></td>
                    <td className="td">{q.reason}</td>
                    <td className="td">{payLabel(q.order)}</td>
                    <td className="td text-right font-semibold tabular-nums">{money(q.amountPaisa)}</td>
                    <td className="td text-right">{can('refunds.initiate') && <button type="button" className="btn-primary px-2 py-1 text-xs" onClick={() => setItem(q)}>Initiate refund</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Refund history</h2>
        <RefundTable refunds={data.refunds} />
      </section>
      {item && <InitiateDialog item={item} onClose={() => setItem(null)} onDone={() => { setItem(null); reload() }} />}
    </div>
  )
}

function RefundTable({ refunds }: { refunds: Refund[] }) {
  if (!refunds.length) return <div className="card"><Empty>No refunds yet.</Empty></div>
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr><th className="th">Refund</th><th className="th">Order</th><th className="th">Method</th><th className="th text-right">Amount</th><th className="th">Status</th></tr></thead>
        <tbody>
          {refunds.map((r) => (
            <tr key={r.id}>
              <td className="td">{r.id}<span className="block text-xs text-slate-500">{dt(r.createdAt)}</span></td>
              <td className="td"><Link className="text-brand-800 hover:underline" to={`/admin/orders/${r.orderId}`}>{r.orderNumber}</Link>{r.returnId && <span className="block text-xs text-slate-500">Return {r.returnId}</span>}</td>
              <td className="td">{r.method}{r.account && <span className="block font-mono text-xs text-slate-500">{r.account}</span>}</td>
              <td className="td text-right tabular-nums">{money(r.amountPaisa)}</td>
              <td className={`td text-xs font-semibold ${r.status === 'PAID' ? 'text-brand-700' : r.status === 'REJECTED' ? 'text-slate-500' : 'text-amber-700'}`}>{r.status === 'PENDING_APPROVAL' ? 'Awaiting approval' : r.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const METHOD_LABEL: Record<Refund['method'], string> = { BKASH: 'bKash', CARD: 'Back to the card', BANK: 'Bank transfer', CASH: 'Cash (rider)' }

function InitiateDialog({ item, onClose, onDone }: { item: QueueItem; onClose: () => void; onDone: () => void }) {
  const run = useAction()
  const [amount, setAmount] = useState(String(item.amountPaisa / 100))
  const paidCard = item.order.paymentMethod === 'CARD' && item.order.card ? cardLabel(item.order.card) : ''
  const [method, setMethodRaw] = useState<Refund['method']>(paidCard ? 'CARD' : 'BKASH')
  const [account, setAccount] = useState(paidCard || (item.order.paymentMethod === 'BKASH' ? item.order.customerMobile : ''))
  // Card refunds go back to the card that paid; other methods need an account typed in.
  const setMethod = (m: Refund['method']) => {
    setMethodRaw(m)
    if (m === 'CARD') setAccount(paidCard)
    else if (account === paidCard) setAccount(m === 'BKASH' ? item.order.customerMobile : '')
  }
  const [reviewing, setReviewing] = useState(false)
  const amountPaisa = toPaisa(amount)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setReviewing(true)
  }
  const send = () => run(() => adminApi.initiateRefund({ orderId: item.order.id, returnId: item.returnId, amountPaisa, method, account }), 'Refund sent for approval', onDone)
  return (
    <Modal title={`Refund ${item.order.number}`} onClose={onClose}>
      {reviewing && (
        <ConfirmDialog
          title="Send this refund for approval?"
          rows={[
            { label: 'Order', value: item.order.number },
            { label: 'Customer', value: item.order.customerMobile },
            { label: 'Reason', value: item.reason },
            { label: 'Amount due', value: money(item.amountPaisa) },
            { label: 'Refund amount', value: money(amountPaisa), warn: amountPaisa !== item.amountPaisa },
            { label: 'Pay via', value: METHOD_LABEL[method] + (method !== 'CASH' ? ` to ${account}` : '') },
          ]}
          warning={amountPaisa !== item.amountPaisa ? 'The refund amount differs from the amount due.' : 'A second person must approve before the refund is paid.'}
          confirmLabel="Send for approval"
          onCancel={() => setReviewing(false)}
          onConfirm={send}
        />
      )}
      <form onSubmit={submit} className="space-y-3 text-sm">
        <p>{item.reason}. Due: <b>{money(item.amountPaisa)}</b>.</p>
        <div className="grid grid-cols-2 gap-3">
          <label><span className="label">Amount (৳)</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
          <label>
            <span className="label">Refund method</span>
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value as Refund['method'])}>
              {paidCard && <option value="CARD">Back to the card</option>}
              <option value="BKASH">bKash</option>
              <option value="BANK">Bank transfer</option>
              <option value="CASH">Cash (rider)</option>
            </select>
          </label>
        </div>
        {method !== 'CASH' && <label className="block"><span className="label">{method === 'BKASH' ? 'bKash number' : method === 'CARD' ? 'Card' : 'Bank account / routing'}</span><input className="input font-mono" value={account} onChange={(e) => setAccount(e.target.value)} readOnly={method === 'CARD'} required /></label>}
        <Alert tone="info">You cannot approve your own refund. It goes to Approvals for a second person.</Alert>
        <div className="flex gap-2"><button className="btn-primary">Send for approval</button><button type="button" className="btn-outline" onClick={onClose}>Close</button></div>
      </form>
    </Modal>
  )
}

export function CodSettlement() {
  const run = useAction()
  const { data, reload } = useAsync(() => adminApi.codSettlement(), [])
  const [courier, setCourier] = useState<CourierId>('PATHAO')
  const [selected, setSelected] = useState<string[]>([])
  const [ref, setRef] = useState('')
  const [amount, setAmount] = useState('')

  const forCourier = useMemo(() => (data?.pending ?? []).filter((o) => o.courier?.provider === courier), [data, courier])
  if (!data) return <Spinner />
  const totals = (['OWN', 'PATHAO', 'STEADFAST', 'REDX'] as const).map((c) => ({ c, n: data.pending.filter((o) => o.courier?.provider === c).length, amt: data.pending.filter((o) => o.courier?.provider === c).reduce((s, o) => s + (o.codCollectedPaisa ?? 0), 0) }))
  const sel = forCourier.filter((o) => selected.includes(o.id))
  const selTotal = sel.reduce((n, o) => n + (o.codCollectedPaisa ?? 0), 0)

  return (
    <div className="space-y-6">
      <PageHeader title="COD settlement" sub="Cash collected at the door is confirmed only when the courier’s settlement file arrives. Match the file line by line." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {totals.map((t) => (
          <button key={t.c} type="button" onClick={() => { setCourier(t.c); setSelected([]) }} className={`card p-4 text-left ${courier === t.c ? 'border-brand-600 ring-2 ring-brand-100' : ''}`}>
            <p className="text-xs font-semibold uppercase text-slate-500">{courierName[t.c]}</p>
            <p className="text-xl font-bold tabular-nums">{money(t.amt)}</p>
            <p className="text-xs text-slate-500">{t.n} order(s) unsettled</p>
          </button>
        ))}
      </div>
      <section className="card overflow-x-auto">
        {!forCourier.length ? <Empty>No unsettled COD with {courierName[courier]}.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr><th className="th w-8"><input type="checkbox" checked={sel.length === forCourier.length} onChange={(e) => setSelected(e.target.checked ? forCourier.map((o) => o.id) : [])} aria-label="Select all" /></th><th className="th">Order</th><th className="th">Tracking</th><th className="th">Delivered</th><th className="th text-right">Collected</th></tr></thead>
            <tbody>
              {forCourier.map((o) => (
                <tr key={o.id}>
                  <td className="td"><input type="checkbox" checked={selected.includes(o.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, o.id] : s.filter((x) => x !== o.id)))} aria-label={o.number} /></td>
                  <td className="td"><Link className="text-brand-800 hover:underline" to={`/admin/orders/${o.id}`}>{o.number}</Link></td>
                  <td className="td font-mono text-xs">{o.courier?.trackingId}</td>
                  <td className="td">{dt([...o.history].reverse().find((h) => h.status === 'DELIVERED' || h.status === 'PARTIALLY_DELIVERED')?.at)}</td>
                  <td className="td text-right tabular-nums">{money(o.codCollectedPaisa ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {sel.length > 0 && (
        <form
          className="card flex flex-wrap items-end gap-3 p-4 text-sm"
          onSubmit={async (e) => {
            e.preventDefault()
            await run(() => adminApi.settleCod(courier, selected, ref, toPaisa(amount)), 'Settlement posted', () => { setSelected([]); setRef(''); setAmount(''); reload() })
          }}
        >
          <p className="w-full">{sel.length} order(s) selected · expected <b>{money(selTotal)}</b></p>
          <label><span className="label">Settlement reference</span><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="STL-2026-0002" required /></label>
          <label><span className="label">Amount in file (৳)</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
          <button className="btn-primary">Post settlement</button>
        </form>
      )}
      <section>
        <h2 className="mb-2 text-sm font-semibold">Posted settlements</h2>
        <div className="card overflow-x-auto">
          {!data.settlements.length ? <Empty>None yet.</Empty> : (
            <table className="w-full text-sm">
              <thead><tr><th className="th">Reference</th><th className="th">Courier</th><th className="th">Posted</th><th className="th text-right">Orders</th><th className="th text-right">Amount</th></tr></thead>
              <tbody>
                {data.settlements.map((s) => (
                  <tr key={s.id}><td className="td font-mono text-xs">{s.reference}</td><td className="td">{courierName[s.courier]}</td><td className="td">{dt(s.at)}</td><td className="td text-right">{s.orderIds.length}</td><td className="td text-right tabular-nums">{money(s.amountPaisa)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  )
}
