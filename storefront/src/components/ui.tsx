import type { ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import { isImageIcon, photoUrl, type OrderStatus, type PaymentStatus } from '@hb/shared'

/** A category icon: an emoji, or an uploaded image sized by className. */
export function CategoryIcon({ icon, className }: { icon: string; className: string }) {
  return isImageIcon(icon) ? <img src={icon} alt="" className={`inline-block object-contain align-[-0.15em] ${className}`} /> : <>{icon}</>
}

export function ProductImage({ image, photo, bg, size = 'md' }: { image: string; photo?: string; bg: string; size?: 'sm' | 'md' | 'lg' }) {
  const cls = { sm: 'h-14 w-14 text-2xl', md: 'aspect-square w-full text-6xl', lg: 'aspect-square w-full text-9xl' }[size]
  return (
    <div className={`flex items-center justify-center overflow-hidden rounded-lg ${cls}`} style={{ backgroundColor: bg }} aria-hidden>
      {photo || /^(https?:|\/|data:)/.test(image) ? <img src={photoUrl(photo ?? image)} alt="" className="h-full w-full bg-white object-cover" /> : image}
    </div>
  )
}

export function Spinner() {
  const { t } = useI18n()
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
      {t('common.loading')}
    </div>
  )
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-4 px-6 py-16 text-center text-slate-600">
      <p>{children}</p>
      {action}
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
  return <div className={`rounded-lg border px-4 py-3 text-sm ${cls}`}>{children}</div>
}

const statusTone: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'bg-amber-100 text-amber-800',
  PAYMENT_FAILED: 'bg-red-100 text-red-800',
  AWAITING_VERIFICATION: 'bg-amber-100 text-amber-800',
  CONFIRMED: 'bg-sky-100 text-sky-800',
  PACKING: 'bg-sky-100 text-sky-800',
  DISPATCHED: 'bg-indigo-100 text-indigo-800',
  OUT_FOR_DELIVERY: 'bg-indigo-100 text-indigo-800',
  DELIVERED: 'bg-brand-100 text-brand-800',
  PARTIALLY_DELIVERED: 'bg-brand-100 text-brand-800',
  DELIVERY_FAILED: 'bg-red-100 text-red-800',
  RETURNED_TO_ORIGIN: 'bg-slate-200 text-slate-700',
  CANCELLED: 'bg-slate-200 text-slate-700',
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  const { t } = useI18n()
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusTone[status]}`}>{t(`status.${status}`)}</span>
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const { t } = useI18n()
  const tone = status === 'PAID' || status === 'COD_COLLECTED' || status === 'COD_WITH_COURIER' || status === 'REFUNDED' ? 'text-brand-700' : status === 'FAILED' ? 'text-red-700' : 'text-slate-600'
  return <span className={`text-xs font-semibold ${tone}`}>{t(`pay.${status}`)}</span>
}

export function QtyStepper({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  const { num } = useI18n()
  return (
    <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white">
      <button type="button" className="h-8 w-8 text-lg text-slate-600 hover:bg-slate-100" onClick={() => onChange(value - 1)} aria-label="Decrease">
        −
      </button>
      <span className="w-8 text-center text-sm font-semibold" aria-live="polite">
        {num(value)}
      </span>
      <button
        type="button"
        className="h-8 w-8 text-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40"
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        aria-label="Increase"
      >
        +
      </button>
    </div>
  )
}
