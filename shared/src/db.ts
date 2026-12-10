/**
 * The shop's data model and business rules. Where the data lives is set in
 * runtime.ts: one localStorage document in the browser demo, or Postgres when
 * the API server (server/) runs this same code.
 *
 * Rules from the SRS review enforced here:
 *  - one stock reservation point, at order creation, with a 15-minute hold
 *  - an explicit order state machine
 *  - damaged stock is kept out of on-hand; available = onHand - reserved
 *  - weighted-average cost is the valuation method
 *  - money as integer paisa
 */
import { seedSlides } from './data/slides'
import { brands as seedBrands, categories as seedCategories, products as seedProducts, seedStock } from './data/catalog'
import { productPhotos } from './media'
import { DEMO_PASSWORD_HASH, OLD_DEMO_PASSWORD_HASH } from './password'
import { runtime } from './runtime'
import { areas } from './data/locations'
import {
  addMs,
  cancelOrderFields,
  codRefusal,
  codRefusalMessage,
  confirm,
  DAY,
  deliverAll,
  HELD_STATUSES,
  HOLD_MINUTES,
  newOtpCode,
  now,
  orderNumber,
  OTP_TTL_MS,
  priceTotals,
  stockToRelease,
  transition,
} from './rules'
import {
  ApiError,
  type Approval,
  type AuditEntry,
  type Brand,
  type CardSummary,
  type CartLine,
  type Category,
  type CodSettlement,
  type Customer,
  type MovementType,
  type Order,
  type PaymentMethod,
  type Product,
  type ProductView,
  type Quote,
  type Refund,
  type ReturnRequest,
  type Slide,
  type StaffRecord,
  type StockMovement,
  type StockRow,
} from './types'

// Rules shared with the API server live in rules.ts; re-exported here for older imports.
export {
  addMs,
  confirm,
  COD_LIMIT_PAISA,
  COUPONS,
  CUSTOMER_CANCELLABLE,
  DAY,
  deliverAll,
  HELD_STATUSES,
  HOLD_MINUTES,
  MAX_DELIVERY_ATTEMPTS,
  now,
  orderNumber,
  RETURN_WINDOW_DAYS,
  transition,
  TRANSITIONS,
} from './rules'

export interface Db {
  categories: Category[]
  brands: Brand[]
  /** Home page slider, in display order. */
  slides: Slide[]
  products: Product[]
  stock: Record<string, StockRow>
  movements: StockMovement[]
  customers: Record<string, Customer>
  orders: Order[]
  returns: ReturnRequest[]
  refunds: Refund[]
  approvals: Approval[]
  settlements: CodSettlement[]
  audit: AuditEntry[]
  staff: StaffRecord[]
  idempotency: Record<string, string>
  otps: Record<string, { code: string; expiresAt: number }>
  bkash: Record<string, { orderId: string; amount: number; outcome?: 'success' | 'failure' }>
  /** Card gateway sessions (simulated), by payment id. */
  cards: Record<string, { orderId: string; amount: number; outcome?: 'success' | 'failure'; card?: CardSummary }>
  /** Mobiles blocked from COD after refusing deliveries. */
  codBlacklist: string[]
  deletionRequests: { mobile: string; at: string }[]
  seq: number
}

// ---------- persistence ----------

/** Bring a store saved by an older version up to date. The API server uses it when importing old data. */
export function upgradeDb(db: Db, demo = runtime.demo): Db {
  {
    // Stores saved before categories and brands moved into the database.
    db.categories ??= structuredClone(seedCategories)
    db.brands ??= structuredClone(seedBrands)
    db.slides ??= seedSlides()
    db.cards ??= {}
    // Demo stores saved before staff passwords existed.
    if (demo) for (const s of db.staff) if (!s.passwordHash || s.passwordHash === OLD_DEMO_PASSWORD_HASH) s.passwordHash = DEMO_PASSWORD_HASH
    // The COD-blocked demo customer was called "Blocked Buyer", which read like an error in the header.
    const blocked = db.customers['01700000000']
    if (blocked?.name === 'Blocked Buyer') {
      blocked.name = 'Rafiq (COD blocked)'
      for (const a of blocked.addresses) if (a.recipientName === 'Blocked Buyer') a.recipientName = blocked.name
    }
    // Staff emails moved from @homebusket.test to @homebusket.com.
    for (const s of db.staff) {
      const moved = s.email.replace(/@homebusket\.test$/i, '@homebusket.com')
      if (moved !== s.email && !db.staff.some((o) => o.email.toLowerCase() === moved.toLowerCase())) s.email = moved
    }
    return db
  }
}

function load(): Db {
  const db = runtime.db.load()
  if (db) return upgradeDb(db)
  const fresh = seed()
  runtime.db.save(fresh)
  return fresh
}

export function resetDb() {
  runtime.db.reset()
}

/** Run a "transaction": load, mutate, persist. Single-threaded, so atomic. */
export function tx<T>(fn: (db: Db) => T): T {
  const db = load()
  sweepExpiredHolds(db)
  const result = fn(db)
  runtime.db.save(db)
  return structuredClone(result)
}

const latency = () => new Promise((r) => setTimeout(r, 120 + Math.random() * 200))

export async function call<T>(fn: () => T): Promise<T> {
  if (runtime.latency) await latency()
  return fn()
}

export const nextId = (db: Db, prefix: string) => `${prefix}-${++db.seq}`

// ---------- catalog and stock ----------

export function available(db: Db, variantId: string): number {
  const s = db.stock[variantId]
  return s ? Math.max(0, s.onHand - s.reserved) : 0
}

export function productViews(db: Db, includeInactive = false): ProductView[] {
  return db.products
    .filter((p) => includeInactive || p.active)
    .map((p) => ({
      ...p,
      photos: productPhotos(p),
      available: Object.fromEntries(p.variants.map((v) => [v.id, available(db, v.id)])),
    }))
}

export function findVariant(db: Db, variantId: string) {
  for (const product of db.products) {
    const variant = product.variants.find((v) => v.id === variantId)
    if (variant) return { product, variant }
  }
  return undefined
}

export function move(db: Db, variantId: string, type: MovementType, qty: number, by: string, ref?: string, unitCostPaisa?: number) {
  db.movements.unshift({ id: nextId(db, 'mv'), at: now(), variantId, type, qty, by, ref, unitCostPaisa })
}

export function audit(db: Db, by: string, action: string, entity: string, entityId: string, detail?: string) {
  db.audit.unshift({ id: nextId(db, 'au'), at: now(), by, action, entity, entityId, detail })
}

export function releaseReservation(db: Db, o: Order) {
  for (const x of stockToRelease(o)) {
    const s = db.stock[x.variantId]
    if (s) s.reserved = Math.max(0, s.reserved - x.qty)
  }
  o.holdExpiresAt = undefined
}

export function cancel(db: Db, o: Order, reason: string) {
  // Release before the lines are marked cancelled: the release counts the live units.
  releaseReservation(db, o)
  cancelOrderFields(o, reason)
}

/** Goods leave the warehouse: the reservation becomes a stock deduction. */
export function deductOnDispatch(db: Db, o: Order, by: string) {
  for (const { variantId, qty: q } of stockToRelease(o)) {
    const s = db.stock[variantId]
    s.reserved = Math.max(0, s.reserved - q)
    s.onHand = Math.max(0, s.onHand - q)
    move(db, variantId, 'SALE', -q, by, o.number, s.avgCostPaisa)
  }
}

export function sweepExpiredHolds(db: Db) {
  const t = Date.now()
  for (const o of db.orders) {
    if (o.holdExpiresAt && Date.parse(o.holdExpiresAt) < t && HELD_STATUSES.includes(o.status)) {
      cancel(db, o, 'Stock hold expired before payment or verification.')
    }
  }
}

// ---------- pricing ----------

export function computeQuote(db: Db, lines: CartLine[], zoneId?: string, coupon?: string): Quote {
  const views = productViews(db)
  const out: Quote['lines'] = []
  let subtotal = 0
  for (const line of lines) {
    const product = views.find((p) => p.id === line.productId)
    const variant = product?.variants.find((v) => v.id === line.variantId)
    if (!product || !variant) continue
    out.push({ line, product, variant, available: product.available[variant.id] ?? 0 })
    subtotal += variant.pricePaisa * line.qty
  }
  return { lines: out, ...priceTotals(subtotal, zoneId, coupon) }
}

export function codAllowed(db: Db, mobile: string, totalPaisa: number): 'COD_BLOCKED' | 'COD_LIMIT' | null {
  return codRefusal(db.codBlacklist.includes(mobile), totalPaisa)
}

export function issueOtp(db: Db, key: string): string {
  const code = newOtpCode()
  db.otps[key] = { code, expiresAt: Date.now() + OTP_TTL_MS }
  return code
}

export function checkOtp(db: Db, key: string, code: string) {
  const o = db.otps[key]
  if (!o || o.expiresAt < Date.now()) throw new ApiError('OTP_EXPIRED', 'The code has expired. Request a new one.')
  if (o.code !== code.trim()) throw new ApiError('OTP_INVALID', 'Incorrect code.')
  delete db.otps[key]
}

/** Build an order from a quote and reserve its stock. Throws if any line is short. */
export function createOrder(
  db: Db,
  args: { customer: Customer; addressId: string; lines: CartLine[]; paymentMethod: PaymentMethod; coupon?: string; idempotencyKey: string; at?: string },
): Order {
  const address = args.customer.addresses.find((a) => a.id === args.addressId)
  if (!address) throw new ApiError('INVALID_ADDRESS', 'Choose a delivery address.')
  const zoneId = areas.find((a) => a.id === address.areaId)?.zoneId
  if (!zoneId) throw new ApiError('NO_DELIVERY', 'We do not deliver to this area yet.')
  if (args.lines.length === 0) throw new ApiError('EMPTY_CART', 'Your cart is empty.')

  const q = computeQuote(db, args.lines, zoneId, args.coupon)
  const short = q.lines.filter((l) => l.line.qty > l.available)
  if (short.length) {
    throw new ApiError('OUT_OF_STOCK', `Not enough stock: ${short.map((s) => `${s.product.name.en} (${s.available} left)`).join(', ')}`)
  }
  if (args.paymentMethod === 'COD') {
    const why = codAllowed(db, args.customer.mobile, q.totalPaisa)
    if (why) {
      throw new ApiError(why, codRefusalMessage(why))
    }
  }
  for (const l of q.lines) db.stock[l.variant.id].reserved += l.line.qty

  const created = args.at ?? now()
  const seq = ++db.seq
  const prepaid = args.paymentMethod !== 'COD'
  const order: Order = {
    id: `ord-${seq}`,
    number: orderNumber(seq, new Date(created)),
    idempotencyKey: args.idempotencyKey,
    customerMobile: args.customer.mobile,
    createdAt: created,
    updatedAt: created,
    status: prepaid ? 'AWAITING_PAYMENT' : 'AWAITING_VERIFICATION',
    paymentMethod: args.paymentMethod,
    paymentStatus: prepaid ? 'UNPAID' : 'COD_PENDING',
    holdExpiresAt: addMs(HOLD_MINUTES * 60_000, Date.parse(created)),
    lines: q.lines.map((l) => ({
      productId: l.product.id,
      variantId: l.variant.id,
      sku: l.variant.sku,
      name: l.product.name,
      variantLabel: l.variant.label,
      image: l.product.image,
      photo: productPhotos(l.product)[0],
      bg: l.product.bg,
      unitPricePaisa: l.variant.pricePaisa,
      qty: l.line.qty,
      deliveredQty: 0,
      cancelledQty: 0,
      returnedQty: 0,
    })),
    subtotalPaisa: q.subtotalPaisa,
    discountPaisa: q.discountPaisa,
    deliveryFeePaisa: q.deliveryFeePaisa,
    totalPaisa: q.totalPaisa,
    couponCode: q.couponCode,
    address,
    zoneId,
    deliveryAttempts: 0,
    history: [{ status: prepaid ? 'AWAITING_PAYMENT' : 'AWAITING_VERIFICATION', at: created }],
  }
  db.orders.unshift(order)
  db.idempotency[args.idempotencyKey] = order.id
  return order
}

// ---------- seed ----------

const STAFF: StaffRecord[] = [
  { id: 'st-admin', name: 'Farhana Akter', email: 'admin@homebusket.com', role: 'SUPER_ADMIN', warehouseId: 'wh-tejgaon' },
  { id: 'st-manager', name: 'Rahim Uddin', email: 'manager@homebusket.com', role: 'MANAGER', warehouseId: 'wh-tejgaon' },
  { id: 'st-warehouse', name: 'Karim Hossain', email: 'warehouse@homebusket.com', role: 'WAREHOUSE', warehouseId: 'wh-tejgaon' },
  { id: 'st-dispatch', name: 'Sumon Das', email: 'dispatch@homebusket.com', role: 'DISPATCH', warehouseId: 'wh-tejgaon' },
  { id: 'st-finance', name: 'Nusrat Jahan', email: 'finance@homebusket.com', role: 'FINANCE', warehouseId: 'wh-tejgaon' },
  { id: 'st-support', name: 'Tania Rahman', email: 'support@homebusket.com', role: 'SUPPORT', warehouseId: 'wh-tejgaon' },
]

const DEMO_CUSTOMERS: { mobile: string; name: string; areaId: string; upazilaId: string; districtId: string; divisionId: string; line: string }[] = [
  { mobile: '01711000001', name: 'Ayesha Siddiqua', divisionId: 'dv-dhaka', districtId: 'ds-dhaka', upazilaId: 'up-gulshan', areaId: 'ar-banani', line: 'House 12, Road 11' },
  { mobile: '01811000002', name: 'Mahmudul Hasan', divisionId: 'dv-dhaka', districtId: 'ds-dhaka', upazilaId: 'up-mirpur', areaId: 'ar-mirpur-10', line: 'Flat 4B, Block C' },
  { mobile: '01911000003', name: 'Shirin Sultana', divisionId: 'dv-dhaka', districtId: 'ds-gazipur', upazilaId: 'up-gazipur-sadar', areaId: 'ar-joydebpur', line: 'Rajbari Road' },
  { mobile: '01611000004', name: 'Tanvir Ahmed', divisionId: 'dv-ctg', districtId: 'ds-ctg', upazilaId: 'up-panchlaish', areaId: 'ar-gec', line: 'CDA Avenue' },
  { mobile: '01511000005', name: 'Nasima Begum', divisionId: 'dv-dhaka', districtId: 'ds-dhaka', upazilaId: 'up-dhanmondi', areaId: 'ar-jigatola', line: 'House 3, Lane 2' },
  // On the COD block list (codBlacklist below), to show checkout without cash on delivery.
  { mobile: '01700000000', name: 'Rafiq (COD blocked)', divisionId: 'dv-dhaka', districtId: 'ds-dhaka', upazilaId: 'up-uttara', areaId: 'ar-uttara-7', line: 'Road 5' },
]

/** Deterministic pseudo-random numbers so every reset gives the same history. */
function rng(seedN: number) {
  let s = seedN
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
}

/** Fresh sample data. demo: give staff the shared demo password (browser demo, tests). */
export function seedDb(demo = runtime.demo): Db {
  return seed(demo)
}

function seed(demo = runtime.demo): Db {
  const products = structuredClone(seedProducts)
  const stock: Record<string, StockRow> = {}
  const movements: StockMovement[] = []
  let seq = 1000
  const seedAt = addMs(-30 * DAY)
  for (const p of products) {
    for (const v of p.variants) {
      const onHand = seedStock()[v.id] ?? 0
      const avgCostPaisa = Math.round((v.pricePaisa * 0.82) / 100) * 100
      stock[v.id] = { onHand, reserved: 0, damaged: 0, avgCostPaisa, reorderLevel: 5 }
      if (onHand > 0) movements.push({ id: `mv-${++seq}`, at: seedAt, variantId: v.id, type: 'RECEIPT', qty: onHand, unitCostPaisa: avgCostPaisa, ref: 'Opening stock', by: 'st-warehouse' })
    }
  }

  const db: Db = {
    categories: structuredClone(seedCategories),
    brands: structuredClone(seedBrands),
    slides: seedSlides(),
    products,
    stock,
    movements,
    customers: {},
    orders: [],
    returns: [],
    refunds: [],
    approvals: [],
    settlements: [],
    audit: [],
    // The server seeds staff without passwords and sets the super admin's at first start.
    staff: STAFF.map((s) => (demo ? { ...s, passwordHash: DEMO_PASSWORD_HASH } : { ...s })),
    idempotency: {},
    otps: {},
    bkash: {},
    cards: {},
    codBlacklist: ['01700000000'],
    deletionRequests: [],
    seq,
  }

  for (const c of DEMO_CUSTOMERS) {
    db.customers[c.mobile] = {
      id: nextId(db, 'cus'),
      mobile: c.mobile,
      name: c.name,
      addresses: [{ id: nextId(db, 'adr'), label: 'Home', recipientName: c.name, mobile: c.mobile, divisionId: c.divisionId, districtId: c.districtId, upazilaId: c.upazilaId, areaId: c.areaId, line: c.line }],
      consents: [{ purpose: 'TERMS', granted: true, at: seedAt, version: '2026-12' }],
    }
  }

  seedOrders(db)
  return db
}

/** A week of history across every stage, so the back office has work to show. */
function seedOrders(db: Db) {
  const rand = rng(42)
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
  const customers = Object.values(db.customers).filter((c) => !db.codBlacklist.includes(c.mobile))
  const sellable = db.products.filter((p) => p.slug !== 'mango' && p.slug !== 'hilsa')

  // Target final stage for each seeded order, oldest first.
  const plan: { daysAgo: number; stage: string; method: PaymentMethod; mobile?: string }[] = [
    { daysAgo: 7, stage: 'DELIVERED', method: 'COD' },
    { daysAgo: 7, stage: 'DELIVERED_SETTLED', method: 'COD' },
    { daysAgo: 6.5, stage: 'DELIVERED', method: 'BKASH' },
    { daysAgo: 6, stage: 'DELIVERED_RETURN', method: 'BKASH' },
    // Inside Dhaka City (5-day deadline), so it is past its deadline.
    { daysAgo: 6, stage: 'CONFIRMED_LATE', method: 'COD', mobile: '01711000001' },
    { daysAgo: 5.5, stage: 'RTO', method: 'COD' },
    { daysAgo: 5, stage: 'DELIVERED', method: 'COD' },
    { daysAgo: 5, stage: 'CANCELLED_PAID', method: 'BKASH' },
    { daysAgo: 4, stage: 'DELIVERED', method: 'BKASH' },
    { daysAgo: 4, stage: 'DELIVERED', method: 'COD' },
    { daysAgo: 3.5, stage: 'PACKING_LATE_HANDOVER', method: 'BKASH' },
    { daysAgo: 3, stage: 'DELIVERED', method: 'COD' },
    { daysAgo: 3, stage: 'DELIVERY_FAILED', method: 'COD' },
    { daysAgo: 2, stage: 'OUT_FOR_DELIVERY', method: 'COD' },
    { daysAgo: 2, stage: 'DISPATCHED', method: 'BKASH' },
    { daysAgo: 1.5, stage: 'DELIVERED', method: 'COD' },
    { daysAgo: 1, stage: 'PACKED', method: 'COD' },
    { daysAgo: 1, stage: 'PACKING', method: 'BKASH' },
    { daysAgo: 0.6, stage: 'CONFIRMED', method: 'COD' },
    { daysAgo: 0.4, stage: 'CONFIRMED', method: 'BKASH' },
    { daysAgo: 0.2, stage: 'CONFIRMED', method: 'COD' },
    { daysAgo: 0.003, stage: 'AWAITING_VERIFICATION', method: 'COD' },
  ]

  const settleIds: string[] = []
  for (const step of plan) {
    const picked = pick(customers)
    const customer = (step.mobile && db.customers[step.mobile]) || picked
    const t0 = Date.now() - step.daysAgo * DAY
    const at = (h: number) => new Date(t0 + h * 3_600_000).toISOString()
    const lines: CartLine[] = []
    // Keep sample baskets well under the COD limit, whatever the catalog prices.
    const budget = 6_000_00
    let value = 0
    const n = 1 + Math.floor(rand() * 4)
    for (let i = 0; i < n; i++) {
      const p = pick(sellable)
      const v = pick(p.variants)
      const qty = 1 + Math.floor(rand() * 2)
      if (lines.some((l) => l.variantId === v.id) || available(db, v.id) < qty + 1) continue
      if (value + v.pricePaisa * qty > budget) continue
      value += v.pricePaisa * qty
      lines.push({ productId: p.id, variantId: v.id, qty })
    }
    if (!lines.length) continue

    let o: Order
    try {
      o = createOrder(db, {
        customer,
        addressId: customer.addresses[0].id,
        lines,
        paymentMethod: step.method,
        idempotencyKey: `seed-${db.seq}`,
        at: at(0),
      })
    } catch {
      // Sample data must never stop the app from loading: skip this order.
      continue
    }
    if (step.stage === 'AWAITING_VERIFICATION') continue

    if (step.method === 'BKASH') {
      o.paymentStatus = 'PAID'
      confirm(o, 'bKash TRX seeded', at(0.1))
    } else confirm(o, 'Verified by OTP.', at(0.3))

    if (step.stage === 'CANCELLED_PAID') {
      cancel(db, o, 'Customer asked to cancel.')
      o.history[o.history.length - 1].at = at(2)
      continue
    }
    if (step.stage === 'CONFIRMED') continue
    if (step.stage === 'CONFIRMED_LATE') {
      // Breaches the legal deadline: confirmed 6 days ago, still not packed.
      continue
    }
    transition(o, 'PACKING', undefined, at(3))
    if (step.stage === 'PACKING' || step.stage === 'PACKING_LATE_HANDOVER') continue
    o.packed = true
    for (const l of o.lines) l.pickedQty = l.qty
    if (step.stage === 'PACKED') continue

    const courier = pick(['OWN', 'PATHAO', 'STEADFAST', 'REDX'] as const)
    transition(o, 'DISPATCHED', `Handed to ${courier}.`, at(6))
    o.courier = { provider: courier, trackingId: `${courier.slice(0, 2)}${Math.floor(rand() * 9e7 + 1e7)}`, dispatchedAt: at(6) }
    deductOnDispatch(db, o, 'st-dispatch')
    if (step.stage === 'DISPATCHED') continue

    o.deliveryAttempts = 1
    transition(o, 'OUT_FOR_DELIVERY', 'Attempt 1', at(20))
    if (step.stage === 'OUT_FOR_DELIVERY') continue

    if (step.stage === 'DELIVERY_FAILED' || step.stage === 'RTO') {
      transition(o, 'DELIVERY_FAILED', 'Customer not reachable.', at(26))
      if (step.stage === 'RTO') {
        o.deliveryAttempts = 3
        transition(o, 'RETURNED_TO_ORIGIN', 'Refused at the door.', at(60))
        o.pendingReceipt = o.lines.map((l) => ({ variantId: l.variantId, qty: l.qty }))
      }
      continue
    }

    deliverAll(o, 'Proof of delivery: OTP.', 'OTP', at(26))
    if (step.stage === 'DELIVERED_SETTLED') settleIds.push(o.id)
    if (step.stage === 'DELIVERED_RETURN') {
      const l = o.lines[0]
      db.returns.unshift({
        id: nextId(db, 'ret'),
        orderId: o.id,
        orderNumber: o.number,
        createdAt: at(40),
        status: 'REQUESTED',
        reason: 'DAMAGED',
        note: 'Packet was torn on arrival.',
        items: [{ variantId: l.variantId, qty: 1, name: l.name }],
        refundPaisa: l.unitPricePaisa,
      })
    }
  }

  if (settleIds.length) {
    const orders = db.orders.filter((o) => settleIds.includes(o.id))
    const s: CodSettlement = {
      id: nextId(db, 'set'),
      courier: orders[0].courier!.provider,
      reference: 'STL-2026-0001',
      at: addMs(-5 * DAY),
      by: 'st-finance',
      orderIds: settleIds,
      amountPaisa: orders.reduce((n, o) => n + (o.codCollectedPaisa ?? 0), 0),
    }
    for (const o of orders) {
      o.paymentStatus = 'COD_COLLECTED'
      o.settlementId = s.id
    }
    db.settlements.push(s)
  }

  // A pending stock write-off so the approvals inbox is not empty.
  const soap = db.products.find((p) => p.slug === 'soap')!.variants[0]
  db.stock[soap.id].damaged = 2
  db.approvals.push({
    id: nextId(db, 'apr'),
    kind: 'STOCK_ADJUSTMENT',
    status: 'PENDING',
    summary: `Write off 2 damaged × ${soap.sku}`,
    requestedBy: 'st-warehouse',
    requestedAt: addMs(-0.2 * DAY),
    payload: { kind: 'STOCK_ADJUSTMENT', variantId: soap.id, bucket: 'damaged', delta: -2, reason: 'Crushed in storage' },
  })
}
