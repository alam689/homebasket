import { useState, type FormEvent } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { Alert, ProductImage, QtyStepper, Spinner } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { useAsync } from '../lib/useAsync'
import { useAuth } from '../state/auth'
import type { ReturnReason, ReturnRequest as RR } from '@hb/shared'

const REASONS: ReturnReason[] = ['SIZE', 'DAMAGED', 'WRONG_ITEM', 'QUALITY', 'EXPIRED', 'OTHER']

export default function ReturnRequest() {
  const { id = '' } = useParams()
  const { t, L, money } = useI18n()
  const { customer, ready } = useAuth()
  const { data: order } = useAsync(() => (customer ? api.getOrder(id) : Promise.resolve(undefined)), [id, customer?.mobile])
  const [qty, setQty] = useState<Record<string, number>>({})
  const [reason, setReason] = useState<ReturnReason>('DAMAGED')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState<RR>()
  const [busy, setBusy] = useState(false)

  if (!ready) return <Spinner />
  if (!customer) return <Navigate to="/login" replace />
  if (!order) return <Spinner />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setDone(
        await api.createReturn(
          order.id,
          Object.entries(qty).map(([variantId, n]) => ({ variantId, qty: n })),
          reason,
          note,
        ),
      )
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <Alert tone="success">{t('return.done', { a: money(done.refundPaisa) })}</Alert>
        <Link to="/orders" className="btn-primary">{t('nav.orders')}</Link>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold">{t('return.title')} · {order.number}</h1>
      <Alert>{t('return.window')}</Alert>
      <div className="card divide-y divide-slate-100">
        {order.lines.filter((l) => l.deliveredQty > 0).map((l) => (
          <div key={l.variantId} className="flex items-center gap-4 p-4 text-sm">
            <ProductImage image={l.image} bg={l.bg} size="sm" />
            <div className="flex-1">
              <p className="font-medium">{L(l.name)}</p>
              <p className="text-xs text-slate-500">{L(l.variantLabel)} · {money(l.unitPricePaisa)}</p>
            </div>
            <div className="text-right">
              <span className="label">{t('return.qty')}</span>
              <QtyStepper value={qty[l.variantId] ?? 0} max={l.deliveredQty} onChange={(n) => setQty((q) => ({ ...q, [l.variantId]: Math.max(0, n) }))} />
            </div>
          </div>
        ))}
      </div>
      <label className="block">
        <span className="label">{t('return.reason')}</span>
        <select className="input" value={reason} onChange={(e) => setReason(e.target.value as ReturnReason)}>
          {REASONS.map((r) => <option key={r} value={r}>{t(`return.reason.${r}`)}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="label">{t('return.note')}</span>
        <textarea className="input min-h-24" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <button className="btn-primary" disabled={busy || !Object.values(qty).some((n) => n > 0)}>{t('return.submit')}</button>
    </form>
  )
}
