import { photoUrl, slaState, type Order, type OrderStatus, type PaymentStatus, type SlaState } from '@hb/shared'
import { useEffect, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../state/toast'

export const STATUS_LABEL: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'Awaiting payment',
  PAYMENT_FAILED: 'Payment failed',
  AWAITING_VERIFICATION: 'Awaiting verification',
  CONFIRMED: 'Confirmed',
  PACKING: 'Packing',
  DISPATCHED: 'Dispatched',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  PARTIALLY_DELIVERED: 'Partially delivered',
  DELIVERY_FAILED: 'Delivery failed',
  RETURNED_TO_ORIGIN: 'Returned to origin',
  CANCELLED: 'Cancelled',
}

const STATUS_TONE: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'bg-amber-100 text-amber-800',
  PAYMENT_FAILED: 'bg-red-100 text-red-800',
  AWAITING_VERIFICATION: 'bg-amber-100 text-amber-800',
  CONFIRMED: 'bg-sky-100 text-sky-800',
  PACKING: 'bg-sky-100 text-sky-800',
  DISPATCHED: 'bg-indigo-100 text-indigo-800',
  OUT_FOR_DELIVERY: 'bg-indigo-100 text-indigo-800',
  DELIVERED: 'bg-brand-100 text-brand-800',
  PARTIALLY_DELIVERED: 'bg-teal-100 text-teal-800',
  DELIVERY_FAILED: 'bg-red-100 text-red-800',
  RETURNED_TO_ORIGIN: 'bg-slate-200 text-slate-700',
  CANCELLED: 'bg-slate-200 text-slate-600',
}

export function StatusBadge({ status, packed }: { status: OrderStatus; packed?: boolean }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[status]}`}>
      {status === 'PACKING' && packed ? 'Packed' : STATUS_LABEL[status]}
    </span>
  )
}

export const PAYMENT_LABEL: Record<PaymentStatus, string> = {
  UNPAID: 'Unpaid',
  PAID: 'Paid',
  FAILED: 'Failed',
  COD_PENDING: 'COD due',
  COD_WITH_COURIER: 'COD with courier',
  COD_COLLECTED: 'COD settled',
  REFUND_PENDING: 'Refund due',
  REFUNDED: 'Refunded',
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const tone = ['PAID', 'COD_COLLECTED', 'REFUNDED'].includes(status)
    ? 'text-brand-700'
    : ['FAILED', 'REFUND_PENDING'].includes(status)
      ? 'text-red-700'
      : status === 'COD_WITH_COURIER'
        ? 'text-amber-700'
        : 'text-slate-500'
  return <span className={`whitespace-nowrap text-xs font-semibold ${tone}`}>{PAYMENT_LABEL[status]}</span>
}

const SLA_STYLE: Record<SlaState, string> = {
  OK: 'text-slate-500',
  AT_RISK: 'font-semibold text-amber-700',
  BREACHED: 'font-semibold text-red-700',
  MET: 'text-brand-700',
  'N/A': 'text-slate-400',
}
const SLA_TEXT: Record<SlaState, string> = { OK: 'On track', AT_RISK: '⚠ At risk', BREACHED: '✕ Breached', MET: '✓ Met', 'N/A': '—' }

export function SlaBadge({ state }: { state: SlaState }) {
  return <span className={`whitespace-nowrap text-xs ${SLA_STYLE[state]}`}>{SLA_TEXT[state]}</span>
}

export function OrderSla({ order }: { order: Order }) {
  return <SlaBadge state={slaState(order)} />
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-slate-500">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Spinner() {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
      Loading…
    </div>
  )
}

export function Alert({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'success'; children: ReactNode }) {
  const cls = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    warn: 'border-amber-200 bg-amber-50 text-amber-900',
    error: 'border-red-200 bg-red-50 text-red-800',
    success: 'border-brand-200 bg-brand-50 text-brand-900',
  }[tone]
  return <div className={`rounded-md border px-3 py-2 text-sm ${cls}`}>{children}</div>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-12 text-center text-sm text-slate-500">{children}</div>
}

/** Open modals, innermost last: Escape closes only the top one. */
const openModals: object[] = []

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const [self] = useState(() => ({}))
  useEffect(() => {
    openModals.push(self)
    return () => {
      openModals.splice(openModals.indexOf(self), 1)
    }
  }, [self])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openModals[openModals.length - 1] === self && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, self])
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-16" onMouseDown={onClose}>
      <div role="dialog" aria-modal aria-label={title} className={`card w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} shadow-xl`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="font-semibold">{title}</h2>
          <button type="button" className="text-xl leading-none text-slate-400 hover:text-slate-700" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export interface ConfirmRow {
  label: string
  value: ReactNode
  /** Highlight a figure the person should check, such as a price below cost. */
  warn?: boolean
}

/**
 * Second step before anything that creates or decides an approval: show exactly what will
 * happen and ask for an explicit confirm. Render it beside a form, never inside one.
 */
export function ConfirmDialog({ title, intro, rows, warning, note, confirmLabel, danger, onConfirm, onCancel }: {
  title: string
  intro?: ReactNode
  rows: ConfirmRow[]
  warning?: ReactNode
  /** Ask for a note; required notes block confirm until filled in. */
  note?: { label: string; required?: boolean; placeholder?: string }
  confirmLabel: string
  danger?: boolean
  onConfirm: (note: string) => Promise<unknown> | void
  onCancel: () => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const blocked = busy || (!!note?.required && !text.trim())
  const go = async () => {
    if (blocked) return
    setBusy(true)
    try {
      await onConfirm(text.trim())
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={title} onClose={busy ? () => {} : onCancel}>
      <div className="space-y-3 text-sm">
        {intro && <p>{intro}</p>}
        <dl className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {rows.map((r) => (
            <div key={r.label} className={`grid grid-cols-[11rem_1fr] gap-2 px-3 py-1.5 ${r.warn ? 'bg-red-50' : ''}`}>
              <dt className="text-slate-500">{r.label}</dt>
              <dd className={`font-medium ${r.warn ? 'text-red-700' : 'text-slate-900'}`}>{r.value}</dd>
            </div>
          ))}
        </dl>
        {warning && <Alert tone="warn">{warning}</Alert>}
        {note && (
          <label className="block">
            <span className="label">{note.label}{note.required ? '' : ' (optional)'}</span>
            <textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={note.placeholder} autoFocus />
          </label>
        )}
        <div className="flex gap-2">
          <button type="button" className={danger ? 'btn-danger' : 'btn-primary'} disabled={blocked} onClick={go}>{busy ? 'Working…' : confirmLabel}</button>
          <button type="button" className="btn-outline" disabled={busy} onClick={onCancel}>Go back</button>
        </div>
      </div>
    </Modal>
  )
}

/** Run an admin action: show errors as a toast, success message, then refresh. */
export function useAction() {
  const toast = useToast()
  return async <T,>(fn: () => Promise<T>, ok?: string, after?: (r: T) => void): Promise<T | undefined> => {
    try {
      const r = await fn()
      if (ok) toast(ok)
      after?.(r)
      return r
    } catch (e) {
      toast((e as Error).message, 'error')
      return undefined
    }
  }
}

export function Kpi({ label, value, hint, tone, to }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'warn' | 'bad'; to?: string }) {
  const body = (
    <>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone === 'bad' ? 'text-red-700' : tone === 'warn' ? 'text-amber-700' : 'text-slate-900'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </>
  )
  return to ? (
    <Link to={to} className="card block p-4 hover:border-brand-500">
      {body}
    </Link>
  ) : (
    <div className="card p-4">{body}</div>
  )
}

/** Product thumbnail: the photo when there is one, else the emoji on its tile colour. */
export function Thumb({ image, photo, bg, size = 'sm' }: { image: string; photo?: string; bg: string; size?: 'sm' | 'md' }) {
  const cls = size === 'md' ? 'size-8 text-base' : 'size-6 text-sm'
  return (
    <span className={`mr-2 inline-flex shrink-0 items-center justify-center overflow-hidden rounded align-middle ${cls}`} style={{ background: bg }} aria-hidden>
      {photo ? <img src={photoUrl(photo)} alt="" className="h-full w-full bg-white object-cover" /> : image}
    </span>
  )
}

/** A password field with a Show/Hide button, so the person can check what they typed. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <input {...props} type={shown ? 'text' : 'password'} className={`input pr-16 ${props.className ?? ''}`} />
      <button type="button" className="absolute inset-y-0 right-0 px-3 text-xs font-semibold text-navy-700 hover:text-navy-900"
        aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown(!shown)}>
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  )
}
