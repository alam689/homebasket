import { adminApi, CUSTOMER_CANCELLABLE, MAX_DELIVERY_ATTEMPTS, type CourierId, type Order } from '@hb/shared'
import { useState, type FormEvent } from 'react'
import { courierName, money } from '../lib/format'
import { useSession } from '../state/session'
import { Alert, Modal, useAction, Thumb } from './ui'

type Kind = 'verify' | 'cancel' | 'pack' | 'dispatch' | 'deliver' | 'rto' | 'receive'

const live = (l: Order['lines'][number]) => l.qty - l.cancelledQty

/** Which actions the signed-in role may take on this order right now. */
export function useOrderActions(o: Order) {
  const { can } = useSession()
  const acts: { kind: Kind | 'startPacking' | 'outForDelivery'; label: string; primary?: boolean; danger?: boolean }[] = []
  if (o.status === 'AWAITING_VERIFICATION' && can('orders.verify')) acts.push({ kind: 'verify', label: 'Verify by call', primary: true })
  if (o.status === 'CONFIRMED' && can('ops.packing')) acts.push({ kind: 'startPacking', label: 'Start packing', primary: true })
  if (o.status === 'PACKING' && !o.packed && can('ops.packing')) acts.push({ kind: 'pack', label: 'Record pick', primary: true })
  if (o.status === 'PACKING' && o.packed && can('ops.dispatch')) acts.push({ kind: 'dispatch', label: 'Hand to courier', primary: true })
  if ((o.status === 'DISPATCHED' || o.status === 'DELIVERY_FAILED') && can('ops.dispatch') && o.deliveryAttempts < MAX_DELIVERY_ATTEMPTS)
    acts.push({ kind: 'outForDelivery', label: o.status === 'DELIVERY_FAILED' ? 'Reattempt delivery' : 'Out for delivery', primary: true })
  if (o.status === 'OUT_FOR_DELIVERY' && can('ops.dispatch')) acts.push({ kind: 'deliver', label: 'Record outcome', primary: true })
  if (o.status === 'DELIVERY_FAILED' && can('ops.dispatch')) acts.push({ kind: 'rto', label: 'Return to origin' })
  if (o.pendingReceipt?.length && can('ops.packing')) acts.push({ kind: 'receive', label: 'Receive returned goods', primary: true })
  if (CUSTOMER_CANCELLABLE.includes(o.status) && can('orders.manage')) acts.push({ kind: 'cancel', label: 'Cancel order', danger: true })
  return acts
}

/** Buttons for every allowed action plus the dialogs behind them. */
export function OrderActionBar({ order, onDone, compact }: { order: Order; onDone: (o: Order) => void; compact?: boolean }) {
  const acts = useOrderActions(order)
  const [open, setOpen] = useState<Kind | null>(null)
  const run = useAction()
  const [busy, setBusy] = useState(false)

  const direct = async (kind: 'startPacking' | 'outForDelivery') => {
    setBusy(true)
    await run(
      () => (kind === 'startPacking' ? adminApi.startPacking(order.id) : adminApi.outForDelivery(order.id)),
      kind === 'startPacking' ? `${order.number}: packing started` : `${order.number}: out for delivery`,
      onDone,
    )
    setBusy(false)
  }

  const done = (o: Order) => {
    setOpen(null)
    onDone(o)
  }

  if (!acts.length) return compact ? <span className="text-xs text-slate-400">—</span> : null

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {acts.map((a) => (
          <button
            key={a.kind}
            type="button"
            disabled={busy}
            className={`${a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : 'btn-outline'} ${compact ? 'px-2 py-1 text-xs' : ''}`}
            onClick={() => (a.kind === 'startPacking' || a.kind === 'outForDelivery' ? direct(a.kind) : setOpen(a.kind))}
          >
            {a.label}
          </button>
        ))}
      </div>
      {open === 'verify' && <VerifyDialog order={order} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'cancel' && <CancelDialog order={order} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'pack' && <PackDialog order={order} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'dispatch' && <DispatchDialog order={order} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'deliver' && <DeliveryDialog order={order} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'rto' && <RtoDialog order={order} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'receive' && <ReceiveDialog order={order} onClose={() => setOpen(null)} onDone={done} />}
    </>
  )
}

interface DialogProps {
  order: Order
  onClose: () => void
  onDone: (o: Order) => void
}

function useSubmit(fn: () => Promise<Order>, ok: string, onDone: (o: Order) => void) {
  const run = useAction()
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    await run(fn, ok, onDone)
    setBusy(false)
  }
  return { busy, submit }
}

function Lines({ order }: { order: Order }) {
  return (
    <ul className="mb-4 divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
      {order.lines.filter((l) => live(l) > 0).map((l) => (
        <li key={l.variantId} className="flex justify-between px-3 py-2">
          <span><Thumb image={l.image} photo={l.photo} bg={l.bg} />{l.name.en} <span className="text-slate-500">· {l.variantLabel.en}</span></span>
          <span className="font-semibold">× {live(l)}</span>
        </li>
      ))}
    </ul>
  )
}

function VerifyDialog({ order, onClose, onDone }: DialogProps) {
  const [note, setNote] = useState('')
  const { busy, submit } = useSubmit(() => adminApi.verifyByCall(order.id, note), `${order.number} confirmed`, onDone)
  return (
    <Modal title={`Verify ${order.number}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <p>
          Call <a className="font-semibold text-brand-700" href={`tel:${order.customerMobile}`}>{order.customerMobile}</a> and confirm the order,
          address and COD amount of <b>{money(order.totalPaisa)}</b>.
        </p>
        <Lines order={order} />
        <label className="block">
          <span className="label">Call note</span>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Confirmed, deliver after 5 pm" />
        </label>
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>Customer confirmed</button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
        <p className="text-xs text-slate-500">Customer did not confirm? Cancel the order with a reason instead.</p>
      </form>
    </Modal>
  )
}

function CancelDialog({ order, onClose, onDone }: DialogProps) {
  const [reason, setReason] = useState('')
  const { busy, submit } = useSubmit(() => adminApi.cancelOrder(order.id, reason), `${order.number} cancelled`, onDone)
  return (
    <Modal title={`Cancel ${order.number}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <p>Reserved stock is released. {order.paymentStatus === 'PAID' && <b>A refund of {money(order.totalPaisa)} will be due.</b>}</p>
        <label className="block">
          <span className="label">Reason (visible to the customer)</span>
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)} required>
            <option value="">Select…</option>
            <option>Customer could not be reached</option>
            <option>Customer requested cancellation</option>
            <option>Suspected fraud</option>
            <option>Item unavailable</option>
            <option>Address outside delivery area</option>
          </select>
        </label>
        <div className="flex gap-2">
          <button className="btn-danger" disabled={busy}>Cancel order</button>
          <button type="button" className="btn-outline" onClick={onClose}>Keep order</button>
        </div>
      </form>
    </Modal>
  )
}

function PackDialog({ order, onClose, onDone }: DialogProps) {
  const lines = order.lines.filter((l) => live(l) > 0)
  const [picks, setPicks] = useState<Record<string, number>>(() => Object.fromEntries(lines.map((l) => [l.variantId, live(l)])))
  const short = lines.reduce((n, l) => n + live(l) - (picks[l.variantId] ?? 0), 0)
  const { busy, submit } = useSubmit(() => adminApi.completePacking(order.id, picks), `${order.number} packed`, onDone)
  return (
    <Modal title={`Pick list ${order.number}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4 text-sm">
        <table className="w-full">
          <thead>
            <tr><th className="th">Item</th><th className="th">SKU</th><th className="th text-right">Ordered</th><th className="th text-right">Picked</th></tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.variantId}>
                <td className="td"><Thumb image={l.image} photo={l.photo} bg={l.bg} />{l.name.en} <span className="text-slate-500">· {l.variantLabel.en}</span></td>
                <td className="td font-mono text-xs">{l.sku}</td>
                <td className="td text-right">{live(l)}</td>
                <td className="td text-right">
                  <input
                    type="number"
                    min={0}
                    max={live(l)}
                    className={`input w-20 text-right ${(picks[l.variantId] ?? 0) < live(l) ? 'border-amber-500' : ''}`}
                    value={picks[l.variantId] ?? 0}
                    onChange={(e) => setPicks((p) => ({ ...p, [l.variantId]: Math.max(0, Math.min(live(l), Number(e.target.value))) }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {short > 0 && (
          <Alert tone="warn">
            {short} unit(s) short. They will be cancelled and their reservation released.
            {order.paymentMethod === 'BKASH' ? ' A partial refund becomes due.' : ' The COD amount is reduced.'}
          </Alert>
        )}
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>Mark packed</button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  )
}

function DispatchDialog({ order, onClose, onDone }: DialogProps) {
  const [courier, setCourier] = useState<CourierId>(order.zoneId === 'z-dhaka' ? 'OWN' : 'STEADFAST')
  const [tracking, setTracking] = useState('')
  const { busy, submit } = useSubmit(() => adminApi.dispatch(order.id, courier, tracking), `${order.number} dispatched`, onDone)
  return (
    <Modal title={`Hand ${order.number} to courier`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {order.handoverDeadline && <Alert tone="info">Prepaid order: hand over by {new Date(order.handoverDeadline).toLocaleString('en-GB')}.</Alert>}
        <label className="block">
          <span className="label">Courier</span>
          <select className="input" value={courier} onChange={(e) => setCourier(e.target.value as CourierId)}>
            {(['OWN', 'PATHAO', 'STEADFAST', 'REDX'] as const).map((c) => <option key={c} value={c}>{courierName[c]}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Tracking / consignment ID {courier === 'OWN' && '(optional)'}</span>
          <input className="input font-mono" value={tracking} onChange={(e) => setTracking(e.target.value)} required={courier !== 'OWN'} />
        </label>
        <p className="text-xs text-slate-500">Dispatch turns the reservation into a stock deduction.</p>
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>Dispatch</button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  )
}

function DeliveryDialog({ order, onClose, onDone }: DialogProps) {
  const lines = order.lines.filter((l) => live(l) > 0)
  const [type, setType] = useState<'DELIVERED' | 'PARTIAL' | 'FAILED'>('DELIVERED')
  const [proof, setProof] = useState<'OTP' | 'PHOTO'>('OTP')
  const [reason, setReason] = useState('')
  const [accepted, setAccepted] = useState<Record<string, number>>(() => Object.fromEntries(lines.map((l) => [l.variantId, live(l)])))
  const { busy, submit } = useSubmit(
    () =>
      adminApi.recordDelivery(
        order.id,
        type === 'FAILED' ? { type, reason } : type === 'PARTIAL' ? { type, proof, accepted } : { type, proof },
      ),
    `${order.number}: outcome recorded`,
    onDone,
  )
  return (
    <Modal title={`Delivery outcome ${order.number}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2">
          {([['DELIVERED', 'Delivered in full'], ['PARTIAL', 'Partly accepted'], ['FAILED', 'Attempt failed']] as const).map(([k, label]) => (
            <label key={k} className={`cursor-pointer rounded-md border px-3 py-2 ${type === k ? 'border-brand-600 bg-brand-50 font-semibold' : 'border-slate-300'}`}>
              <input type="radio" className="sr-only" checked={type === k} onChange={() => setType(k)} />
              {label}
            </label>
          ))}
        </div>
        {type !== 'FAILED' && (
          <label className="block max-w-xs">
            <span className="label">Proof of delivery</span>
            <select className="input" value={proof} onChange={(e) => setProof(e.target.value as 'OTP' | 'PHOTO')}>
              <option value="OTP">Customer OTP</option>
              <option value="PHOTO">Photo</option>
            </select>
          </label>
        )}
        {type === 'PARTIAL' && (
          <table className="w-full">
            <thead><tr><th className="th">Item</th><th className="th text-right">Sent</th><th className="th text-right">Accepted</th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.variantId}>
                  <td className="td">{l.name.en} · {l.variantLabel.en}</td>
                  <td className="td text-right">{live(l)}</td>
                  <td className="td text-right">
                    <input type="number" min={0} max={live(l)} className="input w-20 text-right" value={accepted[l.variantId] ?? 0}
                      onChange={(e) => setAccepted((a) => ({ ...a, [l.variantId]: Math.max(0, Math.min(live(l), Number(e.target.value))) }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {type === 'FAILED' && (
          <label className="block">
            <span className="label">Reason</span>
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value)} required>
              <option value="">Select…</option>
              <option>Customer not reachable</option>
              <option>Customer asked to reschedule</option>
              <option>Customer refused the parcel</option>
              <option>Address not found</option>
            </select>
            <span className="mt-1 block text-xs text-slate-500">Attempt {order.deliveryAttempts} of {MAX_DELIVERY_ATTEMPTS}. After that, return to origin.</span>
          </label>
        )}
        {order.paymentMethod === 'COD' && type !== 'FAILED' && (
          <p className="text-xs text-slate-500">Cash stays “with courier” until the courier settlement file confirms it.</p>
        )}
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>Save outcome</button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  )
}

function RtoDialog({ order, onClose, onDone }: DialogProps) {
  const [reason, setReason] = useState('')
  const { busy, submit } = useSubmit(() => adminApi.returnToOrigin(order.id, reason), `${order.number} returning to warehouse`, onDone)
  return (
    <Modal title={`Return ${order.number} to origin`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <p>The courier brings the parcel back. The warehouse then receives and inspects it.</p>
        {order.paymentMethod === 'COD' && <Alert tone="warn">Refused COD orders count towards the customer’s COD block (2 strikes).</Alert>}
        {order.paymentStatus === 'PAID' && <Alert tone="info">Prepaid: the full amount becomes a refund due.</Alert>}
        <label className="block">
          <span className="label">Reason</span>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Refused at the door" required />
        </label>
        <div className="flex gap-2">
          <button className="btn-danger" disabled={busy}>Return to origin</button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  )
}

function ReceiveDialog({ order, onClose, onDone }: DialogProps) {
  const pending = order.pendingReceipt ?? []
  const [dec, setDec] = useState<Record<string, { restock: number; damaged: number }>>(() =>
    Object.fromEntries(pending.map((p) => [p.variantId, { restock: p.qty, damaged: 0 }])),
  )
  const { busy, submit } = useSubmit(() => adminApi.receiveReturnedGoods(order.id, dec), `${order.number}: goods received`, onDone)
  return (
    <Modal title={`Receive returned goods ${order.number}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4 text-sm">
        <table className="w-full">
          <thead><tr><th className="th">Item</th><th className="th text-right">Expected</th><th className="th text-right">Restock</th><th className="th text-right">Damaged</th></tr></thead>
          <tbody>
            {pending.map((p) => {
              const l = order.lines.find((x) => x.variantId === p.variantId)
              const d = dec[p.variantId]
              return (
                <tr key={p.variantId}>
                  <td className="td">{l?.name.en} · {l?.variantLabel.en}</td>
                  <td className="td text-right">{p.qty}</td>
                  <td className="td text-right">
                    <input type="number" min={0} max={p.qty} className="input w-20 text-right" value={d.restock}
                      onChange={(e) => { const r = Math.max(0, Math.min(p.qty, Number(e.target.value))); setDec((x) => ({ ...x, [p.variantId]: { restock: r, damaged: p.qty - r } })) }} />
                  </td>
                  <td className="td text-right tabular-nums">{d.damaged}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="text-xs text-slate-500">Restocked units return to sellable on-hand. Damaged units go to the damaged bucket for write-off.</p>
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>Confirm receipt</button>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
      </form>
    </Modal>
  )
}
