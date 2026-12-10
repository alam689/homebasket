import { cardLabel, formatMoney, type Order, type Paisa } from '@hb/shared'

export const money = (p: Paisa) => formatMoney(p, 'en')

export function dt(iso: string | undefined, withTime = true) {
  if (!iso) return '—'
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }),
  }).format(new Date(iso))
}

export function ago(iso: string | undefined) {
  if (!iso) return '—'
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (Math.abs(m) < 60) return m >= 0 ? `${m}m ago` : `in ${-m}m`
  const h = Math.round(m / 60)
  if (Math.abs(h) < 48) return h >= 0 ? `${h}h ago` : `in ${-h}h`
  const d = Math.round(h / 24)
  return d >= 0 ? `${d}d ago` : `in ${-d}d`
}

/** Parse a taka amount typed by staff into integer paisa. */
export function toPaisa(taka: string): number {
  const n = Number(taka.replace(/[,৳\s]/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) : NaN
}

export const courierName: Record<string, string> = {
  OWN: 'Own rider',
  PATHAO: 'Pathao',
  STEADFAST: 'Steadfast',
  REDX: 'RedX',
}

export const roleName: Record<string, string> = {
  SUPER_ADMIN: 'Super admin',
  MANAGER: 'Manager',
  WAREHOUSE: 'Warehouse',
  DISPATCH: 'Dispatch',
  FINANCE: 'Finance',
  SUPPORT: 'Support',
}

/** How an order is paid: "bKash", "Visa debit •••• 1111", "Cash on delivery". */
export function payLabel(o: Pick<Order, 'paymentMethod' | 'card'>, short = false) {
  if (o.paymentMethod === 'BKASH') return 'bKash'
  if (o.paymentMethod === 'CARD') return o.card ? cardLabel(o.card) : 'Card'
  return short ? 'COD' : 'Cash on delivery'
}
