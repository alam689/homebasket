/**
 * Fills the tables from a whole-store object (the in-browser demo's Db shape): the sample data on
 * a new database, or the data of the previous server version, which kept each record as JSON in
 * hb_* tables. Those old tables are read, never changed or dropped.
 */
import type { Transaction } from 'sequelize'
import { seedDb, upgradeDb, type Db } from '../../../shared/src/db'
import {
  AddressM,
  ApprovalM,
  AuditM,
  BrandM,
  CategoryM,
  CodBlockM,
  ConsentM,
  CustomerM,
  DeletionRequestM,
  MovementM,
  OrderEventM,
  OrderLineM,
  OrderM,
  OrderNoteM,
  OtpM,
  PaymentM,
  ProductM,
  RefundM,
  ReturnItemM,
  ReturnM,
  SettlementM,
  SlideM,
  StaffM,
  StockM,
  VariantM,
} from './models'
import { brandIn, categoryIn, dateOpt, lineIn, orderIn, productIn, slideIn, variantIn } from './mappers'
import { SEQUENCE } from './ids'
import { sequelize } from './sequelize'

/** Newest-first lists: the first item gets the highest number, so "order by seq desc" keeps the order. */
const newestFirst = <T>(xs: T[]) => xs.map((x, i) => ({ x, seq: xs.length - i }))

export async function importDb(db: Db, t: Transaction) {
  const o = { transaction: t }
  await CategoryM.bulkCreate(db.categories.map((c, i) => categoryIn(c, i)), o)
  await BrandM.bulkCreate(db.brands.map((b, i) => brandIn(b, i)), o)
  await SlideM.bulkCreate(db.slides.map((s, i) => slideIn(s, i)), o)
  await ProductM.bulkCreate(db.products.map((p, i) => productIn(p, i)), o)
  await VariantM.bulkCreate(db.products.flatMap((p) => p.variants.map((v, i) => variantIn(v, p.id, i))), o)
  await StockM.bulkCreate(Object.entries(db.stock).map(([variantId, s]) => ({ variantId, ...s })), o)
  await MovementM.bulkCreate(
    newestFirst(db.movements).map(({ x: m, seq }) => ({ id: m.id, seq, at: new Date(m.at), variantId: m.variantId, type: m.type, qty: m.qty, unitCostPaisa: m.unitCostPaisa ?? null, ref: m.ref ?? null, by: m.by })),
    o,
  )

  const customers = Object.values(db.customers)
  await CustomerM.bulkCreate(customers.map((c, i) => ({ id: c.id, seq: i, mobile: c.mobile, name: c.name, email: c.email ?? null })), o)
  await AddressM.bulkCreate(customers.flatMap((c) => c.addresses.map((a, i) => ({ ...a, customerId: c.id, seq: i }))), o)
  await ConsentM.bulkCreate(customers.flatMap((c) => c.consents.map((k) => ({ customerId: c.id, purpose: k.purpose, granted: k.granted, at: new Date(k.at), version: k.version }))), o)
  await CodBlockM.bulkCreate([...new Set(db.codBlacklist)].map((mobile) => ({ mobile, at: new Date() })), o)
  await DeletionRequestM.bulkCreate(db.deletionRequests.map((d) => ({ mobile: d.mobile, at: new Date(d.at) })), o)

  const orders = newestFirst(db.orders)
  await OrderM.bulkCreate(orders.map(({ x, seq }) => orderIn(x, seq)), o)
  await OrderLineM.bulkCreate(db.orders.flatMap((x) => x.lines.map((l, i) => lineIn(l, x.id, i))), o)
  await OrderEventM.bulkCreate(db.orders.flatMap((x) => x.history.map((h, i) => ({ orderId: x.id, position: i, status: h.status, at: new Date(h.at), note: h.note ?? null }))), o)
  await OrderNoteM.bulkCreate(db.orders.flatMap((x) => (x.notes ?? []).map((n, i) => ({ orderId: x.id, position: i, at: new Date(n.at), by: n.by, text: n.text }))), o)
  await PaymentM.bulkCreate(
    [
      ...Object.entries(db.bkash).map(([id, p]) => ({ id, provider: 'BKASH' as const, orderId: p.orderId, amount: p.amount, outcome: p.outcome ?? null, card: null })),
      ...Object.entries(db.cards ?? {}).map(([id, p]) => ({ id, provider: 'CARD' as const, orderId: p.orderId, amount: p.amount, outcome: p.outcome ?? null, card: p.card ?? null })),
    ],
    o,
  )
  await OtpM.bulkCreate(Object.entries(db.otps).map(([key, v]) => ({ key, code: v.code, expiresAt: new Date(v.expiresAt) })), o)

  await ReturnM.bulkCreate(
    newestFirst(db.returns).map(({ x: r, seq }) => ({
      id: r.id, seq, orderId: r.orderId, orderNumber: r.orderNumber, createdAt: new Date(r.createdAt), status: r.status, reason: r.reason, note: r.note,
      refundPaisa: r.refundPaisa, decidedBy: r.decidedBy ?? null, refundId: r.refundId ?? null,
    })),
    o,
  )
  await ReturnItemM.bulkCreate(
    db.returns.flatMap((r) => r.items.map((it, i) => ({ returnId: r.id, position: i, variantId: it.variantId, qty: it.qty, nameEn: it.name.en, nameBn: it.name.bn, restockQty: it.restockQty ?? null, damagedQty: it.damagedQty ?? null }))),
    o,
  )
  await RefundM.bulkCreate(
    newestFirst(db.refunds).map(({ x: r, seq }) => ({
      id: r.id, seq, orderId: r.orderId, orderNumber: r.orderNumber, returnId: r.returnId ?? null, amountPaisa: r.amountPaisa, method: r.method,
      account: r.account ?? null, status: r.status, createdAt: new Date(r.createdAt), approvalId: r.approvalId,
    })),
    o,
  )
  await ApprovalM.bulkCreate(
    newestFirst(db.approvals).map(({ x: a, seq }) => ({
      id: a.id, seq, kind: a.kind, status: a.status, summary: a.summary, requestedBy: a.requestedBy, requestedAt: new Date(a.requestedAt),
      decidedBy: a.decidedBy ?? null, decidedAt: dateOpt(a.decidedAt), decisionNote: a.decisionNote ?? null, amountPaisa: a.amountPaisa ?? null, payload: a.payload,
    })),
    o,
  )
  await SettlementM.bulkCreate(
    newestFirst(db.settlements).map(({ x: s, seq }) => ({ id: s.id, seq, courier: s.courier, reference: s.reference, at: new Date(s.at), by: s.by, orderIds: s.orderIds, amountPaisa: s.amountPaisa })),
    o,
  )
  await AuditM.bulkCreate(
    newestFirst(db.audit).map(({ x: a, seq }) => ({ id: a.id, seq, at: new Date(a.at), by: a.by, action: a.action, entity: a.entity, entityId: a.entityId, detail: a.detail ?? null })),
    o,
  )
  await StaffM.bulkCreate(
    db.staff.map((s, i) => ({
      id: s.id, position: i, name: s.name, email: s.email.toLowerCase(), role: s.role, warehouseId: s.warehouseId, mustChangePassword: !!s.mustChangePassword,
      disabled: !!s.disabled, passwordHash: s.passwordHash ?? null, passwordStamp: s.passwordStamp ?? null, failedLogins: s.failedLogins ?? 0,
      lockedUntil: dateOpt(s.lockedUntil),
    })),
    o,
  )

  // New records continue the old numbering, so ids stay unique and "newest first" stays right.
  const top = Math.max(db.seq, db.orders.length, db.movements.length, db.audit.length, db.products.length + db.categories.length + db.slides.length)
  await sequelize.query(`select setval('${SEQUENCE}', :top, true)`, { replacements: { top }, transaction: t })
}

/** Sample data for a new database. demo: staff get the shared demo password (tests only). */
export const sampleData = (demo: boolean) => seedDb(demo)

// ---------- the previous server version's tables ----------

const table = (name: string) => `hb_${name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`
const LISTS = ['categories', 'brands', 'slides', 'products', 'staff', 'orders', 'movements', 'returns', 'refunds', 'approvals', 'settlements', 'audit'] as const
const MAPS = ['stock', 'customers', 'idempotency', 'otps', 'bkash', 'cards'] as const

/** The previous version's data, or null when this database never had it. */
export async function readLegacy(): Promise<Db | null> {
  const exists = async (name: string) => {
    const [rows] = await sequelize.query('select to_regclass(:name) as t', { replacements: { name } })
    return !!(rows as { t: string | null }[])[0].t
  }
  if (!(await exists('hb_meta'))) return null
  const [meta] = (await sequelize.query('select key, data from hb_meta')) as [{ key: string; data: unknown }[], unknown]
  if (!meta.some((r) => r.key === 'seq')) return null
  const db = {} as Record<string, unknown>
  for (const r of meta) db[r.key] = r.data
  for (const n of LISTS) {
    if (!(await exists(table(n)))) continue
    const [rows] = await sequelize.query(`select data from ${table(n)} order by ord`)
    db[n] = (rows as { data: unknown }[]).map((r) => r.data)
  }
  for (const n of MAPS) {
    if (!(await exists(table(n)))) continue
    const [rows] = await sequelize.query(`select key, data from ${table(n)}`)
    db[n] = Object.fromEntries((rows as { key: string; data: unknown }[]).map((r) => [r.key, r.data]))
  }
  const fresh = sampleData(false)
  // Anything the old database lacked starts empty (or, for the catalog lists, from the sample data).
  for (const k of ['orders', 'movements', 'returns', 'refunds', 'approvals', 'settlements', 'audit', 'staff', 'products'] as const) db[k] ??= k === 'products' || k === 'staff' ? fresh[k] : []
  for (const k of ['stock', 'customers', 'idempotency', 'otps', 'bkash'] as const) db[k] ??= {}
  db.codBlacklist ??= []
  db.deletionRequests ??= []
  return upgradeDb(db as unknown as Db, false)
}
