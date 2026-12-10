/**
 * Orders as aggregates: loaded whole (row, lines, history, notes), changed with the shared rules
 * (shared/src/rules.ts), and saved back in the same transaction. Writes lock the order row and the
 * stock rows they touch, so concurrent requests cannot oversell or double-apply a change.
 */
import { Op, type Transaction, type WhereOptions } from 'sequelize'
import { areas } from '../../../shared/src/data/locations'
import { productPhotos } from '../../../shared/src/media'
import {
  addMs,
  cancelOrderFields,
  codRefusal,
  codRefusalMessage,
  HELD_STATUSES,
  HOLD_MINUTES,
  now,
  orderNumber,
  priceTotals,
  stockToRelease,
} from '../../../shared/src/rules'
import { ApiError, type CartLine, type Customer, type Order, type PaymentMethod, type Quote } from '../../../shared/src/types'
import { lineIn, orderIn, orderOut } from '../db/mappers'
import { CodBlockM, OrderEventM, OrderLineM, OrderM, OrderNoteM, StockM, type OrderRowDb, type StockRowDb } from '../db/models'
import { move, nextSeq } from '../db/ids'
import { sequelize } from '../db/sequelize'
import { catalog, views } from './catalog'

export interface OrderAgg {
  o: Order
  seq: number
  /** Ids of the line rows, by position. */
  lineIds: number[]
  /** History entries and notes already stored; later ones are new. */
  events: number
  notes: number
}

async function children(ids: string[], t?: Transaction) {
  if (!ids.length) return { lines: [], events: [], notes: [] }
  const where = { orderId: { [Op.in]: ids } }
  // Outside a transaction the three queries run in parallel on separate connections.
  const run = t
    ? async () => [
        await OrderLineM.findAll({ where, order: [['position', 'ASC']], raw: true, transaction: t }),
        await OrderEventM.findAll({ where, order: [['position', 'ASC']], raw: true, transaction: t }),
        await OrderNoteM.findAll({ where, order: [['position', 'ASC']], raw: true, transaction: t }),
      ] as const
    : () =>
        Promise.all([
          OrderLineM.findAll({ where, order: [['position', 'ASC']], raw: true }),
          OrderEventM.findAll({ where, order: [['position', 'ASC']], raw: true }),
          OrderNoteM.findAll({ where, order: [['position', 'ASC']], raw: true }),
        ] as const)
  const [lines, events, notes] = await run()
  return { lines, events, notes }
}

function group<T extends { orderId: string }>(rows: readonly T[]) {
  const m = new Map<string, T[]>()
  for (const r of rows) m.set(r.orderId, [...(m.get(r.orderId) ?? []), r])
  return m
}

/** Orders matching `where`, newest first. */
export async function findOrders(where?: WhereOptions<OrderRowDb>, t?: Transaction): Promise<Order[]> {
  const rows = await OrderM.findAll({ where, order: [['seq', 'DESC']], raw: true, transaction: t })
  const c = await children(rows.map((r) => r.id), t)
  const lines = group(c.lines)
  const events = group(c.events)
  const notes = group(c.notes)
  return rows.map((r) => orderOut(r, lines.get(r.id) ?? [], events.get(r.id) ?? [], notes.get(r.id) ?? []))
}

export async function findOrder(id: string, t?: Transaction): Promise<Order | undefined> {
  return (await findOrders({ id }, t))[0]
}

/** Load an order for changing: its row stays locked until the transaction ends. */
export async function lockOrder(t: Transaction, where: WhereOptions<OrderRowDb>): Promise<OrderAgg | undefined> {
  const row = await OrderM.findOne({ where, lock: t.LOCK.UPDATE, raw: true, transaction: t })
  if (!row) return undefined
  const c = await children([row.id], t)
  return { o: orderOut(row, c.lines, c.events, c.notes), seq: row.seq, lineIds: c.lines.map((l) => l.id), events: c.events.length, notes: c.notes.length }
}

export async function mustLockOrder(t: Transaction, id: string): Promise<OrderAgg> {
  const a = await lockOrder(t, { id })
  if (!a) throw new ApiError('NOT_FOUND', 'Order not found.')
  await expireIfDue(t, a)
  return a
}

/** Write back what changed: the order row, its lines, and any new history entries and notes. */
export async function saveOrder(t: Transaction, a: OrderAgg) {
  const { o } = a
  const { id: _id, ...cols } = orderIn(o, a.seq)
  await OrderM.update(cols, { where: { id: o.id }, transaction: t })
  for (const [i, l] of o.lines.entries()) {
    const row = lineIn(l, o.id, i)
    if (a.lineIds[i] !== undefined) await OrderLineM.update(row, { where: { id: a.lineIds[i] }, transaction: t })
    else await OrderLineM.create(row, { transaction: t })
  }
  const events = o.history.slice(a.events).map((h, i) => ({ orderId: o.id, position: a.events + i, status: h.status, at: new Date(h.at), note: h.note ?? null }))
  if (events.length) await OrderEventM.bulkCreate(events, { transaction: t })
  const notes = (o.notes ?? []).slice(a.notes).map((n, i) => ({ orderId: o.id, position: a.notes + i, at: new Date(n.at), by: n.by, text: n.text }))
  if (notes.length) await OrderNoteM.bulkCreate(notes, { transaction: t })
  a.events = o.history.length
  a.notes = o.notes?.length ?? 0
}

// ---------- stock ----------

/** Lock stock rows (in a fixed order, so two requests never wait on each other in a cycle). */
export async function lockStock(t: Transaction, variantIds: string[]): Promise<Map<string, StockRowDb>> {
  const ids = [...new Set(variantIds)].sort()
  if (!ids.length) return new Map()
  const rows = await StockM.findAll({ where: { variantId: { [Op.in]: ids } }, order: [['variantId', 'ASC']], lock: t.LOCK.UPDATE, raw: true, transaction: t })
  return new Map(rows.map((r) => [r.variantId, r]))
}

export async function saveStock(t: Transaction, rows: Iterable<StockRowDb>) {
  for (const { variantId, ...cols } of rows) await StockM.update(cols, { where: { variantId }, transaction: t })
}

/** Give back an order's reserved units (before its lines are marked cancelled). */
export async function releaseReservation(t: Transaction, o: Order) {
  const release = stockToRelease(o)
  const stock = await lockStock(t, release.map((x) => x.variantId))
  for (const x of release) {
    const s = stock.get(x.variantId)
    if (s) s.reserved = Math.max(0, s.reserved - x.qty)
  }
  await saveStock(t, stock.values())
}

export async function cancelOrder(t: Transaction, a: OrderAgg, reason: string) {
  await releaseReservation(t, a.o)
  cancelOrderFields(a.o, reason)
}

/** Goods leave the warehouse: the reservation becomes a stock deduction. */
export async function deductOnDispatch(t: Transaction, o: Order, by: string) {
  const out = stockToRelease(o)
  const stock = await lockStock(t, out.map((x) => x.variantId))
  for (const { variantId, qty } of out) {
    const s = stock.get(variantId)!
    s.reserved = Math.max(0, s.reserved - qty)
    s.onHand = Math.max(0, s.onHand - qty)
    await move(t, variantId, 'SALE', -qty, by, o.number, s.avgCostPaisa)
  }
  await saveStock(t, stock.values())
}

// ---------- stock holds ----------

const EXPIRED = 'Stock hold expired before payment or verification.'

/** An unpaid or unverified order past its hold is cancelled, as if the sweep had already run. */
export async function expireIfDue(t: Transaction, a: OrderAgg) {
  const { o } = a
  if (o.holdExpiresAt && Date.parse(o.holdExpiresAt) < Date.now() && HELD_STATUSES.includes(o.status)) {
    await cancelOrder(t, a, EXPIRED)
    await saveOrder(t, a)
  }
}

/** Cancel every order whose stock hold has expired. Runs on a timer. */
export async function sweepExpiredHolds(): Promise<number> {
  const due = await OrderM.findAll({
    attributes: ['id'],
    where: { holdExpiresAt: { [Op.lt]: new Date() }, status: { [Op.in]: HELD_STATUSES } },
    raw: true,
  })
  for (const { id } of due) {
    await sequelize.transaction(async (t) => {
      const a = await lockOrder(t, { id })
      if (a) await expireIfDue(t, a)
    })
  }
  return due.length
}

/** Throw if a customer may not pay cash on delivery for this total. */
export async function checkCod(mobile: string, totalPaisa: number, t?: Transaction, message?: string) {
  const blocked = !!(await CodBlockM.findByPk(mobile, { raw: true, transaction: t }))
  const why = codRefusal(blocked, totalPaisa)
  if (why) throw new ApiError(why, message ?? codRefusalMessage(why))
}

// ---------- pricing and new orders ----------

/** Price a cart. With a transaction, the stock rows are locked so the availability holds. */
export async function computeQuote(lines: CartLine[], zoneId?: string, coupon?: string, t?: Transaction): Promise<Quote & { stock?: Map<string, StockRowDb> }> {
  const { products } = await catalog()
  // Only active products can be bought. Availability covers every variant of each product in the cart.
  const involved = products.filter((p) => p.active && lines.some((l) => l.productId === p.id))
  const ids = involved.flatMap((p) => p.variants.map((v) => v.id))
  let stock: Map<string, StockRowDb> | undefined
  let available: Map<string, number>
  if (t) {
    stock = await lockStock(t, ids)
    available = new Map([...stock].map(([id, s]) => [id, Math.max(0, s.onHand - s.reserved)]))
  } else {
    const rows = await StockM.findAll({ attributes: ['variantId', 'onHand', 'reserved'], where: { variantId: { [Op.in]: ids.length ? ids : [''] } }, raw: true })
    available = new Map(rows.map((r) => [r.variantId, Math.max(0, r.onHand - r.reserved)]))
  }
  const active = views(involved, available)
  const out: Quote['lines'] = []
  let subtotal = 0
  for (const line of lines) {
    const product = active.find((p) => p.id === line.productId)
    const variant = product?.variants.find((v) => v.id === line.variantId)
    if (!product || !variant) continue
    out.push({ line, product, variant, available: product.available[variant.id] ?? 0 })
    subtotal += variant.pricePaisa * line.qty
  }
  return { lines: out, ...priceTotals(subtotal, zoneId, coupon), stock }
}

/** Build an order from the cart and reserve its stock. Throws if any line is short. */
export async function createOrder(
  t: Transaction,
  args: { customer: Customer; addressId: string; lines: CartLine[]; paymentMethod: PaymentMethod; coupon?: string; idempotencyKey: string },
): Promise<Order> {
  const address = args.customer.addresses.find((a) => a.id === args.addressId)
  if (!address) throw new ApiError('INVALID_ADDRESS', 'Choose a delivery address.')
  const zoneId = areas.find((a) => a.id === address.areaId)?.zoneId
  if (!zoneId) throw new ApiError('NO_DELIVERY', 'We do not deliver to this area yet.')
  if (args.lines.length === 0) throw new ApiError('EMPTY_CART', 'Your cart is empty.')

  const { stock, ...q } = await computeQuote(args.lines, zoneId, args.coupon, t)
  const short = q.lines.filter((l) => l.line.qty > l.available)
  if (short.length) {
    throw new ApiError('OUT_OF_STOCK', `Not enough stock: ${short.map((s) => `${s.product.name.en} (${s.available} left)`).join(', ')}`)
  }
  if (args.paymentMethod === 'COD') await checkCod(args.customer.mobile, q.totalPaisa, t)
  for (const l of q.lines) stock!.get(l.variant.id)!.reserved += l.line.qty
  await saveStock(t, q.lines.map((l) => stock!.get(l.variant.id)!))

  const created = now()
  const seq = await nextSeq(t)
  const prepaid = args.paymentMethod !== 'COD'
  const status = prepaid ? 'AWAITING_PAYMENT' : 'AWAITING_VERIFICATION'
  const order: Order = {
    id: `ord-${seq}`,
    number: orderNumber(seq, new Date(created)),
    idempotencyKey: args.idempotencyKey,
    customerMobile: args.customer.mobile,
    createdAt: created,
    updatedAt: created,
    status,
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
    history: [{ status, at: created }],
  }
  await OrderM.create(orderIn(order, seq), { transaction: t })
  await OrderLineM.bulkCreate(order.lines.map((l, i) => lineIn(l, order.id, i)), { transaction: t })
  await OrderEventM.create({ orderId: order.id, position: 0, status, at: new Date(created), note: null }, { transaction: t })
  return order
}

/** Refunds counted against an order: every refund except rejected ones. */
export function refundedSoFar(refunds: { orderId: string; status: string; amountPaisa: number }[], orderId: string) {
  return refunds.filter((r) => r.orderId === orderId && r.status !== 'REJECTED').reduce((n, r) => n + r.amountPaisa, 0)
}
