import { adminApi, productPhotos, type Product, type StockRow, type Variant } from '@hb/shared'
import { useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, ConfirmDialog, Empty, Modal, PageHeader, Spinner, useAction, Thumb } from '../components/ui'
import { dt, money, toPaisa } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useSession } from '../state/session'

interface Row {
  product: Product
  variant: Variant
  stock: StockRow
  available: number
}

export default function Inventory() {
  const { can } = useSession()
  const [params, setParams] = useSearchParams()
  const low = params.get('low') === '1'
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [dialog, setDialog] = useState<{ kind: 'receive' | 'adjust'; row: Row } | null>(null)
  const { data, reload } = useAsync(() => adminApi.inventory(), [])

  const rows = useMemo(() => {
    let xs = (data?.rows ?? []) as Row[]
    if (low) xs = xs.filter((r) => r.available <= r.stock.reorderLevel)
    if (cat) xs = xs.filter((r) => r.product.categoryId === cat)
    const s = q.trim().toLowerCase()
    if (s) xs = xs.filter((r) => r.variant.sku.toLowerCase().includes(s) || r.product.name.en.toLowerCase().includes(s) || r.product.name.bn.includes(s))
    return xs
  }, [data, low, cat, q])

  if (!data) return <Spinner />
  const value = (data.rows as Row[]).reduce((n, r) => n + r.stock.onHand * r.stock.avgCostPaisa, 0)

  return (
    <div>
      <PageHeader
        title="Stock"
        sub={<>Dhaka Central · stock value {money(value)} at weighted-average cost. Available = on hand − reserved. Damaged units are held apart.</>}
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" placeholder="SKU or product" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name.en}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={low} onChange={(e) => setParams(e.target.checked ? { low: '1' } : {})} /> Low stock only
        </label>
      </div>
      <div className="card overflow-x-auto">
        {!rows.length ? <Empty>No matching stock.</Empty> : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Product</th><th className="th">SKU</th><th className="th text-right">On hand</th>
                <th className="th text-right">Reserved</th><th className="th text-right">Available</th><th className="th text-right">Damaged</th>
                <th className="th text-right">Reorder at</th><th className="th text-right">Avg cost</th><th className="th text-right">Price</th><th className="th" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isLow = r.available <= r.stock.reorderLevel
                const margin = r.stock.avgCostPaisa ? Math.round(((r.variant.pricePaisa - r.stock.avgCostPaisa) / r.variant.pricePaisa) * 100) : null
                return (
                  <tr key={r.variant.id} className="hover:bg-slate-50">
                    <td className="td"><Thumb image={r.product.image} photo={productPhotos(r.product)[0]} bg={r.product.bg} />{r.product.name.en}<span className="block text-xs text-slate-500">{r.variant.label.en}{!r.product.active && ' · inactive'}</span></td>
                    <td className="td font-mono text-xs">{r.variant.sku}</td>
                    <td className="td text-right tabular-nums">{r.stock.onHand}</td>
                    <td className="td text-right tabular-nums text-slate-500">{r.stock.reserved}</td>
                    <td className={`td text-right font-semibold tabular-nums ${r.available === 0 ? 'text-red-700' : isLow ? 'text-amber-700' : ''}`}>
                      {r.available}{isLow && <span className="ml-1 text-xs">{r.available === 0 ? '✕' : '⚠'}</span>}
                    </td>
                    <td className={`td text-right tabular-nums ${r.stock.damaged ? 'text-red-700' : 'text-slate-400'}`}>{r.stock.damaged}</td>
                    <td className="td text-right tabular-nums text-slate-500">{r.stock.reorderLevel}</td>
                    <td className="td text-right tabular-nums">{money(r.stock.avgCostPaisa)}</td>
                    <td className="td text-right tabular-nums">
                      {money(r.variant.pricePaisa)}
                      {margin !== null && <span className={`block text-xs ${margin < 0 ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{margin}% margin</span>}
                    </td>
                    <td className="td whitespace-nowrap text-right">
                      {can('inventory.receive') && <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setDialog({ kind: 'receive', row: r })}>Receive</button>}{' '}
                      {can('inventory.adjust') && <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setDialog({ kind: 'adjust', row: r })}>Adjust</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {dialog?.kind === 'receive' && <ReceiveDialog row={dialog.row} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload() }} />}
      {dialog?.kind === 'adjust' && <AdjustDialog row={dialog.row} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload() }} />}
    </div>
  )
}

function ReceiveDialog({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const run = useAction()
  const [qty, setQty] = useState('')
  const [cost, setCost] = useState(String(row.stock.avgCostPaisa / 100 || ''))
  const [ref, setRef] = useState('')
  const q = Number(qty)
  const c = toPaisa(cost)
  const newAvg = q > 0 && c > 0 ? Math.round((row.stock.onHand * row.stock.avgCostPaisa + q * c) / (row.stock.onHand + q)) : null
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    await run(() => adminApi.receiveStock(row.variant.id, q, c, ref), `Received ${q} × ${row.variant.sku}`, onDone)
  }
  return (
    <Modal title={`Goods receipt · ${row.variant.sku}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <p>{row.product.name.en} · {row.variant.label.en}. On hand {row.stock.onHand} at {money(row.stock.avgCostPaisa)}.</p>
        <div className="grid grid-cols-2 gap-3">
          <label><span className="label">Quantity received</span><input className="input" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} required /></label>
          <label><span className="label">Unit cost (৳)</span><input className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} required /></label>
        </div>
        <label className="block"><span className="label">Supplier invoice / GRN reference</span><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="GRN-2026-0142" /></label>
        {newAvg !== null && <p className="text-xs text-slate-500">New weighted-average cost: <b>{money(newAvg)}</b></p>}
        <div className="flex gap-2"><button className="btn-primary">Post receipt</button><button type="button" className="btn-outline" onClick={onClose}>Close</button></div>
      </form>
    </Modal>
  )
}

function AdjustDialog({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const run = useAction()
  const [bucket, setBucket] = useState<'onHand' | 'damaged'>('onHand')
  const [delta, setDelta] = useState('')
  const [reason, setReason] = useState('')
  const [reorder, setReorder] = useState(String(row.stock.reorderLevel))
  const [reviewing, setReviewing] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setReviewing(true)
  }
  const d = Number(delta)
  const cur = bucket === 'onHand' ? row.stock.onHand : row.stock.damaged
  return (
    <Modal title={`Adjust stock · ${row.variant.sku}`} onClose={onClose}>
      {reviewing && (
        <ConfirmDialog
          title="Send this adjustment for approval?"
          rows={[
            { label: 'Product', value: `${row.product.name.en} · ${row.variant.label.en}` },
            { label: 'SKU', value: row.variant.sku },
            { label: 'Bucket', value: bucket === 'onHand' ? 'On hand' : 'Damaged' },
            { label: 'Quantity', value: `${cur} → ${cur + d} (${d > 0 ? '+' : ''}${d})`, warn: bucket === 'onHand' && cur + d < row.stock.reserved },
            { label: 'Value at average cost', value: money(Math.abs(d) * row.stock.avgCostPaisa) },
            { label: 'Reason', value: reason },
          ]}
          warning="Stock does not change until a second person approves."
          confirmLabel="Send for approval"
          onCancel={() => setReviewing(false)}
          onConfirm={() => run(() => adminApi.requestAdjustment(row.variant.id, bucket, d, reason), 'Adjustment sent for approval', onDone)}
        />
      )}
      <form onSubmit={submit} className="space-y-3 text-sm">
        <Alert tone="info">Stock adjustments need a second person’s approval before they change stock.</Alert>
        <p>On hand {row.stock.onHand} · reserved {row.stock.reserved} · damaged {row.stock.damaged}</p>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="label">Bucket</span>
            <select className="input" value={bucket} onChange={(e) => setBucket(e.target.value as 'onHand' | 'damaged')}>
              <option value="onHand">On hand (count correction)</option>
              <option value="damaged">Damaged (−n writes off)</option>
            </select>
          </label>
          <label><span className="label">Change (+/−)</span><input className="input" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="-2" required /></label>
        </div>
        <label className="block"><span className="label">Reason</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Cycle count variance" required /></label>
        <div className="flex gap-2"><button className="btn-primary">Request approval</button><button type="button" className="btn-outline" onClick={onClose}>Close</button></div>
      </form>
      <form
        className="mt-5 flex items-end gap-2 border-t border-slate-200 pt-4 text-sm"
        onSubmit={async (e) => {
          e.preventDefault()
          await run(() => adminApi.setReorderLevel(row.variant.id, Number(reorder)), 'Reorder level saved', onDone)
        }}
      >
        <label className="flex-1"><span className="label">Reorder level (no approval needed)</span><input className="input" type="number" min={0} value={reorder} onChange={(e) => setReorder(e.target.value)} /></label>
        <button className="btn-outline">Save</button>
      </form>
    </Modal>
  )
}

const MOVE_LABEL: Record<string, string> = {
  RECEIPT: 'Receipt', ADJUSTMENT: 'Adjustment', SALE: 'Sale (dispatch)', RETURN_RESTOCK: 'Return restock', DAMAGE: 'To damaged', WRITE_OFF: 'Write-off',
}

export function Movements() {
  const { data } = useAsync(() => adminApi.inventory(), [])
  const { data: staff } = useAsync(() => adminApi.staffList(), [])
  const [type, setType] = useState('')
  if (!data) return <Spinner />
  const sku = (vid: string) => (data.rows as Row[]).find((r) => r.variant.id === vid)
  const rows = data.movements.filter((m) => !type || m.type === type)
  return (
    <div>
      <PageHeader title="Stock movements" sub="Every change to on-hand or damaged stock, newest first." />
      <select className="input mb-3 w-auto" value={type} onChange={(e) => setType(e.target.value)}>
        <option value="">All types</option>
        {Object.entries(MOVE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className="th">When</th><th className="th">Type</th><th className="th">SKU</th><th className="th text-right">Qty</th><th className="th text-right">Unit cost</th><th className="th">Reference</th><th className="th">By</th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="td whitespace-nowrap">{dt(m.at)}</td>
                <td className="td">{MOVE_LABEL[m.type]}</td>
                <td className="td"><span className="font-mono text-xs">{sku(m.variantId)?.variant.sku}</span><span className="block text-xs text-slate-500">{sku(m.variantId)?.product.name.en}</span></td>
                <td className={`td text-right font-semibold tabular-nums ${m.qty < 0 ? 'text-red-700' : 'text-brand-700'}`}>{m.qty > 0 ? '+' : ''}{m.qty}</td>
                <td className="td text-right tabular-nums">{m.unitCostPaisa ? money(m.unitCostPaisa) : '—'}</td>
                <td className="td text-xs">{m.ref}</td>
                <td className="td text-xs">{staff?.find((s) => s.id === m.by)?.name ?? m.by}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
