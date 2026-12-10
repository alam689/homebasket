/**
 * Customer API (the store). Mirrors shared/src/customerApi.ts, which runs the same rules in the
 * browser-only demo.
 */
import { Op, type Transaction, type WhereOptions } from 'sequelize'
import type { customerApi } from '../../../shared/src/customerApi'
import {
  addMs,
  COD_LIMIT_PAISA,
  codRefusal,
  confirm,
  CONSENT_VERSION,
  CUSTOMER_CANCELLABLE,
  DAY,
  deliveredAt,
  HELD_STATUSES,
  HOLD_MINUTES,
  newOtpCode,
  now,
  OTP_TTL_MS,
  requireMobile,
  RETURN_WINDOW_DAYS,
  transition,
} from '../../../shared/src/rules'
import { ApiError, type Address, type CardSummary, type Customer, type Order, type ReturnRequest } from '../../../shared/src/types'
import { customerOut, iso, returnOut } from '../db/mappers'
import {
  AddressM,
  CodBlockM,
  ConsentM,
  CustomerM,
  DeletionRequestM,
  OrderM,
  OtpM,
  PaymentM,
  ReturnItemM,
  ReturnM,
  type ReturnRowDb,
} from '../db/models'
import { nextId } from '../db/ids'
import { catalog, views, availability } from '../domain/catalog'
import { cancelOrder, checkCod, computeQuote, createOrder, findOrder, findOrders, mustLockOrder, saveOrder, type OrderAgg } from '../domain/orders'
import { resetAll } from '../db/setup'
import type { Ctx } from './context'
import { HttpError, type Handlers } from './handlers'

export async function loadCustomer(mobile: string, t?: Transaction): Promise<Customer | undefined> {
  const row = await CustomerM.findOne({ where: { mobile }, raw: true, transaction: t })
  if (!row) return undefined
  const q = [
    AddressM.findAll({ where: { customerId: row.id }, order: [['seq', 'ASC']], raw: true, transaction: t }),
    ConsentM.findAll({ where: { customerId: row.id }, order: [['id', 'ASC']], raw: true, transaction: t }),
  ] as const
  const [addresses, consents] = t ? [await q[0], await q[1]] : await Promise.all(q)
  return customerOut(row, addresses, consents)
}

async function requireCustomer(ctx: Ctx, t?: Transaction): Promise<Customer> {
  const mobile = ctx.subject('customer')
  const c = mobile ? await loadCustomer(mobile, t) : undefined
  if (!c) throw new ApiError('UNAUTHENTICATED', 'Please log in.')
  return c
}

/** Lock one of the signed-in customer's orders for changing. */
async function ownOrder(ctx: Ctx, t: Transaction, id: string): Promise<OrderAgg> {
  const c = await requireCustomer(ctx, t)
  const a = await mustLockOrder(t, id).catch(() => undefined)
  if (!a || a.o.customerMobile !== c.mobile) throw new ApiError('NOT_FOUND', 'Order not found.')
  return a
}

/** Read one of the customer's orders; an expired stock hold is applied first. */
async function readOwnOrder(ctx: Ctx, id: string): Promise<Order> {
  const c = await requireCustomer(ctx)
  const o = await findOrder(id)
  if (!o || o.customerMobile !== c.mobile) throw new ApiError('NOT_FOUND', 'Order not found.')
  if (o.holdExpiresAt && Date.parse(o.holdExpiresAt) < Date.now() && HELD_STATUSES.includes(o.status)) {
    return ctx.tx(async (t) => (await mustLockOrder(t, id)).o)
  }
  return o
}

async function issueOtp(t: Transaction, key: string): Promise<string> {
  const code = newOtpCode()
  await OtpM.upsert({ key, code, expiresAt: new Date(Date.now() + OTP_TTL_MS) }, { transaction: t })
  return code
}

async function checkOtp(t: Transaction, key: string, code: string) {
  const o = await OtpM.findByPk(key, { lock: t.LOCK.UPDATE, raw: true, transaction: t })
  if (!o || o.expiresAt.getTime() < Date.now()) throw new ApiError('OTP_EXPIRED', 'The code has expired. Request a new one.')
  if (o.code !== code.trim()) throw new ApiError('OTP_INVALID', 'Incorrect code.')
  await OtpM.destroy({ where: { key }, transaction: t })
}

/** Open (or reopen after a failure) a prepaid payment. The customer may switch between bKash and card. */
async function startPrepaid(ctx: Ctx, t: Transaction, id: string, method: 'BKASH' | 'CARD'): Promise<Order> {
  const a = await ownOrder(ctx, t, id)
  const { o } = a
  if (o.status === 'PAYMENT_FAILED') {
    transition(o, 'AWAITING_PAYMENT', 'Payment retried.')
    o.holdExpiresAt = addMs(HOLD_MINUTES * 60_000)
  }
  if (o.status !== 'AWAITING_PAYMENT') throw new ApiError('INVALID_STATE', 'Order is not awaiting payment.')
  o.paymentMethod = method
  await saveOrder(t, a)
  return o
}

async function payment(t: Transaction, paymentID: string, provider: 'BKASH' | 'CARD') {
  const p = await PaymentM.findOne({ where: { id: paymentID, provider }, lock: t.LOCK.UPDATE, raw: true, transaction: t })
  if (!p) throw new ApiError('NOT_FOUND', 'Unknown payment.')
  return p
}

/** The gateway's answer decides the order; the redirect's claim is never trusted. */
async function verifyPayment(ctx: Ctx, paymentID: string, provider: 'BKASH' | 'CARD') {
  return ctx.tx(async (t) => {
    const p = await payment(t, paymentID, provider)
    const a = await ownOrder(ctx, t, p.orderId)
    const { o } = a
    if (o.status !== 'AWAITING_PAYMENT') return o
    const paid = p.outcome === 'success' && p.amount === o.totalPaisa && (provider === 'BKASH' || !!p.card)
    if (paid) {
      o.paymentStatus = 'PAID'
      if (provider === 'CARD') o.card = p.card!
      confirm(o, provider === 'BKASH' ? `bKash ${paymentID}` : `Card ${paymentID}`)
    } else {
      o.paymentStatus = 'FAILED'
      const failed = provider === 'BKASH' ? 'bKash reported failure.' : 'Card payment declined.'
      transition(o, 'PAYMENT_FAILED', p.outcome ? failed : 'Payment not completed.')
    }
    await saveOrder(t, a)
    return o
  })
}

async function customerReturns(mobile: string, t?: Transaction): Promise<ReturnRequest[]> {
  const orderIds = (await OrderM.findAll({ attributes: ['id'], where: { customerMobile: mobile }, raw: true, transaction: t })).map((o) => o.id)
  return findReturns({ orderId: { [Op.in]: orderIds.length ? orderIds : [''] } }, t)
}

export async function findReturns(where: WhereOptions<ReturnRowDb> | undefined, t?: Transaction): Promise<ReturnRequest[]> {
  const rows = await ReturnM.findAll({ where, order: [['seq', 'DESC']], raw: true, transaction: t })
  const items = rows.length ? await ReturnItemM.findAll({ where: { returnId: { [Op.in]: rows.map((r) => r.id) } }, order: [['position', 'ASC']], raw: true, transaction: t }) : []
  return rows.map((r) => returnOut(r, items.filter((i) => i.returnId === r.id)))
}

export const customer: Handlers<typeof customerApi> = {
  slides: async () => (await catalog()).slides.filter((s) => s.active),

  catalog: async () => {
    const [{ categories, brands, products }, available] = await Promise.all([catalog(), availability()])
    return { categories, brands, products: views(products.filter((p) => p.active), available) }
  },

  quote: async (_ctx, lines, zoneId, coupon) => {
    const { stock: _stock, ...q } = await computeQuote(lines, zoneId, coupon)
    return q
  },

  codEligibility: async (ctx, totalPaisa) => {
    const c = await requireCustomer(ctx)
    const blocked = !!(await CodBlockM.findByPk(c.mobile, { raw: true }))
    return { reason: codRefusal(blocked, totalPaisa), limitPaisa: COD_LIMIT_PAISA }
  },

  // ---- auth ----
  requestLoginOtp: (ctx, mobile) =>
    ctx.tx(async (t) => {
      requireMobile(mobile)
      const devCode = await issueOtp(t, `login:${mobile}`)
      return { devCode, isNew: !(await CustomerM.findOne({ attributes: ['id'], where: { mobile }, raw: true, transaction: t })) }
    }),

  login: (ctx, mobile, code, profile) =>
    ctx.tx(async (t) => {
      requireMobile(mobile)
      await checkOtp(t, `login:${mobile}`, code)
      if (!(await CustomerM.findOne({ attributes: ['id'], where: { mobile }, raw: true, transaction: t }))) {
        const at = new Date()
        const { id, seq } = await nextId('cus', t)
        await CustomerM.create({ id, seq, mobile, name: profile.name.trim() || 'Customer', email: null }, { transaction: t })
        await ConsentM.bulkCreate(
          [
            { customerId: id, purpose: 'TERMS', granted: true, at, version: CONSENT_VERSION },
            { customerId: id, purpose: 'MARKETING_SMS', granted: profile.marketingSms, at, version: CONSENT_VERSION },
          ],
          { transaction: t },
        )
      }
      ctx.signIn('customer', mobile)
      return (await loadCustomer(mobile, t))!
    }),

  logout: async (ctx) => {
    ctx.signOut('customer')
  },

  me: async (ctx) => {
    const m = ctx.subject('customer')
    return m ? ((await loadCustomer(m)) ?? null) : null
  },

  updateProfile: (ctx, patch) =>
    ctx.tx(async (t) => {
      const c = await requireCustomer(ctx, t)
      await CustomerM.update({ name: patch.name.trim() || c.name, email: patch.email?.trim() || null }, { where: { id: c.id }, transaction: t })
      return (await loadCustomer(c.mobile, t))!
    }),

  saveAddress: (ctx, a) =>
    ctx.tx(async (t) => {
      const c = await requireCustomer(ctx, t)
      requireMobile(a.mobile)
      if (!a.areaId || !a.line.trim() || !a.recipientName.trim()) throw new ApiError('INVALID_ADDRESS', 'Complete all address fields.')
      const existing = a.id ? c.addresses.find((x) => x.id === a.id) : undefined
      const fresh = existing ? undefined : await nextId('adr', t)
      const id = existing ? existing.id : fresh!.id
      const next = { ...a, id } as Address
      const cols = { label: next.label, recipientName: next.recipientName, mobile: next.mobile, divisionId: next.divisionId, districtId: next.districtId, upazilaId: next.upazilaId, areaId: next.areaId, line: next.line }
      if (existing) await AddressM.update(cols, { where: { id, customerId: c.id }, transaction: t })
      else await AddressM.create({ id, customerId: c.id, seq: fresh!.seq, ...cols }, { transaction: t })
      return next
    }),

  deleteAddress: (ctx, id) =>
    ctx.tx(async (t) => {
      const c = await requireCustomer(ctx, t)
      await AddressM.destroy({ where: { id, customerId: c.id }, transaction: t })
      return (await loadCustomer(c.mobile, t))!
    }),

  setConsent: (ctx, purpose, granted) =>
    ctx.tx(async (t) => {
      const c = await requireCustomer(ctx, t)
      if (purpose === 'TERMS') throw new ApiError('CONSENT_REQUIRED', 'Terms consent is required for an account.')
      await ConsentM.create({ customerId: c.id, purpose, granted, at: new Date(), version: CONSENT_VERSION }, { transaction: t })
      return (await loadCustomer(c.mobile, t))!
    }),

  exportMyData: async (ctx) => {
    const c = await requireCustomer(ctx)
    const [orders, returns] = await Promise.all([findOrders({ customerMobile: c.mobile }), customerReturns(c.mobile)])
    return { exportedAt: now(), customer: c, orders, returns }
  },

  requestDeletion: (ctx) =>
    ctx.tx(async (t) => {
      const c = await requireCustomer(ctx, t)
      await DeletionRequestM.create({ mobile: c.mobile, at: new Date() }, { transaction: t })
      return true
    }),

  // ---- orders ----
  placeOrder: async (ctx, input, idempotencyKey) => {
    const replay = async () => {
      const prior = await OrderM.findOne({ attributes: ['id'], where: { idempotencyKey }, raw: true })
      return prior ? findOrder(prior.id) : undefined
    }
    try {
      return await ctx.tx(async (t) => {
        const c = await requireCustomer(ctx, t)
        const prior = await OrderM.findOne({ attributes: ['id'], where: { idempotencyKey }, raw: true, transaction: t })
        if (prior) return (await findOrder(prior.id, t))!
        return createOrder(t, { customer: c, ...input, idempotencyKey })
      })
    } catch (e) {
      // The same key sent twice at once: the second insert fails on the unique key. Answer with the first.
      if ((e as { name?: string }).name === 'SequelizeUniqueConstraintError') {
        const o = await replay()
        if (o) return o
      }
      throw e
    }
  },

  listOrders: async (ctx) => {
    const c = await requireCustomer(ctx)
    return findOrders({ customerMobile: c.mobile })
  },

  getOrder: (ctx, id) => readOwnOrder(ctx, id),

  cancelOrder: (ctx, id, reason) =>
    ctx.tx(async (t) => {
      const a = await ownOrder(ctx, t, id)
      if (!CUSTOMER_CANCELLABLE.includes(a.o.status)) throw new ApiError('NOT_CANCELLABLE', 'This order can no longer be cancelled.')
      await cancelOrder(t, a, reason || 'Cancelled by customer.')
      await saveOrder(t, a)
      return a.o
    }),

  // ---- COD verification ----
  sendCodOtp: (ctx, id) =>
    ctx.tx(async (t) => {
      const { o } = await ownOrder(ctx, t, id)
      if (o.status !== 'AWAITING_VERIFICATION') throw new ApiError('INVALID_STATE', 'Order does not need verification.')
      return { devCode: await issueOtp(t, `cod:${o.id}`) }
    }),

  verifyCod: (ctx, id, code) =>
    ctx.tx(async (t) => {
      const a = await ownOrder(ctx, t, id)
      await checkOtp(t, `cod:${a.o.id}`, code)
      confirm(a.o, 'Verified by OTP.')
      await saveOrder(t, a)
      return a.o
    }),

  switchToCod: (ctx, id) =>
    ctx.tx(async (t) => {
      const a = await ownOrder(ctx, t, id)
      const { o } = a
      await checkCod(o.customerMobile, o.totalPaisa, t, 'Cash on delivery is not available for this order.')
      transition(o, 'AWAITING_VERIFICATION', 'Switched to cash on delivery.')
      o.paymentMethod = 'COD'
      o.paymentStatus = 'COD_PENDING'
      o.holdExpiresAt = addMs(HOLD_MINUTES * 60_000)
      await saveOrder(t, a)
      return o
    }),

  // ---- bKash (tokenized checkout, simulated) ----
  bkashCreate: (ctx, id) =>
    ctx.tx(async (t) => {
      const o = await startPrepaid(ctx, t, id, 'BKASH')
      const paymentID = `TR${Date.now().toString(36).toUpperCase()}`
      await PaymentM.create({ id: paymentID, provider: 'BKASH', orderId: o.id, amount: o.totalPaisa, outcome: null, card: null }, { transaction: t })
      return { paymentID, amountPaisa: o.totalPaisa, orderNumber: o.number }
    }),

  /** What the bKash hosted page does: records the wallet outcome only. */
  bkashGatewaySubmit: (ctx, paymentID, outcome) =>
    ctx.tx(async (t) => {
      await payment(t, paymentID, 'BKASH')
      await PaymentM.update({ outcome }, { where: { id: paymentID }, transaction: t })
      return true
    }),

  bkashVerify: (ctx, paymentID) => verifyPayment(ctx, paymentID, 'BKASH'),

  // ---- card (hosted card gateway, simulated) ----
  cardCreate: (ctx, id) =>
    ctx.tx(async (t) => {
      const o = await startPrepaid(ctx, t, id, 'CARD')
      const paymentID = `CD${Date.now().toString(36).toUpperCase()}`
      await PaymentM.create({ id: paymentID, provider: 'CARD', orderId: o.id, amount: o.totalPaisa, outcome: null, card: null }, { transaction: t })
      return { paymentID, amountPaisa: o.totalPaisa, orderNumber: o.number }
    }),

  /** The gateway reports the outcome and a card summary; the full number, expiry and CVV never arrive here. */
  cardGatewaySubmit: (ctx, paymentID, outcome, card?: CardSummary) =>
    ctx.tx(async (t) => {
      await payment(t, paymentID, 'CARD')
      if (card && (!/^\d{4}$/.test(card.last4) || !['DEBIT', 'CREDIT'].includes(card.type))) throw new ApiError('CARD', 'Invalid card summary.')
      await PaymentM.update({ outcome, card: card ? { type: card.type, brand: card.brand, last4: card.last4 } : null }, { where: { id: paymentID }, transaction: t })
      return true
    }),

  cardVerify: (ctx, paymentID) => verifyPayment(ctx, paymentID, 'CARD'),

  // ---- returns ----
  createReturn: (ctx, orderId, items, reason, note) =>
    ctx.tx(async (t) => {
      const { o } = await ownOrder(ctx, t, orderId)
      if (!['DELIVERED', 'PARTIALLY_DELIVERED'].includes(o.status)) throw new ApiError('NOT_RETURNABLE', 'Only delivered orders can be returned.')
      const at = deliveredAt(o)
      if (at && Date.now() - Date.parse(at) > RETURN_WINDOW_DAYS * DAY) throw new ApiError('RETURN_WINDOW', 'The 7-day return window has closed.')
      const picked = items.filter((i) => i.qty > 0)
      if (!picked.length) throw new ApiError('NO_ITEMS', 'Select at least one item to return.')
      const earlier = (await findReturns({ orderId: o.id }, t)).filter((r) => r.status !== 'REJECTED').flatMap((r) => r.items)
      let refund = 0
      const lines = picked.map((i) => {
        const l = o.lines.find((x) => x.variantId === i.variantId)
        if (!l) throw new ApiError('NOT_FOUND', 'Item not in order.')
        const pending = earlier.filter((x) => x.variantId === i.variantId).reduce((n, x) => n + x.qty, 0)
        if (i.qty > l.deliveredQty - pending) throw new ApiError('QTY', `You can return at most ${l.deliveredQty - pending} of ${l.name.en}.`)
        refund += l.unitPricePaisa * i.qty
        return { variantId: i.variantId, qty: i.qty, name: l.name }
      })
      const { id, seq } = await nextId('ret', t)
      const createdAt = new Date()
      await ReturnM.create({ id, seq, orderId: o.id, orderNumber: o.number, createdAt, status: 'REQUESTED', reason, note, refundPaisa: refund, decidedBy: null, refundId: null }, { transaction: t })
      await ReturnItemM.bulkCreate(lines.map((x, i) => ({ returnId: id, position: i, variantId: x.variantId, qty: x.qty, nameEn: x.name.en, nameBn: x.name.bn, restockQty: null, damagedQty: null })), { transaction: t })
      const r: ReturnRequest = { id, orderId: o.id, orderNumber: o.number, createdAt: iso(createdAt), status: 'REQUESTED', reason, note, items: lines, refundPaisa: refund }
      return r
    }),

  listReturns: async (ctx) => {
    const c = await requireCustomer(ctx)
    return customerReturns(c.mobile)
  },

  /** Empties every table and reloads the sample data. Off unless HB_ALLOW_DEMO_RESET=1. */
  demoReset: async (ctx) => {
    if (process.env.HB_ALLOW_DEMO_RESET !== '1') throw new HttpError(403, 'FORBIDDEN', 'Resetting the data is turned off on this server.')
    await resetAll()
    ctx.signOut('customer')
    ctx.signOut('admin')
  },
}
