/**
 * Table rows to the API's record shapes (shared/src/types.ts), and back. The web app reads these
 * exact shapes, so optional fields are left out rather than sent as null, and times are ISO strings.
 */
import { productPhotos } from '../../../shared/src/media'
import type {
  Approval,
  AuditEntry,
  Brand,
  Category,
  CodSettlement,
  Customer,
  Order,
  OrderLine,
  Product,
  ProductView,
  Refund,
  ReturnRequest,
  Slide,
  StaffRecord,
  StockMovement,
  StockRow,
  Variant,
} from '../../../shared/src/types'
import type {
  AddressRow,
  ApprovalRowDb,
  AuditRow,
  BrandRow,
  CategoryRow,
  ConsentRow,
  CustomerRowDb,
  MovementRow,
  OrderEventRow,
  OrderLineRow,
  OrderNoteRow,
  OrderRowDb,
  ProductRow,
  RefundRowDb,
  ReturnItemRow,
  ReturnRowDb,
  SettlementRow,
  SlideRow,
  StaffRowDb,
  StockRowDb,
  VariantRow,
} from './models'

/** Drop keys whose value is null or undefined, as JSON from the in-browser demo has them absent. */
export function compact<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === null || o[k] === undefined) delete o[k]
  return o
}

export const iso = (d: Date | string) => (typeof d === 'string' ? new Date(d) : d).toISOString()
export const isoOpt = (d: Date | string | null | undefined) => (d ? iso(d) : undefined)
export const dateOpt = (s: string | undefined | null) => (s ? new Date(s) : null)

export const categoryOut = (r: CategoryRow): Category => ({ id: r.id, slug: r.slug, name: { en: r.nameEn, bn: r.nameBn }, icon: r.icon })
export const brandOut = (r: BrandRow): Brand => ({ id: r.id, name: { en: r.nameEn, bn: r.nameBn } })
export const slideOut = (r: SlideRow): Slide => ({
  id: r.id, image: r.image, title: { en: r.titleEn, bn: r.titleBn }, subtitle: { en: r.subtitleEn, bn: r.subtitleBn }, link: r.link, active: r.active,
})
export const slideIn = (s: Slide, position: number): SlideRow => ({
  id: s.id, image: s.image, titleEn: s.title.en, titleBn: s.title.bn, subtitleEn: s.subtitle.en, subtitleBn: s.subtitle.bn, link: s.link, active: s.active, position,
})

export const variantOut = (r: VariantRow): Variant => compact({ id: r.id, sku: r.sku, label: { en: r.labelEn, bn: r.labelBn }, pricePaisa: r.pricePaisa, mrpPaisa: r.mrpPaisa ?? undefined })

export function productOut(r: ProductRow, variants: VariantRow[]): Product {
  return compact({
    id: r.id, slug: r.slug, name: { en: r.nameEn, bn: r.nameBn }, description: { en: r.descriptionEn, bn: r.descriptionBn },
    categoryId: r.categoryId, brandId: r.brandId, image: r.image, bg: r.bg, tags: r.tags, variants: variants.map(variantOut), active: r.active,
    uploadedPhotos: r.uploadedPhotos?.length ? r.uploadedPhotos : undefined,
  })
}

export function productIn(p: Product, position: number): ProductRow {
  return {
    id: p.id, slug: p.slug, nameEn: p.name.en, nameBn: p.name.bn, descriptionEn: p.description.en, descriptionBn: p.description.bn,
    categoryId: p.categoryId, brandId: p.brandId, image: p.image, bg: p.bg, tags: p.tags ?? [], active: p.active,
    uploadedPhotos: p.uploadedPhotos?.length ? p.uploadedPhotos : null, position,
  }
}

export const variantIn = (v: Variant, productId: string, position: number): VariantRow => ({
  id: v.id, productId, sku: v.sku, labelEn: v.label.en, labelBn: v.label.bn, pricePaisa: v.pricePaisa, mrpPaisa: v.mrpPaisa ?? null, position,
})

export const productView = (p: Product, available: (variantId: string) => number): ProductView => ({
  ...p,
  photos: productPhotos(p),
  available: Object.fromEntries(p.variants.map((v) => [v.id, available(v.id)])),
})

export const stockOut = (r: StockRowDb): StockRow => ({ onHand: r.onHand, reserved: r.reserved, damaged: r.damaged, avgCostPaisa: r.avgCostPaisa, reorderLevel: r.reorderLevel })

export const movementOut = (r: MovementRow): StockMovement =>
  compact({ id: r.id, at: iso(r.at), variantId: r.variantId, type: r.type, qty: r.qty, unitCostPaisa: r.unitCostPaisa ?? undefined, ref: r.ref ?? undefined, by: r.by })

export function customerOut(r: CustomerRowDb, addresses: AddressRow[], consents: ConsentRow[]): Customer {
  return compact({
    id: r.id, mobile: r.mobile, name: r.name, email: r.email ?? undefined,
    addresses: addresses.map((a) => ({
      id: a.id, label: a.label, recipientName: a.recipientName, mobile: a.mobile, divisionId: a.divisionId, districtId: a.districtId,
      upazilaId: a.upazilaId, areaId: a.areaId, line: a.line,
    })),
    consents: consents.map((c) => ({ purpose: c.purpose, granted: c.granted, at: iso(c.at), version: c.version })),
  })
}

export const lineOut = (l: OrderLineRow): OrderLine =>
  compact({
    productId: l.productId, variantId: l.variantId, sku: l.sku, name: { en: l.nameEn, bn: l.nameBn }, variantLabel: { en: l.variantLabelEn, bn: l.variantLabelBn },
    image: l.image, photo: l.photo ?? undefined, bg: l.bg, unitPricePaisa: l.unitPricePaisa, qty: l.qty, pickedQty: l.pickedQty ?? undefined,
    deliveredQty: l.deliveredQty, cancelledQty: l.cancelledQty, returnedQty: l.returnedQty,
  })

export const lineIn = (l: OrderLine, orderId: string, position: number): Omit<OrderLineRow, 'id'> => ({
  orderId, position, productId: l.productId, variantId: l.variantId, sku: l.sku, nameEn: l.name.en, nameBn: l.name.bn,
  variantLabelEn: l.variantLabel.en, variantLabelBn: l.variantLabel.bn, image: l.image, photo: l.photo ?? null, bg: l.bg,
  unitPricePaisa: l.unitPricePaisa, qty: l.qty, pickedQty: l.pickedQty ?? null, deliveredQty: l.deliveredQty, cancelledQty: l.cancelledQty, returnedQty: l.returnedQty,
})

export function orderOut(r: OrderRowDb, lines: OrderLineRow[], events: OrderEventRow[], notes: OrderNoteRow[]): Order {
  return compact({
    id: r.id, number: r.number, idempotencyKey: r.idempotencyKey, customerMobile: r.customerMobile, createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
    status: r.status, paymentMethod: r.paymentMethod, paymentStatus: r.paymentStatus, card: r.card ?? undefined, holdExpiresAt: isoOpt(r.holdExpiresAt),
    lines: lines.map(lineOut), subtotalPaisa: r.subtotalPaisa, discountPaisa: r.discountPaisa, deliveryFeePaisa: r.deliveryFeePaisa, totalPaisa: r.totalPaisa,
    couponCode: r.couponCode ?? undefined, address: r.address, zoneId: r.zoneId, deliveryDeadline: isoOpt(r.deliveryDeadline),
    handoverDeadline: isoOpt(r.handoverDeadline), deliveryAttempts: r.deliveryAttempts, cancelReason: r.cancelReason ?? undefined,
    history: events.map((e) => compact({ status: e.status, at: iso(e.at), note: e.note ?? undefined })),
    packed: r.packed || undefined,
    courier: r.courierProvider ? { provider: r.courierProvider, trackingId: r.courierTrackingId ?? '', dispatchedAt: iso(r.courierDispatchedAt!) } : undefined,
    proofOfDelivery: r.proofOfDelivery ?? undefined, codCollectedPaisa: r.codCollectedPaisa ?? undefined, settlementId: r.settlementId ?? undefined,
    refundDuePaisa: r.refundDuePaisa ?? undefined, pendingReceipt: r.pendingReceipt ?? undefined,
    notes: notes.length ? notes.map((n) => ({ at: iso(n.at), by: n.by, text: n.text })) : undefined,
  })
}

/** The order table's columns for an order (lines, history and notes are saved separately). */
export const orderIn = (o: Order, seq: number): OrderRowDb => ({
  id: o.id, seq, number: o.number, idempotencyKey: o.idempotencyKey, customerMobile: o.customerMobile, createdAt: new Date(o.createdAt),
  updatedAt: new Date(o.updatedAt), status: o.status, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, card: o.card ?? null,
  holdExpiresAt: dateOpt(o.holdExpiresAt), subtotalPaisa: o.subtotalPaisa, discountPaisa: o.discountPaisa, deliveryFeePaisa: o.deliveryFeePaisa,
  totalPaisa: o.totalPaisa, couponCode: o.couponCode ?? null, address: o.address, zoneId: o.zoneId, deliveryDeadline: dateOpt(o.deliveryDeadline),
  handoverDeadline: dateOpt(o.handoverDeadline), deliveryAttempts: o.deliveryAttempts, cancelReason: o.cancelReason ?? null, packed: !!o.packed,
  courierProvider: o.courier?.provider ?? null, courierTrackingId: o.courier?.trackingId ?? null, courierDispatchedAt: dateOpt(o.courier?.dispatchedAt),
  proofOfDelivery: o.proofOfDelivery ?? null, codCollectedPaisa: o.codCollectedPaisa ?? null, settlementId: o.settlementId ?? null,
  refundDuePaisa: o.refundDuePaisa ?? null, pendingReceipt: o.pendingReceipt ?? null,
})

export function returnOut(r: ReturnRowDb, items: ReturnItemRow[]): ReturnRequest {
  return compact({
    id: r.id, orderId: r.orderId, orderNumber: r.orderNumber, createdAt: iso(r.createdAt), status: r.status, reason: r.reason, note: r.note,
    items: items.map((i) => compact({ variantId: i.variantId, qty: i.qty, name: { en: i.nameEn, bn: i.nameBn }, restockQty: i.restockQty ?? undefined, damagedQty: i.damagedQty ?? undefined })),
    refundPaisa: r.refundPaisa, decidedBy: r.decidedBy ?? undefined, refundId: r.refundId ?? undefined,
  })
}

export const refundOut = (r: RefundRowDb): Refund =>
  compact({
    id: r.id, orderId: r.orderId, orderNumber: r.orderNumber, returnId: r.returnId ?? undefined, amountPaisa: r.amountPaisa, method: r.method,
    account: r.account ?? undefined, status: r.status, createdAt: iso(r.createdAt), approvalId: r.approvalId,
  })

export const approvalOut = (r: ApprovalRowDb): Approval =>
  compact({
    id: r.id, kind: r.kind, status: r.status, summary: r.summary, requestedBy: r.requestedBy, requestedAt: iso(r.requestedAt),
    decidedBy: r.decidedBy ?? undefined, decidedAt: isoOpt(r.decidedAt), decisionNote: r.decisionNote ?? undefined,
    amountPaisa: r.amountPaisa ?? undefined, payload: r.payload,
  })

export const settlementOut = (r: SettlementRow): CodSettlement => ({
  id: r.id, courier: r.courier, reference: r.reference, at: iso(r.at), by: r.by, orderIds: r.orderIds, amountPaisa: r.amountPaisa,
})

export const auditOut = (r: AuditRow): AuditEntry =>
  compact({ id: r.id, at: iso(r.at), by: r.by, action: r.action, entity: r.entity, entityId: r.entityId, detail: r.detail ?? undefined })

export const staffOut = (r: StaffRowDb): StaffRecord =>
  compact({
    id: r.id, name: r.name, email: r.email, role: r.role, warehouseId: r.warehouseId, mustChangePassword: r.mustChangePassword || undefined,
    disabled: r.disabled || undefined, passwordHash: r.passwordHash ?? undefined, passwordStamp: r.passwordStamp ?? undefined,
    failedLogins: r.failedLogins || undefined, lockedUntil: isoOpt(r.lockedUntil),
  })

export const categoryIn = (c: Category, position: number): CategoryRow => ({ id: c.id, slug: c.slug, nameEn: c.name.en, nameBn: c.name.bn, icon: c.icon, position })
export const brandIn = (b: Brand, position: number): BrandRow => ({ id: b.id, nameEn: b.name.en, nameBn: b.name.bn, position })
