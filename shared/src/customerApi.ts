/**
 * Customer-facing API (storefront). Mirrors the NestJS customer endpoints.
 */
import {
  addMs,
  call,
  cancel,
  checkOtp,
  codAllowed,
  computeQuote,
  confirm,
  createOrder,
  COD_LIMIT_PAISA,
  CUSTOMER_CANCELLABLE,
  DAY,
  HOLD_MINUTES,
  issueOtp,
  now,
  productViews,
  resetDb,
  RETURN_WINDOW_DAYS,
  transition,
  tx,
  type Db,
} from './db'
import {
  ApiError,
  type Address,
  type CardSummary,
  type CartLine,
  type ConsentRecord,
  type Customer,
  type Order,
  type PaymentMethod,
  type ReturnReason,
  type ReturnRequest,
} from './types'
import { runtime } from './runtime'

export const MOBILE_RE = /^01[3-9]\d{8}$/

function requireMobile(mobile: string) {
  if (!MOBILE_RE.test(mobile)) throw new ApiError('INVALID_MOBILE', 'Enter a valid 11-digit Bangladeshi mobile number.')
}

function session(): string | null {
  return runtime.sessions.get('hb.session')
}

function requireCustomer(db: Db): Customer {
  const mobile = session()
  const c = mobile ? db.customers[mobile] : undefined
  if (!c) throw new ApiError('UNAUTHENTICATED', 'Please log in.')
  return c
}

function ownOrder(db: Db, id: string): Order {
  const c = requireCustomer(db)
  const o = db.orders.find((x) => x.id === id && x.customerMobile === c.mobile)
  if (!o) throw new ApiError('NOT_FOUND', 'Order not found.')
  return o
}

/**
 * Open (or reopen after a failure) a prepaid payment. The customer may switch between bKash and
 * card until one succeeds.
 */
function startPrepaid(db: Db, id: string, method: 'BKASH' | 'CARD'): Order {
  const o = ownOrder(db, id)
  if (o.status === 'PAYMENT_FAILED') {
    transition(o, 'AWAITING_PAYMENT', 'Payment retried.')
    o.holdExpiresAt = addMs(HOLD_MINUTES * 60_000)
  }
  if (o.status !== 'AWAITING_PAYMENT') throw new ApiError('INVALID_STATE', 'Order is not awaiting payment.')
  o.paymentMethod = method
  return o
}

export const customerApi = {
  /** Home page slider: the shown slides, in order. */
  slides: () => call(() => tx((db) => db.slides.filter((s) => s.active))),

  catalog: () => call(() => tx((db) => ({ categories: db.categories, brands: db.brands, products: productViews(db) }))),

  quote: (lines: CartLine[], zoneId?: string, coupon?: string) => call(() => tx((db) => computeQuote(db, lines, zoneId, coupon))),

  codEligibility: (totalPaisa: number) =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        return { reason: codAllowed(db, c.mobile, totalPaisa), limitPaisa: COD_LIMIT_PAISA }
      }),
    ),

  // ---- auth ----
  requestLoginOtp: (mobile: string) =>
    call(() =>
      tx((db) => {
        requireMobile(mobile)
        return { devCode: issueOtp(db, `login:${mobile}`), isNew: !db.customers[mobile] }
      }),
    ),

  login: (mobile: string, code: string, profile: { name: string; marketingSms: boolean }) =>
    call(() =>
      tx((db) => {
        requireMobile(mobile)
        checkOtp(db, `login:${mobile}`, code)
        let c = db.customers[mobile]
        if (!c) {
          const at = now()
          c = {
            id: `cus-${++db.seq}`,
            mobile,
            name: profile.name.trim() || 'Customer',
            addresses: [],
            consents: [
              { purpose: 'TERMS', granted: true, at, version: '2026-12' },
              { purpose: 'MARKETING_SMS', granted: profile.marketingSms, at, version: '2026-12' },
            ],
          }
          db.customers[mobile] = c
        }
        runtime.sessions.set('hb.session', mobile)
        return c
      }),
    ),

  logout: async () => {
    runtime.sessions.remove('hb.session')
  },

  me: () =>
    call(() =>
      tx((db) => {
        const m = session()
        return m ? (db.customers[m] ?? null) : null
      }),
    ),

  updateProfile: (patch: { name: string; email?: string }) =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        c.name = patch.name.trim() || c.name
        c.email = patch.email?.trim() || undefined
        return c
      }),
    ),

  saveAddress: (a: Omit<Address, 'id'> & { id?: string }) =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        requireMobile(a.mobile)
        if (!a.areaId || !a.line.trim() || !a.recipientName.trim()) throw new ApiError('INVALID_ADDRESS', 'Complete all address fields.')
        const id = a.id ?? `adr-${++db.seq}`
        const next = { ...a, id }
        const i = c.addresses.findIndex((x) => x.id === id)
        if (i >= 0) c.addresses[i] = next
        else c.addresses.push(next)
        return next
      }),
    ),

  deleteAddress: (id: string) =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        c.addresses = c.addresses.filter((a) => a.id !== id)
        return c
      }),
    ),

  setConsent: (purpose: ConsentRecord['purpose'], granted: boolean) =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        if (purpose === 'TERMS') throw new ApiError('CONSENT_REQUIRED', 'Terms consent is required for an account.')
        c.consents.push({ purpose, granted, at: now(), version: '2026-12' })
        return c
      }),
    ),

  exportMyData: () =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        return {
          exportedAt: now(),
          customer: c,
          orders: db.orders.filter((o) => o.customerMobile === c.mobile),
          returns: db.returns.filter((r) => db.orders.some((o) => o.id === r.orderId && o.customerMobile === c.mobile)),
        }
      }),
    ),

  requestDeletion: () =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        db.deletionRequests.push({ mobile: c.mobile, at: now() })
        return true
      }),
    ),

  // ---- orders ----
  placeOrder: (
    input: { lines: CartLine[]; addressId: string; paymentMethod: PaymentMethod; coupon?: string },
    idempotencyKey: string,
  ) =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        const replay = db.idempotency[idempotencyKey]
        if (replay) return db.orders.find((o) => o.id === replay)!

        return createOrder(db, { customer: c, ...input, idempotencyKey })
      }),
    ),

  listOrders: () =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        return db.orders.filter((o) => o.customerMobile === c.mobile)
      }),
    ),

  getOrder: (id: string) => call(() => tx((db) => ownOrder(db, id))),

  cancelOrder: (id: string, reason: string) =>
    call(() =>
      tx((db) => {
        const o = ownOrder(db, id)
        if (!CUSTOMER_CANCELLABLE.includes(o.status)) throw new ApiError('NOT_CANCELLABLE', 'This order can no longer be cancelled.')
        cancel(db, o, reason || 'Cancelled by customer.')
        return o
      }),
    ),

  // ---- COD verification ----
  sendCodOtp: (id: string) =>
    call(() =>
      tx((db) => {
        const o = ownOrder(db, id)
        if (o.status !== 'AWAITING_VERIFICATION') throw new ApiError('INVALID_STATE', 'Order does not need verification.')
        return { devCode: issueOtp(db, `cod:${o.id}`) }
      }),
    ),

  verifyCod: (id: string, code: string) =>
    call(() =>
      tx((db) => {
        const o = ownOrder(db, id)
        checkOtp(db, `cod:${o.id}`, code)
        confirm(o, 'Verified by OTP.')
        return o
      }),
    ),

  switchToCod: (id: string) =>
    call(() =>
      tx((db) => {
        const o = ownOrder(db, id)
        const why = codAllowed(db, o.customerMobile, o.totalPaisa)
        if (why) throw new ApiError(why, 'Cash on delivery is not available for this order.')
        transition(o, 'AWAITING_VERIFICATION', 'Switched to cash on delivery.')
        o.paymentMethod = 'COD'
        o.paymentStatus = 'COD_PENDING'
        o.holdExpiresAt = addMs(HOLD_MINUTES * 60_000)
        return o
      }),
    ),

  // ---- bKash (tokenized checkout, simulated) ----
  bkashCreate: (id: string) =>
    call(() =>
      tx((db) => {
        const o = startPrepaid(db, id, 'BKASH')
        const paymentID = `TR${Date.now().toString(36).toUpperCase()}`
        db.bkash[paymentID] = { orderId: o.id, amount: o.totalPaisa }
        return { paymentID, amountPaisa: o.totalPaisa, orderNumber: o.number }
      }),
    ),

  /** What the bKash hosted page does: records the wallet outcome only. */
  bkashGatewaySubmit: (paymentID: string, outcome: 'success' | 'failure') =>
    call(() =>
      tx((db) => {
        const p = db.bkash[paymentID]
        if (!p) throw new ApiError('NOT_FOUND', 'Unknown payment.')
        p.outcome = outcome
        return true
      }),
    ),

  /**
   * Backend callback handler: ignores what the redirect claims and queries
   * bKash for the real status before changing the order.
   */
  bkashVerify: (paymentID: string) =>
    call(() =>
      tx((db) => {
        const p = db.bkash[paymentID]
        if (!p) throw new ApiError('NOT_FOUND', 'Unknown payment.')
        const o = ownOrder(db, p.orderId)
        if (o.status !== 'AWAITING_PAYMENT') return o
        if (p.outcome === 'success' && p.amount === o.totalPaisa) {
          o.paymentStatus = 'PAID'
          confirm(o, `bKash ${paymentID}`)
        } else {
          o.paymentStatus = 'FAILED'
          transition(o, 'PAYMENT_FAILED', p.outcome ? 'bKash reported failure.' : 'Payment not completed.')
        }
        return o
      }),
    ),

  // ---- card (hosted card gateway, simulated) ----
  cardCreate: (id: string) =>
    call(() =>
      tx((db) => {
        const o = startPrepaid(db, id, 'CARD')
        const paymentID = `CD${Date.now().toString(36).toUpperCase()}`
        db.cards[paymentID] = { orderId: o.id, amount: o.totalPaisa }
        return { paymentID, amountPaisa: o.totalPaisa, orderNumber: o.number }
      }),
    ),

  /**
   * What the gateway's hosted page reports back: the outcome and a card summary. The full card
   * number, expiry and CVV stay with the gateway and never reach this store.
   */
  cardGatewaySubmit: (paymentID: string, outcome: 'success' | 'failure', card?: CardSummary) =>
    call(() =>
      tx((db) => {
        const p = db.cards[paymentID]
        if (!p) throw new ApiError('NOT_FOUND', 'Unknown payment.')
        if (card && (!/^\d{4}$/.test(card.last4) || !['DEBIT', 'CREDIT'].includes(card.type))) throw new ApiError('CARD', 'Invalid card summary.')
        p.outcome = outcome
        p.card = card && { type: card.type, brand: card.brand, last4: card.last4 }
        return true
      }),
    ),

  /** Backend check with the gateway before the order changes, as with bKash. */
  cardVerify: (paymentID: string) =>
    call(() =>
      tx((db) => {
        const p = db.cards[paymentID]
        if (!p) throw new ApiError('NOT_FOUND', 'Unknown payment.')
        const o = ownOrder(db, p.orderId)
        if (o.status !== 'AWAITING_PAYMENT') return o
        if (p.outcome === 'success' && p.amount === o.totalPaisa && p.card) {
          o.paymentStatus = 'PAID'
          o.card = p.card
          confirm(o, `Card ${paymentID}`)
        } else {
          o.paymentStatus = 'FAILED'
          transition(o, 'PAYMENT_FAILED', p.outcome ? 'Card payment declined.' : 'Payment not completed.')
        }
        return o
      }),
    ),

  // ---- returns ----
  createReturn: (orderId: string, items: { variantId: string; qty: number }[], reason: ReturnReason, note: string) =>
    call(() =>
      tx((db) => {
        const o = ownOrder(db, orderId)
        if (!['DELIVERED', 'PARTIALLY_DELIVERED'].includes(o.status)) throw new ApiError('NOT_RETURNABLE', 'Only delivered orders can be returned.')
        const deliveredAt = [...o.history].reverse().find((h) => h.status === 'DELIVERED' || h.status === 'PARTIALLY_DELIVERED')?.at
        if (deliveredAt && Date.now() - Date.parse(deliveredAt) > RETURN_WINDOW_DAYS * DAY) {
          throw new ApiError('RETURN_WINDOW', 'The 7-day return window has closed.')
        }
        const picked = items.filter((i) => i.qty > 0)
        if (!picked.length) throw new ApiError('NO_ITEMS', 'Select at least one item to return.')
        let refund = 0
        const lines = picked.map((i) => {
          const l = o.lines.find((x) => x.variantId === i.variantId)
          if (!l) throw new ApiError('NOT_FOUND', 'Item not in order.')
          const pending = db.returns
            .filter((r) => r.orderId === o.id && r.status !== 'REJECTED')
            .flatMap((r) => r.items)
            .filter((x) => x.variantId === i.variantId)
            .reduce((n, x) => n + x.qty, 0)
          if (i.qty > l.deliveredQty - pending) throw new ApiError('QTY', `You can return at most ${l.deliveredQty - pending} of ${l.name.en}.`)
          refund += l.unitPricePaisa * i.qty
          return { variantId: i.variantId, qty: i.qty, name: l.name }
        })
        const r: ReturnRequest = {
          id: `ret-${++db.seq}`,
          orderId: o.id,
          orderNumber: o.number,
          createdAt: now(),
          status: 'REQUESTED',
          reason,
          note,
          items: lines,
          refundPaisa: refund,
        }
        db.returns.unshift(r)
        return r
      }),
    ),

  listReturns: () =>
    call(() =>
      tx((db) => {
        const c = requireCustomer(db)
        const mine = new Set(db.orders.filter((o) => o.customerMobile === c.mobile).map((o) => o.id))
        return db.returns.filter((r) => mine.has(r.orderId))
      }),
    ),

  demoReset: async () => {
    resetDb()
    runtime.sessions.remove('hb.session')
    runtime.sessions.remove('hb.admin.session')
  },
}

