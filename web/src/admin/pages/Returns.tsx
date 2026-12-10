import { adminApi, type ReturnRequest } from '@hb/shared'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ConfirmDialog, Empty, Modal, PageHeader, Spinner, useAction } from '../components/ui'
import { dt, money, payLabel } from '../lib/format'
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
  const [deciding, setDeciding] = useState<{ ret: ReturnRequest; approve: boolean } | null>(null)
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
                    <td className="td"><Link to={`/admin/orders/${r.orderId}`} className="text-brand-800 hover:underline">{r.orderNumber}</Link><span className="block text-xs text-slate-500">{o && payLabel(o, true)}</span></td>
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
                          <button type="button" className="btn-primary px-2 py-1 text-xs" onClick={() => setDeciding({ ret: r, approve: true })}>Approve</button>{' '}
                          <button type="button" className="btn-danger px-2 py-1 text-xs" onClick={() => setDeciding({ ret: r, approve: false })}>Reject</button>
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
      {deciding && (() => {
        const { ret: r, approve } = deciding
        const o = orders?.find((x) => x.id === r.orderId)
        return (
          <ConfirmDialog
            title={`${approve ? 'Approve' : 'Reject'} return ${r.id}?`}
            rows={[
              { label: 'Order', value: r.orderNumber },
              { label: 'Customer', value: o?.customerMobile ?? '—' },
              { label: 'Requested', value: dt(r.createdAt) },
              { label: 'Items', value: r.items.map((i) => <span key={i.variantId} className="block">{i.name.en} × {i.qty}</span>) },
              { label: 'Reason', value: r.reason + (r.note ? ` · ${r.note}` : '') },
              { label: 'Refund if accepted', value: money(r.refundPaisa) },
              { label: 'Paid by', value: o ? payLabel(o) : '—' },
            ]}
            warning={approve ? 'The customer is told to send the items back. Arrange pickup; the refund is decided after inspection.' : 'The customer keeps the items and gets no refund. They see your reason.'}
            note={approve ? { label: 'Note' } : { label: 'Reason for rejecting', required: true, placeholder: 'Outside the 7-day return window' }}
            confirmLabel={approve ? 'Approve return' : 'Reject return'}
            danger={!approve}
            onCancel={() => setDeciding(null)}
            onConfirm={(note) =>
              run(() => adminApi.decideReturn(r.id, approve, note), approve ? 'Return approved. Arrange pickup.' : 'Return rejected', () => {
                setDeciding(null)
                reload()
              })
            }
          />
        )
      })()}
      {receiving && <InspectDialog ret={receiving} onClose={() => setReceiving(null)} onDone={() => { setReceiving(null); reload() }} />}
    </div>
  )
}

function InspectDialog({ ret, onClose, onDone }: { ret: ReturnRequest; onClose: () => void; onDone: () => void }) {
  const run = useAction()
  const [dec, setDec] = useState(() => Object.fromEntries(ret.items.map((i) => [i.variantId, { restock: ret.reason === 'DAMAGED' || ret.reason === 'EXPIRED' ? 0 : i.qty, damaged: ret.reason === 'DAMAGED' || ret.reason === 'EXPIRED' ? i.qty : 0 }])))
  const [reviewing, setReviewing] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setReviewing(true)
  }
  return (
    <Modal title={`Inspect return ${ret.id}`} onClose={onClose}>
      {reviewing && (
        <ConfirmDialog
          title="Confirm inspection?"
          intro="Restocked units go back on sale now. Damaged units are recorded as damaged stock."
          rows={ret.items.map((i) => ({ label: i.name.en, value: `${dec[i.variantId].restock} restock · ${dec[i.variantId].damaged} damaged`, warn: dec[i.variantId].damaged > 0 }))}
          warning="This cannot be undone from here. Finance refunds the customer next."
          confirmLabel="Confirm inspection"
          onCancel={() => setReviewing(false)}
          onConfirm={() => run(() => adminApi.receiveReturn(ret.id, dec), 'Return received', onDone)}
        />
      )}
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
