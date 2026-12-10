/**
 * Money is always an integer number of paisa (1 BDT = 100 paisa).
 * SRS review: never send or hold money as floating-point taka.
 */
export type Paisa = number

export type Lang = 'en' | 'bn'

export interface Localized {
  en: string
  bn: string
}

/** A home page slider image with its text and link. */
export interface Slide {
  id: string
  /** A path under the storefront root (slides/dates.jpg) or an uploaded image (data URL). */
  image: string
  title: Localized
  subtitle: Localized
  /** Where the slide's button goes, e.g. /c/groceries. Empty: no button. */
  link: string
  /** Hidden slides stay in the list but are not shown on the home page. */
  active: boolean
}

export interface Category {
  id: string
  slug: string
  name: Localized
  /** An emoji, or an uploaded image as a data URL (see isImageIcon). */
  icon: string
}

export interface Brand {
  id: string
  name: Localized
}

export interface Variant {
  id: string
  sku: string
  label: Localized
  pricePaisa: Paisa
  /** Strike-through price, if discounted. */
  mrpPaisa?: Paisa
}

export interface Product {
  id: string
  slug: string
  name: Localized
  description: Localized
  categoryId: string
  brandId: string
  image: string
  bg: string
  /** Extra search terms: transliterations and synonyms. */
  tags: string[]
  variants: Variant[]
  /** Hidden from the storefront when false. */
  active: boolean
  /**
   * Photos uploaded in the admin, as image data URLs, main first. When present they replace the
   * files in storefront/public/products/ for this product.
   */
  uploadedPhotos?: string[]
}

/** Product with live availability per variant, as the API returns it. */
export interface ProductView extends Product {
  available: Record<string, number>
  /** Photos to show, main first: uploads, else files from storefront/public/products/. Empty means show the emoji. */
  photos: string[]
}

export interface CartLine {
  productId: string
  variantId: string
  qty: number
}

// ---------- Location master (division > district > upazila > area) ----------

export interface Division {
  id: string
  name: Localized
}
export interface District {
  id: string
  divisionId: string
  name: Localized
}
export interface Upazila {
  id: string
  districtId: string
  name: Localized
}
export interface Area {
  id: string
  upazilaId: string
  name: Localized
  zoneId: string
}
export interface DeliveryZone {
  id: string
  name: Localized
  feePaisa: Paisa
  /** Same city as the dispatching warehouse: 5-day legal deadline, else 10. */
  sameCity: boolean
}

export interface Address {
  id: string
  label: string
  recipientName: string
  mobile: string
  divisionId: string
  districtId: string
  upazilaId: string
  areaId: string
  line: string
}

// ---------- Orders ----------

export type PaymentMethod = 'COD' | 'BKASH' | 'CARD'

export type CardType = 'DEBIT' | 'CREDIT'
export type CardBrand = 'VISA' | 'MASTERCARD' | 'AMEX' | 'UNIONPAY' | 'OTHER'

/** All we keep of a card: never the full number, expiry or CVV. */
export interface CardSummary {
  type: CardType
  brand: CardBrand
  last4: string
}

/**
 * Customer-visible order states. One reservation point: stock is held when the
 * order is created and released if the hold expires or the order is cancelled.
 */
export type OrderStatus =
  | 'AWAITING_PAYMENT' // bKash order created, stock held ~15 min
  | 'PAYMENT_FAILED' // bKash failed; retry, switch to COD, or cancel
  | 'AWAITING_VERIFICATION' // COD order waiting for OTP verification
  | 'CONFIRMED'
  | 'PACKING'
  | 'DISPATCHED' // handed to courier
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'PARTIALLY_DELIVERED' // customer accepted only some lines at the door
  | 'DELIVERY_FAILED' // attempt failed; will be rescheduled or returned
  | 'RETURNED_TO_ORIGIN' // undelivered parcel came back to the warehouse
  | 'CANCELLED'

export type PaymentStatus =
  | 'UNPAID'
  | 'PAID'
  | 'FAILED'
  | 'COD_PENDING'
  | 'COD_WITH_COURIER' // collected at the door, not yet settled by the courier
  | 'COD_COLLECTED' // confirmed from the courier settlement file
  | 'REFUND_PENDING'
  | 'REFUNDED'

export interface OrderLine {
  productId: string
  variantId: string
  /** Snapshots taken at order time. */
  sku: string
  name: Localized
  variantLabel: Localized
  image: string
  /** Main product photo at order time, if the product had one. */
  photo?: string
  bg: string
  unitPricePaisa: Paisa
  qty: number
  /** Picked at packing; a short pick cancels the rest of the line. */
  pickedQty?: number
  deliveredQty: number
  cancelledQty: number
  returnedQty: number
}

export interface OrderEvent {
  status: OrderStatus
  at: string
  note?: string
}

export interface Order {
  id: string
  number: string
  idempotencyKey: string
  customerMobile: string
  createdAt: string
  updatedAt: string
  status: OrderStatus
  paymentMethod: PaymentMethod
  paymentStatus: PaymentStatus
  /** The card that paid, for CARD orders. */
  card?: CardSummary
  /** Stock hold expiry while awaiting payment or verification. */
  holdExpiresAt?: string
  lines: OrderLine[]
  subtotalPaisa: Paisa
  discountPaisa: Paisa
  deliveryFeePaisa: Paisa
  totalPaisa: Paisa
  couponCode?: string
  address: Address
  zoneId: string
  /** Legal delivery deadline (Digital Commerce Operation Guidelines 2021). */
  deliveryDeadline?: string
  /** Prepaid orders must reach the courier within 48 h of payment. */
  handoverDeadline?: string
  deliveryAttempts: number
  cancelReason?: string
  history: OrderEvent[]
  /** Set by the warehouse when picking is complete. */
  packed?: boolean
  courier?: { provider: CourierId; trackingId: string; dispatchedAt: string }
  proofOfDelivery?: 'OTP' | 'PHOTO'
  /** Cash the courier collected at the door. */
  codCollectedPaisa?: number
  settlementId?: string
  /** Owed back to a prepaid customer after cancellation, short pick or rejection. */
  refundDuePaisa?: number
  /** Goods on their way back to the warehouse (return to origin or rejected at the door). */
  pendingReceipt?: { variantId: string; qty: number }[]
  notes?: { at: string; by: string; text: string }[]
}

export type ReturnReason = 'DAMAGED' | 'WRONG_ITEM' | 'EXPIRED' | 'QUALITY' | 'SIZE' | 'OTHER'

export interface ReturnRequest {
  id: string
  orderId: string
  orderNumber: string
  createdAt: string
  status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'RECEIVED' | 'REFUNDED'
  reason: ReturnReason
  note: string
  items: { variantId: string; qty: number; name: Localized; restockQty?: number; damagedQty?: number }[]
  refundPaisa: Paisa
  decidedBy?: string
  refundId?: string
}

export interface Customer {
  id: string
  mobile: string
  name: string
  email?: string
  addresses: Address[]
  consents: ConsentRecord[]
}

export interface ConsentRecord {
  purpose: 'TERMS' | 'MARKETING_SMS' | 'ANALYTICS'
  granted: boolean
  at: string
  version: string
}

export interface Quote {
  subtotalPaisa: Paisa
  discountPaisa: Paisa
  deliveryFeePaisa: Paisa
  totalPaisa: Paisa
  couponCode?: string
  couponError?: string
  lines: { line: CartLine; product: ProductView; variant: Variant; available: number }[]
}

// ---------- Back office ----------

export type CourierId = 'OWN' | 'PATHAO' | 'STEADFAST' | 'REDX'

export interface StockRow {
  /** Sellable units in the warehouse. Damaged units are NOT included. */
  onHand: number
  reserved: number
  damaged: number
  /** Weighted-average unit cost, the chosen valuation method. */
  avgCostPaisa: Paisa
  reorderLevel: number
}

export type MovementType = 'RECEIPT' | 'ADJUSTMENT' | 'SALE' | 'RETURN_RESTOCK' | 'DAMAGE' | 'WRITE_OFF'

export interface StockMovement {
  id: string
  at: string
  variantId: string
  type: MovementType
  /** Signed change to on-hand (or to damaged for DAMAGE / WRITE_OFF). */
  qty: number
  unitCostPaisa?: Paisa
  ref?: string
  by: string
}

export type Role = 'SUPER_ADMIN' | 'MANAGER' | 'WAREHOUSE' | 'DISPATCH' | 'FINANCE' | 'SUPPORT'

export type Permission =
  | 'dashboard'
  | 'orders.view'
  | 'orders.manage'
  | 'orders.verify'
  | 'ops.packing'
  | 'ops.dispatch'
  | 'inventory.view'
  | 'inventory.receive'
  | 'inventory.adjust'
  | 'catalog.edit'
  | 'returns.manage'
  | 'refunds.initiate'
  | 'cod.settle'
  | 'approvals.decide'
  | 'customers.manage'
  | 'reports'
  | 'audit'
  | 'staff.manage'

export interface Staff {
  id: string
  name: string
  email: string
  role: Role
  warehouseId: string
  /** Must set a new password before doing anything else (after a temporary one). */
  mustChangePassword?: boolean
  /** Disabled accounts cannot sign in. Staff are disabled, never deleted: the audit log refers to them. */
  disabled?: boolean
}

/** What the super admin fills in to create or edit a staff account. */
export interface StaffInput {
  /** Empty for a new account. */
  id: string
  name: string
  email: string
  role: Role
  disabled?: boolean
}

/** Staff as stored: the sign-in fields never leave the API. */
export interface StaffRecord extends Staff {
  /** PBKDF2 hash (password.ts). No hash: the account cannot sign in. */
  passwordHash?: string
  /** Changes with every password change; sessions from before it stop working. */
  passwordStamp?: string
  failedLogins?: number
  /** Locked after too many wrong passwords, until this time. */
  lockedUntil?: string
}

/** One row of the super admin's staff accounts page. */
export interface StaffAccount extends Staff {
  hasPassword: boolean
  lockedUntil?: string
}

export type ApprovalKind = 'REFUND' | 'STOCK_ADJUSTMENT' | 'PRICE_CHANGE'

/** One line of what an approval changes, shown to the approver. warn marks a figure to check. */
export interface ApprovalDetail {
  label: string
  value: string
  warn?: boolean
}

export interface Approval {
  id: string
  kind: ApprovalKind
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  summary: string
  requestedBy: string
  requestedAt: string
  decidedBy?: string
  decidedAt?: string
  decisionNote?: string
  amountPaisa?: Paisa
  payload:
    | { kind: 'REFUND'; refundId: string }
    | { kind: 'STOCK_ADJUSTMENT'; variantId: string; bucket: 'onHand' | 'damaged'; delta: number; reason: string }
    | { kind: 'PRICE_CHANGE'; productId: string; variantId: string; pricePaisa: Paisa; mrpPaisa?: Paisa }
}

export interface Refund {
  id: string
  orderId: string
  orderNumber: string
  returnId?: string
  amountPaisa: Paisa
  method: 'BKASH' | 'CARD' | 'BANK' | 'CASH'
  account?: string
  status: 'PENDING_APPROVAL' | 'PAID' | 'REJECTED'
  createdAt: string
  approvalId: string
}

export interface CodSettlement {
  id: string
  courier: CourierId
  reference: string
  at: string
  by: string
  orderIds: string[]
  amountPaisa: Paisa
}

export interface AuditEntry {
  id: string
  at: string
  by: string
  action: string
  entity: string
  entityId: string
  detail?: string
}

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}
