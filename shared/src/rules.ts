/**
 * Business rules that do not depend on where the data lives. Both implementations use them:
 * the in-browser demo (db.ts, customerApi.ts, adminApi.ts) and the API server (server/), so a
 * rule changed here changes in both.
 */
import { zoneById } from './data/locations'
import { formatMoney } from './money'
import { isImageIcon } from './media'
import {
  ApiError,
  type Approval,
  type ApprovalDetail,
  type Brand,
  type Category,
  type Order,
  type OrderStatus,
  type Permission,
  type Product,
  type Refund,
  type Role,
  type Slide,
  type Staff,
  type StaffInput,
  type StaffRecord,
  type StockRow,
  type Variant,
} from './types'

export const HOLD_MINUTES = 15
export const COD_LIMIT_PAISA = 10_000_00
export const RETURN_WINDOW_DAYS = 7
export const MAX_DELIVERY_ATTEMPTS = 3
export const DAY = 86_400_000
/** Customers refusing this many COD deliveries are blocked from COD. */
export const RTO_BLACKLIST_THRESHOLD = 2
/** Wrong passwords in a row before an account is locked, and for how long. */
export const MAX_FAILED_LOGINS = 5
export const LOCK_MINUTES = 15
export const BAD_LOGIN = 'Wrong email or password.'
/** Version of the terms and consent texts customers agree to. */
export const CONSENT_VERSION = '2026-12'

export const now = () => new Date().toISOString()
export const addMs = (ms: number, from = Date.now()) => new Date(from + ms).toISOString()

// ---------- order state machine ----------

/** Every allowed transition. Who may trigger each is enforced by the API layer. */
export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  AWAITING_PAYMENT: ['CONFIRMED', 'PAYMENT_FAILED', 'AWAITING_VERIFICATION', 'CANCELLED'],
  PAYMENT_FAILED: ['AWAITING_PAYMENT', 'CONFIRMED', 'AWAITING_VERIFICATION', 'CANCELLED'],
  AWAITING_VERIFICATION: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PACKING', 'CANCELLED'],
  PACKING: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'PARTIALLY_DELIVERED', 'DELIVERY_FAILED'],
  DELIVERY_FAILED: ['OUT_FOR_DELIVERY', 'RETURNED_TO_ORIGIN'],
  DELIVERED: [],
  PARTIALLY_DELIVERED: [],
  RETURNED_TO_ORIGIN: [],
  CANCELLED: [],
}

export const CUSTOMER_CANCELLABLE: OrderStatus[] = ['AWAITING_PAYMENT', 'PAYMENT_FAILED', 'AWAITING_VERIFICATION', 'CONFIRMED', 'PACKING']
/** Statuses that hold stock until holdExpiresAt. */
export const HELD_STATUSES: OrderStatus[] = ['AWAITING_PAYMENT', 'PAYMENT_FAILED', 'AWAITING_VERIFICATION']

export function transition(o: Order, to: OrderStatus, note?: string, at = now()) {
  if (!TRANSITIONS[o.status].includes(to)) {
    throw new ApiError('INVALID_TRANSITION', `Order cannot move from ${o.status} to ${to}.`)
  }
  o.status = to
  o.updatedAt = at
  o.history.push({ status: to, at, note })
}

/** Units of a line still wanted: ordered minus cancelled. */
export const liveQty = (l: Order['lines'][number]) => l.qty - l.cancelledQty

/** Confirm an order and start its legal delivery deadline (and the 48 h handover one if prepaid). */
export function confirm(o: Order, note?: string, at = now()) {
  transition(o, 'CONFIRMED', note, at)
  o.holdExpiresAt = undefined
  const sameCity = zoneById(o.zoneId)?.sameCity ?? false
  const t = Date.parse(at)
  o.deliveryDeadline = addMs((sameCity ? 5 : 10) * DAY, t)
  if (o.paymentStatus === 'PAID') o.handoverDeadline = addMs(2 * DAY, t)
}

/**
 * The order side of a cancellation: status, lines and payment. The caller releases the stock
 * reservation (see stockToRelease) where its data lives.
 */
export function cancelOrderFields(o: Order, reason: string) {
  transition(o, 'CANCELLED', reason)
  o.cancelReason = reason
  o.holdExpiresAt = undefined
  for (const l of o.lines) l.cancelledQty = l.qty
  if (o.paymentStatus === 'PAID') {
    o.paymentStatus = 'REFUND_PENDING'
    o.refundDuePaisa = o.totalPaisa
  } else if (o.paymentMethod === 'COD') o.paymentStatus = 'UNPAID'
}

/** Reserved units an order holds per variant: what a cancellation or dispatch releases. */
export function stockToRelease(o: Order): { variantId: string; qty: number }[] {
  return o.lines.map((l) => ({ variantId: l.variantId, qty: liveQty(l) })).filter((x) => x.qty > 0)
}

/** Mark an out-for-delivery order delivered, in full. */
export function deliverAll(o: Order, note: string, proof: 'OTP' | 'PHOTO', at = now()) {
  transition(o, 'DELIVERED', note, at)
  o.proofOfDelivery = proof
  for (const l of o.lines) l.deliveredQty = liveQty(l)
  if (o.paymentMethod === 'COD') {
    o.paymentStatus = 'COD_WITH_COURIER'
    o.codCollectedPaisa = o.totalPaisa
  }
}

/** Recompute order money after lines shrink. Returns the reduction in total. */
export function repriceAfterShrink(o: Order, keep: (l: Order['lines'][number]) => number): number {
  const before = o.totalPaisa
  const subtotal = o.lines.reduce((n, l) => n + l.unitPricePaisa * keep(l), 0)
  const discount = Math.min(o.discountPaisa, subtotal)
  const after = subtotal === 0 ? 0 : subtotal - discount + o.deliveryFeePaisa
  return before - after
}

/** Record money owed back to a prepaid customer. COD orders owe nothing back. */
export function addRefundDue(o: Order, amount: number) {
  if (amount <= 0 || o.paymentMethod === 'COD' || !['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(o.paymentStatus)) return
  o.refundDuePaisa = (o.refundDuePaisa ?? 0) + amount
  o.paymentStatus = 'REFUND_PENDING'
}

/** Packing result for one order: lines picked, units short, and what happens to the order. */
export function applyPicks(o: Order, picks: Record<string, number>, at = now()): { shortUnits: number; released: { variantId: string; qty: number }[] } {
  let shortUnits = 0
  const released: { variantId: string; qty: number }[] = []
  for (const l of o.lines) {
    const want = liveQty(l)
    const got = Math.max(0, Math.min(want, Math.floor(picks[l.variantId] ?? want)))
    if (got < want) {
      const short = want - got
      released.push({ variantId: l.variantId, qty: short })
      l.cancelledQty += short
      shortUnits += short
    }
    l.pickedQty = got
  }
  if (o.lines.every((l) => liveQty(l) === 0)) {
    // Nothing could be picked: cancel the order (its reservation is in `released`).
    o.lines.forEach((l) => (l.cancelledQty = l.qty))
    transition(o, 'CANCELLED', 'Out of stock at packing.', at)
    o.cancelReason = 'Out of stock at packing.'
    addRefundDue(o, o.totalPaisa)
    if (o.paymentMethod === 'COD') o.paymentStatus = 'UNPAID'
  } else {
    const reduction = shortUnits ? repriceAfterShrink(o, liveQty) : 0
    if (reduction > 0) {
      o.totalPaisa -= reduction
      o.subtotalPaisa = o.lines.reduce((n, l) => n + l.unitPricePaisa * liveQty(l), 0)
      o.discountPaisa = Math.min(o.discountPaisa, o.subtotalPaisa)
      addRefundDue(o, reduction)
    }
    o.packed = true
    o.updatedAt = at
    o.history.push({ status: 'PACKING', at, note: shortUnits ? `Packed with ${shortUnits} unit(s) short` : 'Packed, ready for dispatch' })
  }
  return { shortUnits, released }
}

export type DeliveryOutcome =
  | { type: 'DELIVERED'; proof: 'OTP' | 'PHOTO' }
  | { type: 'PARTIAL'; proof: 'OTP' | 'PHOTO'; accepted: Record<string, number> }
  | { type: 'FAILED'; reason: string }

/** Apply a delivery attempt's outcome to an out-for-delivery order. */
export function applyDeliveryOutcome(o: Order, outcome: DeliveryOutcome) {
  if (o.status !== 'OUT_FOR_DELIVERY') throw new ApiError('INVALID_STATE', 'Order is not out for delivery.')
  if (outcome.type === 'DELIVERED') {
    deliverAll(o, `Proof of delivery: ${outcome.proof}`, outcome.proof)
  } else if (outcome.type === 'FAILED') {
    if (!outcome.reason.trim()) throw new ApiError('REASON', 'Give a reason.')
    transition(o, 'DELIVERY_FAILED', outcome.reason)
  } else {
    const accepted = (l: Order['lines'][number]) => Math.max(0, Math.min(liveQty(l), Math.floor(outcome.accepted[l.variantId] ?? 0)))
    const total = o.lines.reduce((n, l) => n + accepted(l), 0)
    if (total === 0) throw new ApiError('PARTIAL', 'Nothing accepted: record a failed delivery instead.')
    const rejected = o.lines.map((l) => ({ variantId: l.variantId, qty: liveQty(l) - accepted(l) })).filter((x) => x.qty > 0)
    if (!rejected.length) throw new ApiError('PARTIAL', 'Everything accepted: record a full delivery instead.')
    transition(o, 'PARTIALLY_DELIVERED', `Customer rejected ${rejected.reduce((n, x) => n + x.qty, 0)} unit(s). Proof: ${outcome.proof}`)
    o.proofOfDelivery = outcome.proof
    const reduction = repriceAfterShrink(o, accepted)
    for (const l of o.lines) l.deliveredQty = accepted(l)
    o.pendingReceipt = rejected
    if (o.paymentMethod === 'COD') {
      o.paymentStatus = 'COD_WITH_COURIER'
      o.codCollectedPaisa = o.totalPaisa - reduction
    } else addRefundDue(o, reduction)
  }
}

export function orderNumber(seq: number, at = new Date()) {
  return `HB-${at.toISOString().slice(2, 7).replace('-', '')}-${String(seq).padStart(6, '0')}`
}

// ---------- pricing ----------

export const COUPONS: Record<string, { kind: 'percent' | 'freeDelivery'; value: number; minPaisa: number; capPaisa?: number }> = {
  WELCOME10: { kind: 'percent', value: 10, minPaisa: 500_00, capPaisa: 100_00 },
  FREEDEL: { kind: 'freeDelivery', value: 0, minPaisa: 1000_00 },
}

/** Totals for a cart subtotal: delivery fee for the zone, then the coupon. */
export function priceTotals(subtotal: number, zoneId?: string, coupon?: string) {
  let delivery = zoneId ? (zoneById(zoneId)?.feePaisa ?? 0) : 0
  let discount = 0
  let couponError: string | undefined
  const code = coupon?.trim().toUpperCase()
  if (code) {
    const c = COUPONS[code]
    if (!c) couponError = 'Invalid coupon code.'
    else if (subtotal < c.minPaisa) couponError = `Minimum order ৳${c.minPaisa / 100} for this coupon.`
    else if (c.kind === 'percent') discount = Math.min(Math.floor((subtotal * c.value) / 100), c.capPaisa ?? Infinity)
    else delivery = 0
  }
  return {
    subtotalPaisa: subtotal,
    discountPaisa: discount,
    deliveryFeePaisa: delivery,
    totalPaisa: subtotal - discount + delivery,
    couponCode: code && !couponError ? code : undefined,
    couponError,
  }
}

/** Why COD is refused, or null when allowed. */
export function codRefusal(blacklisted: boolean, totalPaisa: number): 'COD_BLOCKED' | 'COD_LIMIT' | null {
  if (blacklisted) return 'COD_BLOCKED'
  if (totalPaisa > COD_LIMIT_PAISA) return 'COD_LIMIT'
  return null
}

export const codRefusalMessage = (why: 'COD_BLOCKED' | 'COD_LIMIT') =>
  why === 'COD_LIMIT' ? 'Cash on delivery is limited to ৳10,000 per order.' : 'Cash on delivery is not available for this account.'

export const newOtpCode = () => String(Math.floor(100000 + Math.random() * 900000))
export const OTP_TTL_MS = 5 * 60_000

export const MOBILE_RE = /^01[3-9]\d{8}$/

export function requireMobile(mobile: string) {
  if (!MOBILE_RE.test(mobile)) throw new ApiError('INVALID_MOBILE', 'Enter a valid 11-digit Bangladeshi mobile number.')
}

/** When the order was delivered (fully or partly), for the return window. */
export const deliveredAt = (o: Order) => [...o.history].reverse().find((h) => h.status === 'DELIVERED' || h.status === 'PARTIALLY_DELIVERED')?.at

// ---------- staff ----------

export const PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: [
    'dashboard', 'orders.view', 'orders.manage', 'orders.verify', 'ops.packing', 'ops.dispatch', 'inventory.view',
    'inventory.receive', 'inventory.adjust', 'catalog.edit', 'returns.manage', 'refunds.initiate', 'cod.settle',
    'approvals.decide', 'customers.manage', 'reports', 'audit', 'staff.manage',
  ],
  MANAGER: [
    'dashboard', 'orders.view', 'orders.manage', 'orders.verify', 'inventory.view', 'catalog.edit', 'returns.manage',
    'approvals.decide', 'customers.manage', 'reports', 'audit',
  ],
  WAREHOUSE: ['dashboard', 'orders.view', 'ops.packing', 'inventory.view', 'inventory.receive', 'inventory.adjust'],
  DISPATCH: ['dashboard', 'orders.view', 'ops.dispatch'],
  FINANCE: ['dashboard', 'orders.view', 'refunds.initiate', 'cod.settle', 'approvals.decide', 'reports'],
  SUPPORT: ['dashboard', 'orders.view', 'orders.manage', 'orders.verify', 'returns.manage', 'customers.manage'],
}

export const can = (staff: Staff | null | undefined, p: Permission) => !!staff && PERMISSIONS[staff.role].includes(p)

/** A session is "<staff id>|<password stamp>": changing the password ends older sessions. */
export const sessionValue = (s: StaffRecord) => `${s.id}|${s.passwordStamp ?? ''}`

/** The staff record a session value still belongs to, or undefined if it no longer counts. */
export function sessionStaffOf<T extends StaffRecord>(value: string | null, find: (id: string) => T | undefined): T | undefined {
  const [id, stamp] = (value ?? '').split('|')
  const s = id ? find(id) : undefined
  return s && !s.disabled && stamp !== undefined && stamp === (s.passwordStamp ?? '') && s.passwordHash ? s : undefined
}

/** Check the signed-in staff member may act: no pending password change, and the permission. */
export function checkStaff<T extends Staff>(s: T | undefined, perm?: Permission): T {
  if (!s) throw new ApiError('UNAUTHENTICATED', 'Please sign in.')
  // A temporary password must be replaced first; changePassword checks the session itself.
  if (s.mustChangePassword) throw new ApiError('PASSWORD_CHANGE_REQUIRED', 'Set a new password first.')
  if (perm && !can(s, perm)) throw new ApiError('FORBIDDEN', `Your role (${s.role}) cannot do this.`)
  return s
}

/** Staff as the apps see them: without the password hash and lockout counters. */
export function publicStaff(s: StaffRecord): Staff {
  const { id, name, email, role, warehouseId, mustChangePassword, disabled } = s
  return { id, name, email, role, warehouseId, ...(mustChangePassword ? { mustChangePassword } : {}), ...(disabled ? { disabled } : {}) }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const ROLES: Role[] = ['SUPER_ADMIN', 'MANAGER', 'WAREHOUSE', 'DISPATCH', 'FINANCE', 'SUPPORT']

/** Check a staff form: trimmed name, lower-case email, valid role. The caller checks the email is unique. */
export function cleanStaffInput(input: StaffInput) {
  const name = input.name.trim()
  const email = input.email.trim().toLowerCase()
  if (!name) throw new ApiError('NAME', 'Enter the name.')
  if (!EMAIL_RE.test(email)) throw new ApiError('EMAIL', 'Enter a valid email address.')
  if (!ROLES.includes(input.role)) throw new ApiError('ROLE', 'Choose a role.')
  return { name, email, role: input.role }
}

export const emailTaken = (email: string) => new ApiError('EMAIL', `${email} is already used by another account.`)

export function lockedMessage(lockedUntil: string) {
  const until = new Date(lockedUntil).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return `Too many wrong passwords. Try again after ${until}.`
}

// ---------- catalog input ----------

export function cleanCategory(input: Category): Category {
  const c: Category = { id: input.id, slug: input.slug.trim(), name: { en: input.name.en.trim(), bn: input.name.bn.trim() }, icon: input.icon.trim() }
  if (!c.name.en || !c.name.bn) throw new ApiError('NAME', 'Enter the name in English and Bangla.')
  if (!c.icon) throw new ApiError('ICON', 'Enter an emoji or upload an image for the icon.')
  if (isImageIcon(c.icon) && c.icon.length > 200_000) throw new ApiError('ICON', 'Icon image is too large.')
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug)) throw new ApiError('SLUG', 'Slug may use only lowercase letters, digits and single hyphens.')
  return c
}

export function cleanBrand(input: Brand): Brand {
  const b: Brand = { id: input.id, name: { en: input.name.en.trim(), bn: input.name.bn.trim() } }
  if (!b.name.en || !b.name.bn) throw new ApiError('NAME', 'Enter the name in English and Bangla.')
  return b
}

export function cleanSlide(input: Slide): Slide {
  const title = { en: input.title.en.trim(), bn: input.title.bn.trim() }
  const subtitle = { en: input.subtitle.en.trim(), bn: input.subtitle.bn.trim() }
  const sl: Slide = {
    id: input.id,
    image: input.image.trim(),
    // Bangla falls back to English, so a slide never shows an empty line.
    title: { en: title.en, bn: title.bn || title.en },
    subtitle: { en: subtitle.en, bn: subtitle.bn || subtitle.en },
    link: input.link.trim(),
    active: !!input.active,
  }
  if (!sl.image) throw new ApiError('IMAGE', 'Upload an image for the slide.')
  if (sl.image.startsWith('data:') && sl.image.length > 1_500_000) throw new ApiError('IMAGE', 'Slide image is too large. Use one under 1 MB.')
  if (!sl.title.en) throw new ApiError('TITLE', 'Enter a title in English.')
  if (sl.link && !/^(\/|https?:\/\/)/.test(sl.link)) throw new ApiError('LINK', 'The link must start with / (a page in this shop) or https://.')
  return sl
}

/** Checks on a product form that need no other data: names, variants, SKUs within it, prices. */
export function checkProductInput(input: Product) {
  if (!input.name.en.trim() || !input.name.bn.trim()) throw new ApiError('NAME', 'Enter the name in English and Bangla.')
  if (!input.variants.length) throw new ApiError('VARIANTS', 'Add at least one variant.')
  const skus = new Set<string>()
  for (const v of input.variants) {
    if (!v.sku.trim() || skus.has(v.sku)) throw new ApiError('SKU', `SKU "${v.sku}" is empty or duplicated.`)
    skus.add(v.sku)
  }
}

export function checkVariantPrice(v: Variant) {
  if (!Number.isInteger(v.pricePaisa) || v.pricePaisa <= 0) throw new ApiError('PRICE', `Enter a price for ${v.sku}.`)
  if (v.mrpPaisa !== undefined && v.mrpPaisa !== null && v.mrpPaisa <= v.pricePaisa) throw new ApiError('PRICE', `MRP for ${v.sku} must be above the price, or empty.`)
}

export const priceChangeSummary = (sku: string, oldPaisa: number, newPaisa: number, costPaisa: number) =>
  `${sku} price ৳${oldPaisa / 100} → ৳${newPaisa / 100}${newPaisa < costPaisa ? ' (BELOW COST)' : ''}`

/** A new variant's stock row. */
export const emptyStock = (): StockRow => ({ onHand: 0, reserved: 0, damaged: 0, avgCostPaisa: 0, reorderLevel: 5 })

// ---------- approvals ----------

const tk = (p: number) => formatMoney(p, 'en')

export function priceChangeDetails(product: Product, variant: Variant, costPaisa: number, p: Extract<Approval['payload'], { kind: 'PRICE_CHANGE' }>): ApprovalDetail[] {
  const old = variant.pricePaisa
  const pct = old ? Math.round(((p.pricePaisa - old) / old) * 1000) / 10 : 0
  return [
    { label: 'Product', value: `${product.name.en} · ${variant.label.en}` },
    { label: 'SKU', value: variant.sku },
    { label: 'Price', value: `${tk(old)} → ${tk(p.pricePaisa)} (${pct > 0 ? '+' : ''}${pct}%)` },
    { label: 'MRP', value: `${variant.mrpPaisa ? tk(variant.mrpPaisa) : 'none'} → ${p.mrpPaisa ? tk(p.mrpPaisa) : 'none'}` },
    { label: 'Average cost', value: tk(costPaisa) },
    { label: 'Margin after change', value: costPaisa ? tk(p.pricePaisa - costPaisa) : 'unknown', warn: p.pricePaisa < costPaisa },
  ]
}

export function stockAdjustmentDetails(product: Product, variant: Variant, st: StockRow, p: Extract<Approval['payload'], { kind: 'STOCK_ADJUSTMENT' }>): ApprovalDetail[] {
  const cur = p.bucket === 'onHand' ? st.onHand : st.damaged
  return [
    { label: 'Product', value: `${product.name.en} · ${variant.label.en}` },
    { label: 'SKU', value: variant.sku },
    { label: 'Bucket', value: p.bucket === 'onHand' ? 'On hand' : 'Damaged' },
    { label: 'Quantity', value: `${cur} → ${cur + p.delta} (${p.delta > 0 ? '+' : ''}${p.delta})` },
    { label: 'Reserved now', value: String(st.reserved), warn: p.bucket === 'onHand' && cur + p.delta < st.reserved },
    { label: 'Value at average cost', value: tk(Math.abs(p.delta) * st.avgCostPaisa) },
    { label: 'Reason', value: p.reason },
  ]
}

/** otherRefundsPaisa: refunds on the same order, excluding this one, that are not rejected. */
export function refundDetails(rf: Refund, o: Order | undefined, otherRefundsPaisa: number): ApprovalDetail[] {
  return [
    { label: 'Order', value: rf.orderNumber },
    { label: 'Customer', value: o?.customerMobile ?? '—' },
    { label: 'Order total', value: o ? `${tk(o.totalPaisa)} · paid by ${o.paymentMethod}` : '—' },
    { label: 'Other refunds on this order', value: tk(otherRefundsPaisa) },
    { label: 'This refund', value: tk(rf.amountPaisa) },
    { label: 'Pay via', value: rf.method + (rf.account ? ` to ${rf.account}` : '') },
    ...(rf.returnId ? [{ label: 'Return', value: rf.returnId }] : []),
  ]
}

export const GONE: ApprovalDetail[] = [{ label: 'Variant', value: 'No longer exists', warn: true }]
export const REFUND_GONE: ApprovalDetail[] = [{ label: 'Refund', value: 'No longer exists', warn: true }]

export function stockAdjustmentSummary(bucket: 'onHand' | 'damaged', delta: number, sku: string, productName: string, reason: string) {
  return `${bucket === 'damaged' ? 'Damaged' : 'On-hand'} ${delta > 0 ? '+' : ''}${delta} × ${sku} (${productName}): ${reason}`
}

/** Check a stock adjustment request against current stock. */
export function checkAdjustment(st: StockRow, bucket: 'onHand' | 'damaged', delta: number, reason: string) {
  if (!Number.isInteger(delta) || delta === 0) throw new ApiError('QTY', 'Adjustment must be a non-zero whole number.')
  if (!reason.trim()) throw new ApiError('REASON', 'Give a reason.')
  if (bucket === 'onHand' && st.onHand + delta < st.reserved) throw new ApiError('QTY', `On-hand cannot drop below reserved (${st.reserved}).`)
  if (bucket === 'damaged' && st.damaged + delta < 0) throw new ApiError('QTY', `Only ${st.damaged} damaged unit(s) recorded.`)
}

/** Refund queue reason for money owed on an order. */
export const refundDueReason = (o: Order) =>
  o.status === 'CANCELLED' ? 'Cancelled after payment' : o.status === 'RETURNED_TO_ORIGIN' ? 'Returned to origin' : 'Short pick or rejected at door'

// ---------- delivery deadlines ----------

export type SlaState = 'OK' | 'AT_RISK' | 'BREACHED' | 'MET' | 'N/A'

/** Delivery deadline status (Digital Commerce Operation Guidelines 2021). */
export function slaState(o: Order, t = Date.now()): SlaState {
  if (!o.deliveryDeadline) return 'N/A'
  if (o.status === 'CANCELLED') return 'N/A'
  const done = deliveredAt(o)
  const deadline = Date.parse(o.deliveryDeadline)
  if (done) return Date.parse(done) <= deadline ? 'MET' : 'BREACHED'
  if (o.status === 'RETURNED_TO_ORIGIN') return 'N/A'
  if (t > deadline) return 'BREACHED'
  if (deadline - t < DAY) return 'AT_RISK'
  return 'OK'
}

/** Prepaid orders must reach the courier within 48 hours of payment. */
export function handoverState(o: Order, t = Date.now()): SlaState {
  if (!o.handoverDeadline || o.status === 'CANCELLED') return 'N/A'
  const d = Date.parse(o.handoverDeadline)
  if (o.courier) return Date.parse(o.courier.dispatchedAt) <= d ? 'MET' : 'BREACHED'
  if (t > d) return 'BREACHED'
  if (d - t < 12 * 3_600_000) return 'AT_RISK'
  return 'OK'
}
