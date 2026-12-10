/**
 * The shop's tables. Each record type of the API (shared/src/types.ts) has its own table; nested
 * lists (order lines, order history, return items, addresses, consents) have child tables.
 * Snapshots that are only ever read whole (an order's delivery address, a card summary, an
 * approval's payload) are JSONB.
 *
 * `seq` orders "newest first" lists (orders, audit, ...); `position` orders lists people arrange
 * (categories, slides, products). Both come from the hb_seq sequence (see ids.ts), which also
 * numbers the ids, as in "ord-1052".
 */
import { DataTypes, Op, type Model, type ModelStatic, type Optional } from 'sequelize'
import type {
  Address,
  Approval,
  CardSummary,
  ConsentRecord,
  CourierId,
  MovementType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Refund,
  ReturnReason,
  ReturnRequest,
  Role,
} from '../../../shared/src/types'
import { sequelize } from './sequelize'

const { STRING, TEXT, INTEGER, BOOLEAN, DATE, JSONB, ARRAY } = DataTypes
const id = () => ({ type: STRING(64), primaryKey: true })
const serial = () => ({ type: INTEGER, primaryKey: true, autoIncrement: true })
const str = (allowNull = false) => ({ type: STRING, allowNull })
const text = (allowNull = false) => ({ type: TEXT, allowNull })
const int = (allowNull = false) => ({ type: INTEGER, allowNull })
// Functions, not shared objects: Sequelize writes each column's name into its attribute object.
const bool = () => ({ type: BOOLEAN, allowNull: false, defaultValue: false })
const date = (allowNull = false) => ({ type: DATE, allowNull })

// Instances carry their row fields, so `raw: true` results type-check as rows.
type M<T extends object, C extends object = T> = ModelStatic<Model<T, C> & T>
const define = <T extends object, C extends object = T>(name: string, attrs: Record<keyof T, object>, indexes: object[] = []) =>
  sequelize.define(name, attrs as never, { tableName: name, indexes: indexes as never }) as unknown as M<T, C>

// ---------- catalog ----------

export interface CategoryRow { id: string; slug: string; nameEn: string; nameBn: string; icon: string; position: number }
export const CategoryM = define<CategoryRow>('categories', {
  id: id(), slug: { type: STRING, allowNull: false, unique: true }, nameEn: str(), nameBn: str(), icon: text(), position: int(),
})

export interface BrandRow { id: string; nameEn: string; nameBn: string; position: number }
export const BrandM = define<BrandRow>('brands', { id: id(), nameEn: str(), nameBn: str(), position: int() })

export interface SlideRow { id: string; image: string; titleEn: string; titleBn: string; subtitleEn: string; subtitleBn: string; link: string; active: boolean; position: number }
export const SlideM = define<SlideRow>('slides', {
  id: id(), image: text(), titleEn: str(), titleBn: str(), subtitleEn: text(), subtitleBn: text(), link: text(), active: bool(), position: int(),
})

export interface ProductRow {
  id: string; slug: string; nameEn: string; nameBn: string; descriptionEn: string; descriptionBn: string
  categoryId: string; brandId: string; image: string; bg: string; tags: string[]; active: boolean
  uploadedPhotos: string[] | null; position: number
}
export const ProductM = define<ProductRow>('products', {
  id: id(), slug: { type: STRING, allowNull: false, unique: true }, nameEn: str(), nameBn: str(), descriptionEn: text(), descriptionBn: text(),
  categoryId: { type: STRING(64), allowNull: false, references: { model: 'categories', key: 'id' } },
  brandId: { type: STRING(64), allowNull: false, references: { model: 'brands', key: 'id' } },
  image: str(), bg: str(), tags: { type: ARRAY(TEXT), allowNull: false, defaultValue: [] }, active: bool(),
  uploadedPhotos: { type: JSONB, allowNull: true }, position: int(),
}, [{ fields: ['category_id'] }, { fields: ['brand_id'] }])

export interface VariantRow { id: string; productId: string; sku: string; labelEn: string; labelBn: string; pricePaisa: number; mrpPaisa: number | null; position: number }
export const VariantM = define<VariantRow>('variants', {
  id: id(), productId: { type: STRING(64), allowNull: false, references: { model: 'products', key: 'id' }, onDelete: 'CASCADE' },
  sku: { type: STRING, allowNull: false, unique: true }, labelEn: str(), labelBn: str(), pricePaisa: int(), mrpPaisa: int(true), position: int(),
}, [{ fields: ['product_id'] }])

export interface StockRowDb { variantId: string; onHand: number; reserved: number; damaged: number; avgCostPaisa: number; reorderLevel: number }
export const StockM = define<StockRowDb>('stock', {
  variantId: { type: STRING(64), primaryKey: true }, onHand: int(), reserved: int(), damaged: int(), avgCostPaisa: int(), reorderLevel: int(),
})

export interface MovementRow { id: string; seq: number; at: Date; variantId: string; type: MovementType; qty: number; unitCostPaisa: number | null; ref: string | null; by: string }
export const MovementM = define<MovementRow>('stock_movements', {
  id: id(), seq: int(), at: date(), variantId: str(), type: str(), qty: int(), unitCostPaisa: int(true), ref: text(true), by: str(),
}, [{ fields: ['seq'] }, { fields: ['variant_id'] }])

// ---------- customers ----------

export interface CustomerRowDb { id: string; seq: number; mobile: string; name: string; email: string | null }
export const CustomerM = define<CustomerRowDb>('customers', {
  id: id(), seq: int(), mobile: { type: STRING(20), allowNull: false, unique: true }, name: str(), email: str(true),
})

export interface AddressRow extends Address { customerId: string; seq: number }
export const AddressM = define<AddressRow>('addresses', {
  id: id(), customerId: { type: STRING(64), allowNull: false, references: { model: 'customers', key: 'id' }, onDelete: 'CASCADE' }, seq: int(),
  label: str(), recipientName: str(), mobile: str(), divisionId: str(), districtId: str(), upazilaId: str(), areaId: str(), line: text(),
}, [{ fields: ['customer_id'] }])

export interface ConsentRow { id: number; customerId: string; purpose: ConsentRecord['purpose']; granted: boolean; at: Date; version: string }
export const ConsentM = define<ConsentRow, Optional<ConsentRow, 'id'>>('consents', {
  id: serial(), customerId: { type: STRING(64), allowNull: false, references: { model: 'customers', key: 'id' }, onDelete: 'CASCADE' },
  purpose: str(), granted: bool(), at: date(), version: str(),
}, [{ fields: ['customer_id'] }])

/** Mobiles blocked from cash on delivery. */
export interface CodBlockRow { mobile: string; at: Date }
export const CodBlockM = define<CodBlockRow>('cod_blocks', { mobile: { type: STRING(20), primaryKey: true }, at: date() })

export interface DeletionRequestRow { id: number; mobile: string; at: Date }
export const DeletionRequestM = define<DeletionRequestRow, Optional<DeletionRequestRow, 'id'>>('deletion_requests', { id: serial(), mobile: str(), at: date() })

// ---------- orders ----------

export interface OrderRowDb {
  id: string; seq: number; number: string; idempotencyKey: string; customerMobile: string; createdAt: Date; updatedAt: Date
  status: OrderStatus; paymentMethod: PaymentMethod; paymentStatus: PaymentStatus; card: CardSummary | null; holdExpiresAt: Date | null
  subtotalPaisa: number; discountPaisa: number; deliveryFeePaisa: number; totalPaisa: number; couponCode: string | null
  address: Address; zoneId: string; deliveryDeadline: Date | null; handoverDeadline: Date | null; deliveryAttempts: number
  cancelReason: string | null; packed: boolean; courierProvider: CourierId | null; courierTrackingId: string | null
  courierDispatchedAt: Date | null; proofOfDelivery: 'OTP' | 'PHOTO' | null; codCollectedPaisa: number | null
  settlementId: string | null; refundDuePaisa: number | null; pendingReceipt: { variantId: string; qty: number }[] | null
}
export const OrderM = define<OrderRowDb>('orders', {
  id: id(), seq: int(), number: { type: STRING, allowNull: false, unique: true }, idempotencyKey: { type: STRING, allowNull: false, unique: true },
  customerMobile: str(), createdAt: date(), updatedAt: date(), status: str(), paymentMethod: str(), paymentStatus: str(),
  card: { type: JSONB, allowNull: true }, holdExpiresAt: date(true), subtotalPaisa: int(), discountPaisa: int(), deliveryFeePaisa: int(),
  totalPaisa: int(), couponCode: str(true), address: { type: JSONB, allowNull: false }, zoneId: str(), deliveryDeadline: date(true),
  handoverDeadline: date(true), deliveryAttempts: int(), cancelReason: text(true), packed: bool(), courierProvider: str(true),
  courierTrackingId: str(true), courierDispatchedAt: date(true), proofOfDelivery: str(true), codCollectedPaisa: int(true),
  settlementId: str(true), refundDuePaisa: int(true), pendingReceipt: { type: JSONB, allowNull: true },
}, [
  { fields: ['seq'] },
  { fields: ['customer_mobile'] },
  { fields: ['status'] },
  { fields: ['payment_status'] },
  { name: 'orders_hold_expiry', fields: ['hold_expires_at'], where: { hold_expires_at: { [Op.ne]: null } } },
])

export interface OrderLineRow {
  id: number; orderId: string; position: number; productId: string; variantId: string; sku: string; nameEn: string; nameBn: string
  variantLabelEn: string; variantLabelBn: string; image: string; photo: string | null; bg: string; unitPricePaisa: number; qty: number
  pickedQty: number | null; deliveredQty: number; cancelledQty: number; returnedQty: number
}
export const OrderLineM = define<OrderLineRow, Optional<OrderLineRow, 'id'>>('order_lines', {
  id: serial(), orderId: { type: STRING(64), allowNull: false, references: { model: 'orders', key: 'id' }, onDelete: 'CASCADE' },
  position: int(), productId: str(), variantId: str(), sku: str(), nameEn: str(), nameBn: str(), variantLabelEn: str(), variantLabelBn: str(),
  image: str(), photo: text(true), bg: str(), unitPricePaisa: int(), qty: int(), pickedQty: int(true), deliveredQty: int(), cancelledQty: int(), returnedQty: int(),
}, [{ fields: ['order_id'] }])

export interface OrderEventRow { id: number; orderId: string; position: number; status: OrderStatus; at: Date; note: string | null }
export const OrderEventM = define<OrderEventRow, Optional<OrderEventRow, 'id'>>('order_events', {
  id: serial(), orderId: { type: STRING(64), allowNull: false, references: { model: 'orders', key: 'id' }, onDelete: 'CASCADE' },
  position: int(), status: str(), at: date(), note: text(true),
}, [{ fields: ['order_id'] }])

export interface OrderNoteRow { id: number; orderId: string; position: number; at: Date; by: string; text: string }
export const OrderNoteM = define<OrderNoteRow, Optional<OrderNoteRow, 'id'>>('order_notes', {
  id: serial(), orderId: { type: STRING(64), allowNull: false, references: { model: 'orders', key: 'id' }, onDelete: 'CASCADE' },
  position: int(), at: date(), by: str(), text: text(),
}, [{ fields: ['order_id'] }])

/** bKash and card gateway sessions (simulated). */
export interface PaymentRow { id: string; provider: 'BKASH' | 'CARD'; orderId: string; amount: number; outcome: 'success' | 'failure' | null; card: CardSummary | null }
export const PaymentM = define<PaymentRow>('payments', {
  id: id(), provider: str(), orderId: str(), amount: int(), outcome: str(true), card: { type: JSONB, allowNull: true },
})

export interface OtpRow { key: string; code: string; expiresAt: Date }
export const OtpM = define<OtpRow>('otps', { key: { type: STRING, primaryKey: true }, code: str(), expiresAt: date() })

// ---------- returns, refunds, approvals, settlements ----------

export interface ReturnRowDb {
  id: string; seq: number; orderId: string; orderNumber: string; createdAt: Date; status: ReturnRequest['status']; reason: ReturnReason
  note: string; refundPaisa: number; decidedBy: string | null; refundId: string | null
}
export const ReturnM = define<ReturnRowDb>('returns', {
  id: id(), seq: int(), orderId: str(), orderNumber: str(), createdAt: date(), status: str(), reason: str(), note: text(), refundPaisa: int(),
  decidedBy: str(true), refundId: str(true),
}, [{ fields: ['seq'] }, { fields: ['order_id'] }])

export interface ReturnItemRow { id: number; returnId: string; position: number; variantId: string; qty: number; nameEn: string; nameBn: string; restockQty: number | null; damagedQty: number | null }
export const ReturnItemM = define<ReturnItemRow, Optional<ReturnItemRow, 'id'>>('return_items', {
  id: serial(), returnId: { type: STRING(64), allowNull: false, references: { model: 'returns', key: 'id' }, onDelete: 'CASCADE' },
  position: int(), variantId: str(), qty: int(), nameEn: str(), nameBn: str(), restockQty: int(true), damagedQty: int(true),
}, [{ fields: ['return_id'] }])

export interface RefundRowDb {
  id: string; seq: number; orderId: string; orderNumber: string; returnId: string | null; amountPaisa: number; method: Refund['method']
  account: string | null; status: Refund['status']; createdAt: Date; approvalId: string
}
export const RefundM = define<RefundRowDb>('refunds', {
  id: id(), seq: int(), orderId: str(), orderNumber: str(), returnId: str(true), amountPaisa: int(), method: str(), account: str(true),
  status: str(), createdAt: date(), approvalId: str(),
}, [{ fields: ['seq'] }, { fields: ['order_id'] }])

export interface ApprovalRowDb {
  id: string; seq: number; kind: Approval['kind']; status: Approval['status']; summary: string; requestedBy: string; requestedAt: Date
  decidedBy: string | null; decidedAt: Date | null; decisionNote: string | null; amountPaisa: number | null; payload: Approval['payload']
}
export const ApprovalM = define<ApprovalRowDb>('approvals', {
  id: id(), seq: int(), kind: str(), status: str(), summary: text(), requestedBy: str(), requestedAt: date(), decidedBy: str(true),
  decidedAt: date(true), decisionNote: text(true), amountPaisa: int(true), payload: { type: JSONB, allowNull: false },
}, [{ fields: ['seq'] }, { fields: ['status'] }])

export interface SettlementRow { id: string; seq: number; courier: CourierId; reference: string; at: Date; by: string; orderIds: string[]; amountPaisa: number }
export const SettlementM = define<SettlementRow>('cod_settlements', {
  id: id(), seq: int(), courier: str(), reference: str(), at: date(), by: str(), orderIds: { type: ARRAY(TEXT), allowNull: false }, amountPaisa: int(),
}, [{ fields: ['seq'] }])

export interface AuditRow { id: string; seq: number; at: Date; by: string; action: string; entity: string; entityId: string; detail: string | null }
export const AuditM = define<AuditRow>('audit_log', {
  id: id(), seq: int(), at: date(), by: str(), action: str(), entity: str(), entityId: str(), detail: text(true),
}, [{ fields: ['seq'] }])

// ---------- staff and sessions ----------

export interface StaffRowDb {
  id: string; position: number; name: string; email: string; role: Role; warehouseId: string; mustChangePassword: boolean; disabled: boolean
  passwordHash: string | null; passwordStamp: string | null; failedLogins: number; lockedUntil: Date | null
}
export const StaffM = define<StaffRowDb>('staff', {
  id: id(), position: int(), name: str(), email: { type: STRING, allowNull: false, unique: true }, role: str(), warehouseId: str(),
  mustChangePassword: bool(), disabled: bool(), passwordHash: text(true), passwordStamp: str(true),
  failedLogins: { type: INTEGER, allowNull: false, defaultValue: 0 }, lockedUntil: date(true),
})

export type Scope = 'customer' | 'admin'
export interface SessionRow { token: string; scope: Scope; subject: string; createdAt: Date }
export const SessionM = define<SessionRow>('sessions', {
  token: { type: STRING(64), primaryKey: true }, scope: str(), subject: str(), createdAt: date(),
})

/** Every table, in an order that respects foreign keys when creating (reverse it to empty them). */
export const ALL_MODELS: M<never>[] = [
  CategoryM, BrandM, SlideM, ProductM, VariantM, StockM, MovementM, CustomerM, AddressM, ConsentM, CodBlockM, DeletionRequestM,
  OrderM, OrderLineM, OrderEventM, OrderNoteM, PaymentM, OtpM, ReturnM, ReturnItemM, RefundM, ApprovalM, SettlementM, AuditM,
  StaffM, SessionM,
] as never
