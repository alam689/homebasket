import { adminApi, type ReturnRequest } from '@hb/shared'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Empty, Modal, PageHeader, Spinner, useAction } from '../components/ui'
import { dt, money } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useSession } from '../state/session'

const TONE: Record<ReturnRequest['status'], string> = {
  REQUESTED: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-sky-100 text-sky-800',
  REJECTED: 'bg-slate-200 text-slate-600',
  RECEIVED: 'bg-indigo-100 text-indigo-800',
  REFUNDED: 'bg-brand-100 text-brand-800',
}

export default function Returns() {
  const { can } = useSession()
  const run = useAction()
  const { data, reload } = useAsync(() => adminApi.listReturns(), [])
  const { data: orders } = useAsync(() => adminApi.listOrders(), [])
  const [receiving, setReceiving] = useState<ReturnRequest | null>(null)
  if (!data) return <Spinner />

  return (
    <div>
      <PageHeader title="Customer returns" sub="Customer returns of delivered goods. Undelivered parcels coming back are handled under Operations › Returned goods." />
      <div className="card overflow-x-auto">
        {!data.length ? <Empty>No return requests.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr><th className="th">Return</th><th className="th">Order</th><th className="th">Items</th><th className="th">Reason</th><th className="th text-right">Refund</th><th className="th">Status</th><th className="th">Actions</th></tr></thead>
            <tbody>
              {data.map((r) => {
                const o = orders?.find((x) => x.id === r.orderId)
                return (
                  <tr key={r.id}>
                    <td className="td">{r.id}<span className="block text-xs text-slate-500">{dt(r.createdAt)}</span></td>
                    <td className="td"><Link to={`/orders/${r.orderId}`} className="text-brand-800 hover:underline">{r.orderNumber}</Link><span className="block text-xs text-slate-500">{o?.paymentMethod}</span></td>
                    <td className="td text-xs">
                      {r.items.map((i) => (
                        <span key={i.variantId} className="block">
                          {i.name.en} × {i.qty}
                          {i.restockQty !== undefined && <span className="text-slate-500"> (restock {i.restockQty}, damaged {i.damagedQty})</span>}
                        </span>
                      ))}
                    </td>
                    <td className="td text-xs">{r.reason}<span className="block whitespace-pre-line text-slate-500">{r.note}</span></td>
                    <td className="td text-right tabular-nums">{money(r.refundPaisa)}</td>
                    <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[r.status]}`}>{r.status}</span></td>
                    <td className="td whitespace-nowrap">
                      {r.status === 'REQUESTED' && can('returns.manage') && (
                        <>
                          <button type="button" className="btn-primary px-2 py-1 text-xs" onClick={() => run(() => adminApi.decideReturn(r.id, true, ''), 'Return approved. Arrange pickup.', reload)}>Approve</button>{' '}
                          <button type="button" className="btn-danger px-2 py-1 text-xs" onClick={() => { const n = prompt('Reason for rejecting?'); if (n) void run(() => adminApi.decideReturn(r.id, false, n), 'Return rejected', reload) }}>Reject</button>
                        </>
                      )}
                      {r.status === 'APPROVED' && can('returns.manage') && <button type="button" className="btn-primary px-2 py-1 text-xs" onClick={() => setReceiving(r)}>Receive & inspect</button>}
                      {r.status === 'RECEIVED' && <span className="text-xs text-slate-500">{r.refundId ? 'Refund awaiting approval' : 'Awaiting refund (Finance)'}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {receiving && <InspectDialog ret={receiving} onClose={() => setReceiving(null)} onDone={() => { setReceiving(null); reload() }} />}
    </div>
  )
}

function InspectDialog({ ret, onClose, onDone }: { ret: ReturnRequest; onClose: () => void; onDone: () => void }) {
  const run = useAction()
  const [dec, setDec] = useState(() => Object.fromEntries(ret.items.map((i) => [i.variantId, { restock: ret.reason === 'DAMAGED' || ret.reason === 'EXPIRED' ? 0 : i.qty, damaged: ret.reason === 'DAMAGED' || ret.reason === 'EXPIRED' ? i.qty : 0 }])))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    await run(() => adminApi.receiveReturn(ret.id, dec), 'Return received', onDone)
  }
  return (
    <Modal title={`Inspect return ${ret.id}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <table className="w-full">
          <thead><tr><th className="th">Item</th><th className="th text-right">Qty</th><th className="th text-right">Restock</th><th className="th text-right">Damaged</th></tr></thead>
          <tbody>
            {ret.items.map((i) => (
              <tr key={i.variantId}>
                <td className="td">{i.name.en}</td>
                <td className="td text-right">{i.qty}</td>
                <td className="td text-right"><input type="number" min={0} max={i.qty} className="input w-16 text-right" value={dec[i.variantId].restock}
                  onChange={(e) => { const r = Math.max(0, Math.min(i.qty, Number(e.target.value))); setDec((d) => ({ ...d, [i.variantId]: { restock: r, damaged: i.qty - r } })) }} /></td>
                <td className="td text-right">{dec[i.variantId].damaged}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-500">Restock and refund are separate decisions: a damaged item can still be refunded in full.</p>
        <div className="flex gap-2"><button className="btn-primary">Confirm inspection</button><button type="button" className="btn-outline" onClick={onClose}>Close</button></div>
      </form>
    </Modal>
  )
}
