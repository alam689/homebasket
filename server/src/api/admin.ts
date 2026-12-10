/**
 * Back-office API (admin panel and Operations). Mirrors shared/src/adminApi.ts, which runs the same
 * rules in the browser-only demo. Every change checks a permission and writes an audit entry;
 * refunds, stock adjustments and price changes go through maker-checker approval.
 */
import { Op, type Transaction } from 'sequelize'
import type { adminApi, CustomerRow, DashboardData } from '../../../shared/src/adminApi'
import { hashPassword, passwordProblem, verifyPassword } from '../../../shared/src/password'
import {
  addMs,
  addRefundDue,
  applyDeliveryOutcome,
  applyPicks,
  BAD_LOGIN,
  checkAdjustment,
  checkProductInput,
  checkVariantPrice,
  cleanBrand,
  cleanCategory,
  cleanSlide,
  cleanStaffInput,
  confirm,
  CUSTOMER_CANCELLABLE,
  DAY,
  emailTaken,
  emptyStock,
  GONE,
  LOCK_MINUTES,
  lockedMessage,
  MAX_DELIVERY_ATTEMPTS,
  MAX_FAILED_LOGINS,
  now,
  priceChangeDetails,
  priceChangeSummary,
  publicStaff,
  refundDetails,
  REFUND_GONE,
  refundDueReason,
  RTO_BLACKLIST_THRESHOLD,
  sessionValue,
  slaState,
  stockAdjustmentDetails,
  stockAdjustmentSummary,
  transition,
} from '../../../shared/src/rules'
import {
  ApiError,
  type Approval,
  type ApprovalDetail,
  type Customer,
  type Order,
  type OrderStatus,
  type Product,
  type ProductView,
  type Refund,
  type Staff,
  type StaffAccount,
  type StaffInput,
  type StockRow,
} from '../../../shared/src/types'
import { audit, move, nextId } from '../db/ids'
import { approvalOut, auditOut, iso, movementOut, refundOut, settlementOut, slideIn, stockOut, variantIn, productIn, categoryIn, brandIn, customerOut, staffOut } from '../db/mappers'
import {
  AddressM,
  ApprovalM,
  AuditM,
  BrandM,
  CategoryM,
  CodBlockM,
  ConsentM,
  CustomerM,
  MovementM,
  OrderEventM,
  OrderM,
  ProductM,
  RefundM,
  ReturnItemM,
  ReturnM,
  SettlementM,
  SlideM,
  StaffM,
  StockM,
  VariantM,
  type ApprovalRowDb,
  type StaffRowDb,
} from '../db/models'
import { catalog, catalogChanged, findVariant, stockMap, views } from '../domain/catalog'
import { cancelOrder, deductOnDispatch, findOrder, findOrders, lockStock, mustLockOrder, refundedSoFar, saveOrder, saveStock, type OrderAgg } from '../domain/orders'
import { allStaff, requireStaff, sessionStaff, staffChanged } from '../domain/staff'
import type { Ctx } from './context'
import { findReturns, loadCustomer } from './customer'
import type { Handlers } from './handlers'

type Positioned = typeof CategoryM | typeof SlideM | typeof ProductM | typeof BrandM | typeof StaffM

/** The next position at the end of an arranged list. */
async function nextPosition(model: Positioned, t: Transaction): Promise<number> {
  const max = (await (model as typeof CategoryM).max('position', { transaction: t })) as number | null
  return (max ?? -1) + 1
}

/** Swap an item with its neighbour above (-1) or below (1). */
async function moveItem(model: typeof CategoryM, id: string, dir: -1 | 1, t: Transaction) {
  const rows = await model.findAll({ attributes: ['id', 'position'], order: [['position', 'ASC']], lock: t.LOCK.UPDATE, raw: true, transaction: t })
  const i = rows.findIndex((x) => x.id === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= rows.length) return
  await model.update({ position: rows[j].position }, { where: { id: rows[i].id }, transaction: t })
  await model.update({ position: rows[i].position }, { where: { id: rows[j].id }, transaction: t })
}

async function getOrder(t: Transaction, id: string): Promise<OrderAgg> {
  return mustLockOrder(t, id)
}

async function refundsOf(orderId: string, t?: Transaction): Promise<Refund[]> {
  const rows = await RefundM.findAll({ where: { orderId }, order: [['seq', 'DESC']], raw: true, transaction: t })
  return rows.map(refundOut)
}

async function newApproval(t: Transaction, by: Staff, a: Omit<Approval, 'id' | 'status' | 'requestedBy' | 'requestedAt'>): Promise<Approval> {
  const { id, seq } = await nextId('apr', t)
  const requestedAt = new Date()
  await ApprovalM.create(
    { id, seq, kind: a.kind, status: 'PENDING', summary: a.summary, requestedBy: by.id, requestedAt, decidedBy: null, decidedAt: null, decisionNote: null, amountPaisa: a.amountPaisa ?? null, payload: a.payload },
    { transaction: t },
  )
  await audit(t, by.id, 'approval.requested', a.kind, id, a.summary)
  return { ...a, id, status: 'PENDING', requestedBy: by.id, requestedAt: iso(requestedAt) }
}

const emailOwner = (email: string, t?: Transaction) => StaffM.findOne({ where: { email: email.trim().toLowerCase() }, raw: true, transaction: t })

async function checkEmailFree(email: string, id: string, t: Transaction) {
  const other = await emailOwner(email, t)
  if (other && other.id !== id) throw emailTaken(email)
}

/** Restock or write off goods coming back, per the warehouse's inspection. */
async function receiveGoods(t: Transaction, items: { variantId: string; qty: number }[], decisions: Record<string, { restock: number; damaged: number }>, by: string, ref: string, message: (qty: number, variantId: string) => string) {
  const stock = await lockStock(t, items.map((x) => x.variantId))
  const out: { restock: number; damaged: number }[] = []
  for (const p of items) {
    const d = decisions[p.variantId] ?? { restock: p.qty, damaged: 0 }
    if (d.restock + d.damaged !== p.qty || d.restock < 0 || d.damaged < 0) throw new ApiError('QTY', message(p.qty, p.variantId))
    const st = stock.get(p.variantId)!
    if (d.restock) {
      st.onHand += d.restock
      await move(t, p.variantId, 'RETURN_RESTOCK', d.restock, by, ref, st.avgCostPaisa)
    }
    if (d.damaged) {
      st.damaged += d.damaged
      await move(t, p.variantId, 'DAMAGE', d.damaged, by, ref)
    }
    out.push(d)
  }
  await saveStock(t, stock.values())
  return out
}

/** Change one order with the signed-in staff member's permission; saves it and returns it. */
function orderAction(ctx: Ctx, perm: Parameters<typeof requireStaff>[1], id: string, fn: (s: Staff, a: OrderAgg, t: Transaction) => Promise<void> | void) {
  return ctx.tx(async (t) => {
    const s = await requireStaff(ctx, perm, t)
    const a = await getOrder(t, id)
    await fn(s, a, t)
    await saveOrder(t, a)
    return a.o
  })
}

export const admin: Handlers<typeof adminApi> = {
  // ---------- session ----------
  staffList: async (ctx) => {
    await requireStaff(ctx)
    return (await allStaff()).map(publicStaff)
  },

  signIn: async (ctx, email, password) => {
    const found = await emailOwner(email)
    if (found?.lockedUntil && found.lockedUntil.getTime() > Date.now()) throw new ApiError('LOCKED', lockedMessage(iso(found.lockedUntil)))
    // Hash even for unknown accounts, so response time does not reveal which emails exist.
    const ok = found?.passwordHash ? await verifyPassword(password, found.passwordHash) : (await hashPassword(password), false)
    const r = await ctx.tx(async (t): Promise<{ staff: Staff } | { error: string }> => {
      const s = await StaffM.findOne({ where: { email: email.trim().toLowerCase() }, lock: t.LOCK.UPDATE, raw: true, transaction: t })
      if (!s) return { error: BAD_LOGIN }
      staffChanged(t)
      if (!ok) {
        const failed = s.failedLogins + 1
        await audit(t, s.id, 'auth.sign_in_failed', 'staff', s.id, `attempt ${failed}`)
        if (failed >= MAX_FAILED_LOGINS) {
          await StaffM.update({ failedLogins: 0, lockedUntil: new Date(addMs(LOCK_MINUTES * 60_000)) }, { where: { id: s.id }, transaction: t })
          await audit(t, s.id, 'auth.locked', 'staff', s.id, `${LOCK_MINUTES} minutes`)
          return { error: `Too many wrong passwords. The account is locked for ${LOCK_MINUTES} minutes.` }
        }
        await StaffM.update({ failedLogins: failed }, { where: { id: s.id }, transaction: t })
        return { error: BAD_LOGIN }
      }
      if (s.disabled) return { error: 'This account is disabled. Ask the super admin.' }
      await StaffM.update({ failedLogins: 0, lockedUntil: null }, { where: { id: s.id }, transaction: t })
      const rec = staffOut(s)
      ctx.signIn('admin', sessionValue(rec))
      await audit(t, s.id, 'auth.sign_in', 'staff', s.id)
      return { staff: publicStaff(rec) }
    })
    if ('error' in r) throw new ApiError('BAD_LOGIN', r.error)
    return r.staff
  },

  signOut: async (ctx) => {
    ctx.signOut('admin')
  },

  me: async (ctx) => {
    const s = await sessionStaff(ctx)
    return s ? publicStaff(s) : null
  },

  changePassword: async (ctx, current, next) => {
    const problem = passwordProblem(next)
    if (problem) throw new ApiError('WEAK_PASSWORD', problem)
    if (current === next) throw new ApiError('SAME_PASSWORD', 'Choose a password different from the current one.')
    const me = await sessionStaff(ctx, undefined, true)
    if (!me) throw new ApiError('UNAUTHENTICATED', 'Please sign in.')
    if (!(await verifyPassword(current, me.passwordHash!))) throw new ApiError('BAD_PASSWORD', 'Your current password is wrong.')
    const hash = await hashPassword(next)
    return ctx.tx(async (t) => {
      const s = await sessionStaff(ctx, t)
      if (!s) throw new ApiError('UNAUTHENTICATED', 'Please sign in.')
      const stamp = now()
      await StaffM.update({ passwordHash: hash, passwordStamp: stamp, mustChangePassword: false }, { where: { id: s.id }, transaction: t })
      staffChanged(t)
      const updated = { ...s, passwordHash: hash, passwordStamp: stamp, mustChangePassword: undefined }
      ctx.signIn('admin', sessionValue(updated))
      await audit(t, s.id, 'auth.password_changed', 'staff', s.id)
      return publicStaff(updated)
    })
  },

  staffAccounts: async (ctx): Promise<StaffAccount[]> => {
    await requireStaff(ctx, 'staff.manage')
    return (await allStaff()).map((s) => ({
      ...publicStaff(s),
      hasPassword: !!s.passwordHash,
      ...(s.lockedUntil && Date.parse(s.lockedUntil) > Date.now() ? { lockedUntil: s.lockedUntil } : {}),
    }))
  },

  createStaff: async (ctx, input, temporary) => {
    const problem = passwordProblem(temporary)
    if (problem) throw new ApiError('WEAK_PASSWORD', problem)
    const hash = await hashPassword(temporary)
    return ctx.tx(async (t) => {
      const me = await requireStaff(ctx, 'staff.manage', t)
      const v = cleanStaffInput(input)
      await checkEmailFree(v.email, '', t)
      const { id } = await nextId('st', t)
      const row: StaffRowDb = {
        id, position: await nextPosition(StaffM, t), ...v, warehouseId: me.warehouseId, mustChangePassword: true, disabled: false,
        passwordHash: hash, passwordStamp: now(), failedLogins: 0, lockedUntil: null,
      }
      await StaffM.create(row, { transaction: t })
      staffChanged(t)
      await audit(t, me.id, 'staff.created', 'staff', id, `${v.name} <${v.email}> as ${v.role}`)
      return publicStaff(staffOut(row))
    })
  },

  updateStaff: (ctx, input: StaffInput) =>
    ctx.tx(async (t) => {
      const me = await requireStaff(ctx, 'staff.manage', t)
      const all = await StaffM.findAll({ lock: t.LOCK.UPDATE, raw: true, transaction: t })
      const s = all.find((x) => x.id === input.id)
      if (!s) throw new ApiError('NOT_FOUND', 'Unknown staff account.')
      const v = cleanStaffInput(input)
      if (all.some((x) => x.id !== input.id && x.email.toLowerCase() === v.email)) throw emailTaken(v.email)
      const disabled = !!input.disabled
      if (s.id === me.id && (v.role !== s.role || disabled)) throw new ApiError('OWN_ACCOUNT', 'You cannot change your own role or disable your own account.')
      const superAdminsLeft = all.filter((x) => (x.id === s.id ? v.role === 'SUPER_ADMIN' && !disabled : x.role === 'SUPER_ADMIN' && !x.disabled)).length
      if (!superAdminsLeft) throw new ApiError('LAST_SUPER_ADMIN', 'At least one active super admin must remain.')
      const changes = [
        v.name !== s.name && `name ${s.name} → ${v.name}`,
        v.email !== s.email && `email ${s.email} → ${v.email}`,
        v.role !== s.role && `role ${s.role} → ${v.role}`,
        disabled !== s.disabled && (disabled ? 'disabled' : 'enabled'),
      ].filter(Boolean)
      if (!changes.length) return publicStaff(staffOut(s))
      // Disabling, or changing the sign-in email, ends their current sessions.
      const next: StaffRowDb = { ...s, ...v, disabled }
      if ((disabled && !s.disabled) || v.email !== s.email) next.passwordStamp = now()
      await StaffM.update({ name: next.name, email: next.email, role: next.role, disabled, passwordStamp: next.passwordStamp }, { where: { id: s.id }, transaction: t })
      staffChanged(t)
      await audit(t, me.id, 'staff.updated', 'staff', s.id, changes.join('; '))
      return publicStaff(staffOut(next))
    }),

  setStaffPassword: async (ctx, staffId, temporary) => {
    const problem = passwordProblem(temporary)
    if (problem) throw new ApiError('WEAK_PASSWORD', problem)
    const hash = await hashPassword(temporary)
    await ctx.tx(async (t) => {
      const me = await requireStaff(ctx, 'staff.manage', t)
      const s = await StaffM.findByPk(staffId, { lock: t.LOCK.UPDATE, raw: true, transaction: t })
      if (!s) throw new ApiError('NOT_FOUND', 'Unknown staff account.')
      if (s.id === me.id) throw new ApiError('OWN_ACCOUNT', 'Use Change password for your own account.')
      await StaffM.update({ passwordHash: hash, passwordStamp: now(), mustChangePassword: true, failedLogins: 0, lockedUntil: null }, { where: { id: s.id }, transaction: t })
      staffChanged(t)
      await audit(t, me.id, 'auth.password_set', 'staff', s.id, 'temporary password')
    })
  },

  // ---------- dashboard ----------
  dashboard: async (ctx): Promise<DashboardData> => {
    await requireStaff(ctx, 'dashboard')
    const [rows, delivered, stock, pendingApprovals, returnsOpen] = await Promise.all([
      OrderM.findAll({
        attributes: ['id', 'createdAt', 'status', 'totalPaisa', 'packed', 'deliveryDeadline', 'paymentStatus', 'codCollectedPaisa'],
        raw: true,
      }),
      // Only delivery entries matter for the delivery deadline.
      OrderEventM.findAll({ attributes: ['orderId', 'status', 'at'], where: { status: { [Op.in]: ['DELIVERED', 'PARTIALLY_DELIVERED'] } }, order: [['position', 'ASC']], raw: true }),
      StockM.findAll({ attributes: ['onHand', 'reserved', 'reorderLevel'], raw: true }),
      ApprovalM.count({ where: { status: 'PENDING' } }),
      ReturnM.count({ where: { status: { [Op.in]: ['REQUESTED', 'APPROVED'] } } }),
    ])
    const t = Date.now()
    const startToday = new Date()
    startToday.setHours(0, 0, 0, 0)
    const created = (o: (typeof rows)[number]) => o.createdAt.getTime()
    const counted = rows.filter((o) => !['CANCELLED', 'AWAITING_PAYMENT', 'PAYMENT_FAILED'].includes(o.status))
    const daily = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(startToday.getTime() - (6 - i) * DAY)
      const next = d.getTime() + DAY
      const xs = counted.filter((o) => created(o) >= d.getTime() && created(o) < next)
      return { date: d.toISOString(), orders: xs.length, gmvPaisa: xs.reduce((n, o) => n + o.totalPaisa, 0) }
    })
    const byStatus: DashboardData['byStatus'] = {}
    for (const o of rows) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1
    const deliveries = new Map<string, { status: OrderStatus; at: string }[]>()
    for (const e of delivered) deliveries.set(e.orderId, [...(deliveries.get(e.orderId) ?? []), { status: e.status, at: iso(e.at) }])
    const breached = rows.filter(
      (o) => o.deliveryDeadline && slaState({ status: o.status, deliveryDeadline: iso(o.deliveryDeadline), history: deliveries.get(o.id) ?? [] } as unknown as Order, t) === 'BREACHED',
    ).length
    return {
      kpis: {
        ordersToday: rows.filter((o) => created(o) >= startToday.getTime()).length,
        gmv7dPaisa: daily.reduce((n, d) => n + d.gmvPaisa, 0),
        awaitingVerification: byStatus.AWAITING_VERIFICATION ?? 0,
        toPack: rows.filter((o) => o.status === 'CONFIRMED' || (o.status === 'PACKING' && !o.packed)).length,
        toDispatch: rows.filter((o) => o.status === 'PACKING' && o.packed).length,
        onTheRoad: (byStatus.DISPATCHED ?? 0) + (byStatus.OUT_FOR_DELIVERY ?? 0) + (byStatus.DELIVERY_FAILED ?? 0),
        deadlineBreaches: breached,
        lowStock: stock.filter((s) => s.onHand - s.reserved <= s.reorderLevel).length,
        pendingApprovals,
        codWithCourierPaisa: rows.filter((o) => o.paymentStatus === 'COD_WITH_COURIER').reduce((n, o) => n + (o.codCollectedPaisa ?? 0), 0),
        returnsOpen,
      },
      daily,
      byStatus,
    }
  },

  // ---------- orders ----------
  listOrders: async (ctx) => {
    await requireStaff(ctx, 'orders.view')
    return findOrders()
  },

  orderDetail: async (ctx, id) => {
    await requireStaff(ctx, 'orders.view')
    let order = await findOrder(id)
    if (!order) throw new ApiError('NOT_FOUND', 'Order not found.')
    if (order.holdExpiresAt && Date.parse(order.holdExpiresAt) < Date.now()) order = await ctx.tx(async (t) => (await mustLockOrder(t, id)).o)
    const [customer, returns, refunds, customerOrderCount, blocked] = await Promise.all([
      loadCustomer(order.customerMobile),
      findReturns({ orderId: id }),
      refundsOf(id),
      OrderM.count({ where: { customerMobile: order.customerMobile } }),
      CodBlockM.findByPk(order.customerMobile, { raw: true }),
    ])
    // The demo answers null for an unknown customer, though its type says Customer.
    return { order, customer: (customer ?? null) as Customer, returns, refunds, customerOrderCount, blacklisted: !!blocked }
  },

  verifyByCall: (ctx, id, note) =>
    orderAction(ctx, 'orders.verify', id, async (s, { o }, t) => {
      if (o.status !== 'AWAITING_VERIFICATION') throw new ApiError('INVALID_STATE', 'Order is not awaiting verification.')
      confirm(o, `Verified by call (${s.name})${note ? `: ${note}` : ''}`)
      await audit(t, s.id, 'order.verified', 'order', o.number, note)
    }),

  cancelOrder: (ctx, id, reason) =>
    orderAction(ctx, 'orders.manage', id, async (s, a, t) => {
      if (!CUSTOMER_CANCELLABLE.includes(a.o.status)) throw new ApiError('NOT_CANCELLABLE', 'Orders cannot be cancelled after dispatch.')
      if (!reason.trim()) throw new ApiError('REASON', 'Give a cancellation reason.')
      await cancelOrder(t, a, `${reason} (by ${s.name})`)
      await audit(t, s.id, 'order.cancelled', 'order', a.o.number, reason)
    }),

  addNote: (ctx, id, text) =>
    orderAction(ctx, 'orders.view', id, async (s, { o }, t) => {
      o.notes = [...(o.notes ?? []), { at: now(), by: s.id, text }]
      await audit(t, s.id, 'order.note', 'order', o.number, text)
    }),

  // ---------- operations: packing ----------
  startPacking: (ctx, id) =>
    orderAction(ctx, 'ops.packing', id, async (s, { o }, t) => {
      transition(o, 'PACKING', `Picking started by ${s.name}`)
      await audit(t, s.id, 'order.packing_started', 'order', o.number)
    }),

  completePacking: (ctx, id, picks) =>
    orderAction(ctx, 'ops.packing', id, async (s, { o }, t) => {
      if (o.status !== 'PACKING' || o.packed) throw new ApiError('INVALID_STATE', 'Order is not being packed.')
      const { shortUnits, released } = applyPicks(o, picks)
      const stock = await lockStock(t, released.map((x) => x.variantId))
      for (const x of released) {
        const st = stock.get(x.variantId)
        if (st) st.reserved = Math.max(0, st.reserved - x.qty)
      }
      await saveStock(t, stock.values())
      await audit(t, s.id, 'order.packed', 'order', o.number, shortUnits ? `short ${shortUnits}` : undefined)
    }),

  // ---------- operations: dispatch and delivery ----------
  dispatch: (ctx, id, courier, trackingId) =>
    orderAction(ctx, 'ops.dispatch', id, async (s, { o }, t) => {
      if (o.status !== 'PACKING' || !o.packed) throw new ApiError('INVALID_STATE', 'Only packed orders can be dispatched.')
      if (courier !== 'OWN' && !trackingId.trim()) throw new ApiError('TRACKING', 'Enter the courier tracking ID.')
      transition(o, 'DISPATCHED', `Handed to ${courier}${trackingId ? ` (${trackingId})` : ''}`)
      o.courier = { provider: courier, trackingId: trackingId.trim(), dispatchedAt: o.updatedAt }
      await deductOnDispatch(t, o, s.id)
      await audit(t, s.id, 'order.dispatched', 'order', o.number, courier)
    }),

  outForDelivery: (ctx, id) =>
    orderAction(ctx, 'ops.dispatch', id, async (s, { o }, t) => {
      if (o.deliveryAttempts >= MAX_DELIVERY_ATTEMPTS) throw new ApiError('ATTEMPTS', `Maximum ${MAX_DELIVERY_ATTEMPTS} attempts reached. Return to origin.`)
      o.deliveryAttempts += 1
      transition(o, 'OUT_FOR_DELIVERY', `Attempt ${o.deliveryAttempts}`)
      await audit(t, s.id, 'order.out_for_delivery', 'order', o.number, `attempt ${o.deliveryAttempts}`)
    }),

  recordDelivery: (ctx, id, outcome) =>
    orderAction(ctx, 'ops.dispatch', id, async (s, { o }, t) => {
      applyDeliveryOutcome(o, outcome)
      await audit(t, s.id, `order.delivery_${outcome.type.toLowerCase()}`, 'order', o.number)
    }),

  returnToOrigin: (ctx, id, reason) =>
    orderAction(ctx, 'ops.dispatch', id, async (s, { o }, t) => {
      transition(o, 'RETURNED_TO_ORIGIN', reason || `Returned after ${o.deliveryAttempts} attempt(s)`)
      o.pendingReceipt = o.lines.map((l) => ({ variantId: l.variantId, qty: l.qty - l.cancelledQty })).filter((x) => x.qty > 0)
      if (o.paymentMethod === 'COD') {
        o.paymentStatus = 'UNPAID'
        // This order counts too: it is returned now, but not saved yet.
        const others = await OrderM.count({ where: { customerMobile: o.customerMobile, paymentMethod: 'COD', status: 'RETURNED_TO_ORIGIN', id: { [Op.ne]: o.id } }, transaction: t })
        const rtos = others + 1
        if (rtos >= RTO_BLACKLIST_THRESHOLD && !(await CodBlockM.findByPk(o.customerMobile, { transaction: t }))) {
          await CodBlockM.create({ mobile: o.customerMobile, at: new Date() }, { transaction: t })
          await audit(t, s.id, 'customer.cod_blocked', 'customer', o.customerMobile, `${rtos} refused COD deliveries`)
        }
      } else addRefundDue(o, o.totalPaisa - refundedSoFar(await refundsOf(o.id, t), o.id))
      await audit(t, s.id, 'order.returned_to_origin', 'order', o.number, reason)
    }),

  receiveReturnedGoods: (ctx, id, decisions) =>
    orderAction(ctx, 'ops.packing', id, async (s, { o }, t) => {
      if (!o.pendingReceipt?.length) throw new ApiError('INVALID_STATE', 'Nothing is waiting to be received.')
      await receiveGoods(t, o.pendingReceipt, decisions, s.id, o.number, (qty, variantId) => `Restocked plus damaged must equal ${qty} for ${variantId}.`)
      o.pendingReceipt = []
      o.notes = [...(o.notes ?? []), { at: now(), by: s.id, text: 'Returned goods received and inspected.' }]
      await audit(t, s.id, 'order.goods_received', 'order', o.number)
    }),

  // ---------- inventory ----------
  inventory: async (ctx) => {
    await requireStaff(ctx, 'inventory.view')
    const [{ products, categories }, stock, movements] = await Promise.all([
      catalog(),
      stockMap(),
      MovementM.findAll({ order: [['seq', 'DESC']], limit: 300, raw: true }),
    ])
    const rows = products.flatMap((product) =>
      product.variants.map((variant) => {
        const st = stock[variant.id] ?? emptyStock()
        return { product, variant, stock: st, available: st.onHand - st.reserved }
      }),
    )
    return { rows, movements: movements.map(movementOut), categories }
  },

  receiveStock: (ctx, variantId, qty, unitCostPaisa, ref) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'inventory.receive', t)
      if (!Number.isInteger(qty) || qty <= 0) throw new ApiError('QTY', 'Quantity must be a positive whole number.')
      if (!Number.isInteger(unitCostPaisa) || unitCostPaisa <= 0) throw new ApiError('COST', 'Enter the unit cost.')
      const st = (await lockStock(t, [variantId])).get(variantId)
      if (!st) throw new ApiError('NOT_FOUND', 'Unknown variant.')
      // Weighted-average cost.
      st.avgCostPaisa = Math.round((st.onHand * st.avgCostPaisa + qty * unitCostPaisa) / (st.onHand + qty))
      st.onHand += qty
      await saveStock(t, [st])
      await move(t, variantId, 'RECEIPT', qty, s.id, ref || 'Goods receipt', unitCostPaisa)
      await audit(t, s.id, 'stock.received', 'variant', (await findVariant(variantId))?.variant.sku ?? variantId, `${qty} @ ${unitCostPaisa}`)
      return stockOut(st)
    }),

  requestAdjustment: (ctx, variantId, bucket, delta, reason) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'inventory.adjust', t)
      const row = await StockM.findByPk(variantId, { raw: true, transaction: t })
      const fv = await findVariant(variantId)
      if (!row || !fv) throw new ApiError('NOT_FOUND', 'Unknown variant.')
      const st = stockOut(row)
      checkAdjustment(st, bucket, delta, reason)
      return newApproval(t, s, {
        kind: 'STOCK_ADJUSTMENT',
        summary: stockAdjustmentSummary(bucket, delta, fv.variant.sku, fv.product.name.en, reason),
        amountPaisa: Math.abs(delta) * st.avgCostPaisa,
        payload: { kind: 'STOCK_ADJUSTMENT', variantId, bucket, delta, reason },
      })
    }),

  setReorderLevel: (ctx, variantId, level) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'inventory.adjust', t)
      const st = (await lockStock(t, [variantId])).get(variantId)
      if (!st) throw new ApiError('NOT_FOUND', 'Unknown variant.')
      st.reorderLevel = Math.max(0, Math.floor(level))
      await saveStock(t, [st])
      await audit(t, s.id, 'stock.reorder_level', 'variant', variantId, String(level))
      return stockOut(st)
    }),

  // ---------- catalog ----------
  catalog: async (ctx) => {
    await requireStaff(ctx)
    const [{ products, categories, brands }, stock, pending] = await Promise.all([
      catalog(),
      stockMap(),
      ApprovalM.findAll({ where: { status: 'PENDING', kind: 'PRICE_CHANGE' }, order: [['seq', 'DESC']], raw: true }),
    ])
    const available = new Map(Object.entries(stock).map(([id, s]) => [id, Math.max(0, s.onHand - s.reserved)]))
    return { products: views(products, available), categories, brands, stock, pendingPrices: pending.map(approvalOut) }
  },

  taxonomy: async (ctx) => {
    await requireStaff(ctx, 'catalog.edit')
    const { products, categories, brands } = await catalog()
    const count = (key: 'categoryId' | 'brandId') => {
      const n: Record<string, number> = {}
      for (const p of products) n[p[key]] = (n[p[key]] ?? 0) + 1
      return n
    }
    return { categories, brands, productsByCategory: count('categoryId'), productsByBrand: count('brandId') }
  },

  saveCategory: (ctx, input) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'catalog.edit', t)
      const c = cleanCategory(input)
      if (await CategoryM.findOne({ where: { slug: c.slug, id: { [Op.ne]: c.id } }, raw: true, transaction: t })) throw new ApiError('SLUG', 'Slug must be unique.')
      const existing = c.id ? await CategoryM.findByPk(c.id, { raw: true, transaction: t }) : null
      if (!existing) {
        c.id = (await nextId('c', t)).id
        await CategoryM.create(categoryIn(c, await nextPosition(CategoryM, t)), { transaction: t })
        await audit(t, s.id, 'category.created', 'category', c.slug)
      } else {
        const { id: _id, position: _p, ...cols } = categoryIn(c, existing.position)
        await CategoryM.update(cols, { where: { id: c.id }, transaction: t })
        await audit(t, s.id, 'category.updated', 'category', c.slug)
      }
      catalogChanged(t)
      return c
    }),

  moveCategory: (ctx, id, dir) =>
    ctx.tx(async (t) => {
      await requireStaff(ctx, 'catalog.edit', t)
      await moveItem(CategoryM, id, dir, t)
      catalogChanged(t)
    }),

  deleteCategory: (ctx, id) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'catalog.edit', t)
      const c = await CategoryM.findByPk(id, { raw: true, transaction: t })
      if (!c) throw new ApiError('NOT_FOUND', 'Category not found.')
      const n = await ProductM.count({ where: { categoryId: id }, transaction: t })
      if (n) throw new ApiError('IN_USE', `${n} product(s) are in ${c.nameEn}. Move them to another category first.`)
      await CategoryM.destroy({ where: { id }, transaction: t })
      catalogChanged(t)
      await audit(t, s.id, 'category.deleted', 'category', c.slug)
    }),

  saveBrand: (ctx, input) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'catalog.edit', t)
      const b = cleanBrand(input)
      const all = await BrandM.findAll({ raw: true, transaction: t })
      if (all.some((x) => x.nameEn.toLowerCase() === b.name.en.toLowerCase() && x.id !== b.id)) throw new ApiError('NAME', `A brand named ${b.name.en} already exists.`)
      const existing = all.find((x) => x.id === b.id)
      if (!existing) {
        b.id = (await nextId('b', t)).id
        await BrandM.create(brandIn(b, await nextPosition(BrandM, t)), { transaction: t })
        await audit(t, s.id, 'brand.created', 'brand', b.id, b.name.en)
      } else {
        await BrandM.update({ nameEn: b.name.en, nameBn: b.name.bn }, { where: { id: b.id }, transaction: t })
        await audit(t, s.id, 'brand.updated', 'brand', b.id, b.name.en)
      }
      catalogChanged(t)
      return b
    }),

  deleteBrand: (ctx, id) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'catalog.edit', t)
      const b = await BrandM.findByPk(id, { raw: true, transaction: t })
      if (!b) throw new ApiError('NOT_FOUND', 'Brand not found.')
      const n = await ProductM.count({ where: { brandId: id }, transaction: t })
      if (n) throw new ApiError('IN_USE', `${n} product(s) use ${b.nameEn}. Move them to another brand first.`)
      await BrandM.destroy({ where: { id }, transaction: t })
      catalogChanged(t)
      await audit(t, s.id, 'brand.deleted', 'brand', id, b.nameEn)
    }),

  slides: async (ctx) => {
    await requireStaff(ctx, 'catalog.edit')
    return (await catalog()).slides
  },

  saveSlide: (ctx, input) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'catalog.edit', t)
      const sl = cleanSlide(input)
      const existing = sl.id ? await SlideM.findByPk(sl.id, { raw: true, transaction: t }) : null
      if (!existing) {
        sl.id = (await nextId('sl', t)).id
        await SlideM.create(slideIn(sl, await nextPosition(SlideM, t)), { transaction: t })
        await audit(t, s.id, 'slide.created', 'slide', sl.id, sl.title.en)
      } else {
        const { id: _id, position: _p, ...cols } = slideIn(sl, existing.position)
        await SlideM.update(cols, { where: { id: sl.id }, transaction: t })
        await audit(t, s.id, 'slide.updated', 'slide', sl.id, sl.title.en)
      }
      catalogChanged(t)
      return sl
    }),

  moveSlide: (ctx, id, dir) =>
    ctx.tx(async (t) => {
      await requireStaff(ctx, 'catalog.edit', t)
      await moveItem(SlideM as unknown as typeof CategoryM, id, dir, t)
      catalogChanged(t)
    }),

  deleteSlide: (ctx, id) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'catalog.edit', t)
      const sl = await SlideM.findByPk(id, { raw: true, transaction: t })
      if (!sl) throw new ApiError('NOT_FOUND', 'Slide not found.')
      await SlideM.destroy({ where: { id }, transaction: t })
      catalogChanged(t)
      await audit(t, s.id, 'slide.deleted', 'slide', id, sl.titleEn)
    }),

  /**
   * Save a product. Price changes on existing variants are not applied: they become PRICE_CHANGE
   * approvals. New variants take their price directly.
   */
  saveProduct: (ctx, product) =>
    ctx.tx(async (t) => {
      // Callers often pass a ProductView: keep its computed fields out of the stored product.
      const { available: _available, photos: _photos, ...input } = product as Product & Partial<ProductView>
      if (!input.uploadedPhotos?.length) delete input.uploadedPhotos
      const s = await requireStaff(ctx, 'catalog.edit', t)
      checkProductInput(input)
      const [category, brand] = await Promise.all([
        CategoryM.findByPk(input.categoryId, { raw: true, transaction: t }),
        BrandM.findByPk(input.brandId, { raw: true, transaction: t }),
      ])
      if (!category) throw new ApiError('CATEGORY', 'Choose a category.')
      if (!brand) throw new ApiError('BRAND', 'Choose a brand.')
      const slugTaken = await ProductM.findOne({ attributes: ['id'], where: { slug: input.slug, id: { [Op.ne]: input.id ?? '' } }, raw: true, transaction: t })
      if (!input.slug.trim() || slugTaken) throw new ApiError('SLUG', 'Slug must be unique.')
      const clashes = await VariantM.findAll({ attributes: ['sku'], where: { sku: { [Op.in]: input.variants.map((v) => v.sku) }, productId: { [Op.ne]: input.id ?? '' } }, raw: true, transaction: t })
      for (const v of input.variants) {
        if (clashes.some((x) => x.sku === v.sku)) throw new ApiError('SKU', `SKU ${v.sku} is already used.`)
        checkVariantPrice(v)
      }

      const existing = input.id ? await ProductM.findByPk(input.id, { lock: t.LOCK.UPDATE, raw: true, transaction: t }) : null
      catalogChanged(t)
      if (!existing) {
        const { id } = await nextId('p', t)
        const created: Product = { ...input, id, variants: input.variants.map((v, i) => ({ ...v, id: `${id}-v${i + 1}` })) }
        await ProductM.create(productIn(created, await nextPosition(ProductM, t)), { transaction: t })
        await VariantM.bulkCreate(created.variants.map((v, i) => variantIn(v, id, i)), { transaction: t })
        await StockM.bulkCreate(created.variants.map((v) => ({ variantId: v.id, ...emptyStock() })), { transaction: t })
        await audit(t, s.id, 'product.created', 'product', created.slug)
        return { product: created, pendingPriceChanges: 0 }
      }

      const oldVariants = (await VariantM.findAll({ where: { productId: existing.id }, order: [['position', 'ASC']], raw: true, transaction: t })).map((v) => ({
        id: v.id, sku: v.sku, pricePaisa: v.pricePaisa, mrpPaisa: v.mrpPaisa ?? undefined,
      }))
      const next: Product = { ...input, id: existing.id, variants: [] }
      const added: string[] = []
      let pending = 0
      for (const v of input.variants) {
        const old = oldVariants.find((x) => x.id === v.id)
        if (!old) {
          const nv = { ...v, id: `${existing.id}-v${Date.now().toString(36)}${next.variants.length}` }
          added.push(nv.id)
          next.variants.push(nv)
          continue
        }
        next.variants.push({ ...v, pricePaisa: old.pricePaisa, mrpPaisa: old.mrpPaisa })
        if (old.pricePaisa !== v.pricePaisa || old.mrpPaisa !== v.mrpPaisa) {
          const superseded = (await ApprovalM.findAll({ where: { status: 'PENDING', kind: 'PRICE_CHANGE' }, lock: t.LOCK.UPDATE, raw: true, transaction: t })).filter(
            (a) => a.payload.kind === 'PRICE_CHANGE' && a.payload.variantId === v.id,
          )
          if (superseded.length) {
            await ApprovalM.update({ status: 'REJECTED', decisionNote: 'Superseded by a newer request.' }, { where: { id: { [Op.in]: superseded.map((a) => a.id) } }, transaction: t })
          }
          const cost = (await StockM.findByPk(v.id, { raw: true, transaction: t }))?.avgCostPaisa ?? 0
          await newApproval(t, s, {
            kind: 'PRICE_CHANGE',
            summary: priceChangeSummary(v.sku, old.pricePaisa, v.pricePaisa, cost),
            amountPaisa: v.pricePaisa,
            payload: { kind: 'PRICE_CHANGE', productId: existing.id, variantId: v.id, pricePaisa: v.pricePaisa, mrpPaisa: v.mrpPaisa },
          })
          pending++
        }
      }
      // Variants with reserved stock cannot be removed.
      const removed = oldVariants.filter((old) => !next.variants.some((v) => v.id === old.id))
      if (removed.length) {
        const stock = await StockM.findAll({ where: { variantId: { [Op.in]: removed.map((r) => r.id) } }, raw: true, transaction: t })
        for (const old of removed) {
          if ((stock.find((x) => x.variantId === old.id)?.reserved ?? 0) > 0) throw new ApiError('VARIANT_IN_USE', `${old.sku} has reserved stock and cannot be removed.`)
        }
        await VariantM.destroy({ where: { id: { [Op.in]: removed.map((r) => r.id) } }, transaction: t })
      }
      const { id: _id, position: _p, ...cols } = productIn(next, existing.position)
      await ProductM.update(cols, { where: { id: existing.id }, transaction: t })
      for (const [i, v] of next.variants.entries()) {
        const row = variantIn(v, existing.id, i)
        if (added.includes(v.id)) await VariantM.create(row, { transaction: t })
        else await VariantM.update(row, { where: { id: v.id }, transaction: t })
      }
      if (added.length) await StockM.bulkCreate(added.map((variantId) => ({ variantId, ...emptyStock() })), { transaction: t })
      await audit(t, s.id, 'product.updated', 'product', next.slug, pending ? `${pending} price change(s) sent for approval` : undefined)
      return { product: next, pendingPriceChanges: pending }
    }),

  // ---------- returns ----------
  listReturns: async (ctx) => {
    await requireStaff(ctx, 'orders.view')
    return findReturns(undefined)
  },

  decideReturn: (ctx, id, approve, note) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'returns.manage', t)
      const r = await ReturnM.findByPk(id, { lock: t.LOCK.UPDATE, raw: true, transaction: t })
      if (!r || r.status !== 'REQUESTED') throw new ApiError('INVALID_STATE', 'Return is not awaiting a decision.')
      await ReturnM.update(
        { status: approve ? 'APPROVED' : 'REJECTED', decidedBy: s.id, note: note ? `${r.note}\n[${s.name}] ${note}`.trim() : r.note },
        { where: { id }, transaction: t },
      )
      await audit(t, s.id, approve ? 'return.approved' : 'return.rejected', 'return', id, note)
      return (await findReturns({ id }, t))[0]
    }),

  receiveReturn: (ctx, id, inspection) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'returns.manage', t)
      const r = await ReturnM.findByPk(id, { lock: t.LOCK.UPDATE, raw: true, transaction: t })
      if (!r || r.status !== 'APPROVED') throw new ApiError('INVALID_STATE', 'Approve the return before receiving it.')
      const a = await getOrder(t, r.orderId)
      const items = await ReturnItemM.findAll({ where: { returnId: id }, order: [['position', 'ASC']], raw: true, transaction: t })
      const decided = await receiveGoods(t, items, inspection, s.id, id, (qty) => `Restocked plus damaged must equal ${qty}.`)
      for (const [i, item] of items.entries()) {
        await ReturnItemM.update({ restockQty: decided[i].restock, damagedQty: decided[i].damaged }, { where: { id: item.id }, transaction: t })
        const line = a.o.lines.find((l) => l.variantId === item.variantId)
        if (line) line.returnedQty += item.qty
      }
      await saveOrder(t, a)
      await ReturnM.update({ status: 'RECEIVED' }, { where: { id }, transaction: t })
      await audit(t, s.id, 'return.received', 'return', id)
      return (await findReturns({ id }, t))[0]
    }),

  // ---------- refunds (maker-checker) ----------
  refundQueue: async (ctx) => {
    await requireStaff(ctx)
    const [owing, received, refundRows] = await Promise.all([
      findOrders({ refundDuePaisa: { [Op.gt]: 0 } }),
      findReturns({ status: 'RECEIVED', refundId: null }),
      RefundM.findAll({ order: [['seq', 'DESC']], raw: true }),
    ])
    const refunds = refundRows.map(refundOut)
    const returnOrders = received.length ? await findOrders({ id: { [Op.in]: received.map((r) => r.orderId) } }) : []
    const fromOrders = owing
      .filter((o) => (o.refundDuePaisa ?? 0) - refundedSoFar(refunds, o.id) > 0)
      .map((o) => ({ order: o, returnId: undefined as string | undefined, amountPaisa: (o.refundDuePaisa ?? 0) - refundedSoFar(refunds, o.id), reason: refundDueReason(o) }))
    const fromReturns = received.map((r) => ({
      order: returnOrders.find((o) => o.id === r.orderId)!,
      returnId: r.id as string | undefined,
      amountPaisa: r.refundPaisa,
      reason: `Customer return (${r.reason})`,
    }))
    return { queue: [...fromOrders, ...fromReturns], refunds }
  },

  initiateRefund: (ctx, input) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'refunds.initiate', t)
      const { o } = await getOrder(t, input.orderId)
      if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) throw new ApiError('AMOUNT', 'Enter a refund amount.')
      const paid = o.paymentMethod !== 'COD' ? o.totalPaisa + (o.refundDuePaisa ?? 0) : (o.codCollectedPaisa ?? 0)
      if (refundedSoFar(await refundsOf(o.id, t), o.id) + input.amountPaisa > Math.max(paid, o.totalPaisa)) throw new ApiError('AMOUNT', 'Refunds would exceed what the customer paid.')
      if (input.method !== 'CASH' && !input.account?.trim()) throw new ApiError('ACCOUNT', 'Enter the account to refund to.')
      const { id, seq } = await nextId('rf', t)
      const createdAt = new Date()
      const a = await newApproval(t, s, {
        kind: 'REFUND',
        summary: `Refund ${o.number} via ${input.method}${input.account ? ` to ${input.account}` : ''}`,
        amountPaisa: input.amountPaisa,
        payload: { kind: 'REFUND', refundId: id },
      })
      const row = {
        id, seq, orderId: o.id, orderNumber: o.number, returnId: input.returnId ?? null, amountPaisa: input.amountPaisa, method: input.method,
        account: input.account?.trim() ?? null, status: 'PENDING_APPROVAL' as const, createdAt, approvalId: a.id,
      }
      await RefundM.create(row, { transaction: t })
      if (input.returnId) await ReturnM.update({ refundId: id }, { where: { id: input.returnId }, transaction: t })
      return refundOut(row)
    }),

  // ---------- approvals ----------
  listApprovals: async (ctx) => {
    await requireStaff(ctx)
    const rows = await ApprovalM.findAll({ order: [['seq', 'DESC']], raw: true })
    const pending = rows.filter((a) => a.status === 'PENDING')
    const needsRefunds = pending.some((a) => a.payload.kind === 'REFUND')
    const [stock, refundRows] = await Promise.all([
      pending.some((a) => a.payload.kind !== 'REFUND') ? stockMap() : ({} as Record<string, StockRow>),
      needsRefunds ? RefundM.findAll({ order: [['seq', 'DESC']], raw: true }) : [],
    ])
    const refunds = refundRows.map(refundOut)
    const orderIds = [...new Set(pending.flatMap((a) => (a.payload.kind === 'REFUND' ? [refunds.find((r) => r.id === (a.payload as { refundId: string }).refundId)?.orderId ?? ''] : [])))]
    const orders = orderIds.length ? await findOrders({ id: { [Op.in]: orderIds } }) : []
    const details = async (a: ApprovalRowDb): Promise<ApprovalDetail[]> => {
      const p = a.payload
      if (p.kind === 'PRICE_CHANGE') {
        const fv = await findVariant(p.variantId)
        if (!fv) return GONE
        return priceChangeDetails(fv.product, fv.variant, stock[p.variantId]?.avgCostPaisa ?? 0, p)
      }
      if (p.kind === 'STOCK_ADJUSTMENT') {
        const fv = await findVariant(p.variantId)
        const st = stock[p.variantId]
        if (!fv || !st) return GONE
        return stockAdjustmentDetails(fv.product, fv.variant, st, p)
      }
      const rf = refunds.find((r) => r.id === p.refundId)
      if (!rf) return REFUND_GONE
      const o = orders.find((x) => x.id === rf.orderId)
      return refundDetails(rf, o, refundedSoFar(refunds, rf.orderId) - (rf.status === 'REJECTED' ? 0 : rf.amountPaisa))
    }
    return Promise.all(rows.map(async (a) => ({ ...approvalOut(a), details: a.status === 'PENDING' ? await details(a) : [] })))
  },

  decide: (ctx, approvalId, approve, note) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'approvals.decide', t)
      const a = await ApprovalM.findByPk(approvalId, { lock: t.LOCK.UPDATE, raw: true, transaction: t })
      if (!a || a.status !== 'PENDING') throw new ApiError('INVALID_STATE', 'Approval is no longer pending.')
      if (a.requestedBy === s.id) throw new ApiError('MAKER_CHECKER', 'You cannot approve your own request.')
      const decided: ApprovalRowDb = { ...a, status: approve ? 'APPROVED' : 'REJECTED', decidedBy: s.id, decidedAt: new Date(), decisionNote: note || null }
      await ApprovalM.update({ status: decided.status, decidedBy: s.id, decidedAt: decided.decidedAt, decisionNote: decided.decisionNote }, { where: { id: a.id }, transaction: t })
      const p = a.payload
      if (p.kind === 'REFUND') {
        const rf = (await RefundM.findByPk(p.refundId, { lock: t.LOCK.UPDATE, raw: true, transaction: t }))!
        await RefundM.update({ status: approve ? 'PAID' : 'REJECTED' }, { where: { id: rf.id }, transaction: t })
        const order = await getOrder(t, rf.orderId)
        if (approve) {
          if (rf.returnId) await ReturnM.update({ status: 'REFUNDED' }, { where: { id: rf.returnId }, transaction: t })
          const due = order.o.refundDuePaisa ?? 0
          const paidOut = (await RefundM.findAll({ where: { orderId: order.o.id, status: 'PAID', returnId: null }, raw: true, transaction: t })).reduce((n, r) => n + r.amountPaisa, 0)
          if (due > 0 && paidOut >= due) {
            order.o.paymentStatus = 'REFUNDED'
            await saveOrder(t, order)
          }
        } else if (rf.returnId) await ReturnM.update({ refundId: null }, { where: { id: rf.returnId }, transaction: t })
      } else if (p.kind === 'STOCK_ADJUSTMENT' && approve) {
        const st = (await lockStock(t, [p.variantId])).get(p.variantId)!
        if (p.bucket === 'onHand') {
          if (st.onHand + p.delta < st.reserved) throw new ApiError('QTY', 'Stock changed since the request: on-hand would drop below reserved.')
          st.onHand += p.delta
          await move(t, p.variantId, 'ADJUSTMENT', p.delta, s.id, `${a.id}: ${p.reason}`, st.avgCostPaisa)
        } else {
          if (st.damaged + p.delta < 0) throw new ApiError('QTY', 'Not enough damaged units recorded.')
          st.damaged += p.delta
          await move(t, p.variantId, p.delta < 0 ? 'WRITE_OFF' : 'DAMAGE', p.delta, s.id, `${a.id}: ${p.reason}`, st.avgCostPaisa)
        }
        await saveStock(t, [st])
      } else if (p.kind === 'PRICE_CHANGE' && approve) {
        await VariantM.update({ pricePaisa: p.pricePaisa, mrpPaisa: p.mrpPaisa ?? null }, { where: { id: p.variantId }, transaction: t })
        catalogChanged(t)
      }
      await audit(t, s.id, approve ? 'approval.approved' : 'approval.rejected', a.kind, a.id, note)
      return approvalOut(decided)
    }),

  // ---------- COD settlement ----------
  codSettlement: async (ctx) => {
    await requireStaff(ctx)
    const [pending, settlements] = await Promise.all([
      findOrders({ paymentStatus: 'COD_WITH_COURIER', settlementId: null }),
      SettlementM.findAll({ order: [['seq', 'DESC']], raw: true }),
    ])
    return { pending, settlements: settlements.map(settlementOut) }
  },

  settleCod: (ctx, courier, orderIds, reference, amountPaisa) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'cod.settle', t)
      if (!orderIds.length) throw new ApiError('ORDERS', 'Select orders in the settlement file.')
      if (!reference.trim()) throw new ApiError('REF', 'Enter the settlement reference.')
      // Lock in a fixed order, so two settlements never wait on each other in a cycle.
      const locked = new Map<string, OrderAgg>()
      for (const id of [...new Set(orderIds)].sort()) locked.set(id, await getOrder(t, id))
      const orders = orderIds.map((id) => locked.get(id)!)
      if (orders.some(({ o }) => o.paymentStatus !== 'COD_WITH_COURIER' || o.courier?.provider !== courier)) {
        throw new ApiError('ORDERS', `All orders must be unsettled COD with ${courier}.`)
      }
      const expected = orders.reduce((n, { o }) => n + (o.codCollectedPaisa ?? 0), 0)
      if (expected !== amountPaisa) {
        throw new ApiError('VARIANCE', `Amount does not match: expected ৳${expected / 100}, file says ৳${amountPaisa / 100}. Investigate before settling.`)
      }
      const { id, seq } = await nextId('set', t)
      const row = { id, seq, courier, reference: reference.trim(), at: new Date(), by: s.id, orderIds, amountPaisa }
      await SettlementM.create(row, { transaction: t })
      for (const a of locked.values()) {
        a.o.paymentStatus = 'COD_COLLECTED'
        a.o.settlementId = id
        await saveOrder(t, a)
      }
      await audit(t, s.id, 'cod.settled', 'settlement', row.reference, `${orders.length} orders`)
      return settlementOut(row)
    }),

  // ---------- customers ----------
  customers: async (ctx): Promise<CustomerRow[]> => {
    await requireStaff(ctx)
    const [customers, addresses, consents, orders, blocks] = await Promise.all([
      CustomerM.findAll({ order: [['seq', 'ASC']], raw: true }),
      AddressM.findAll({ order: [['seq', 'ASC']], raw: true }),
      ConsentM.findAll({ order: [['id', 'ASC']], raw: true }),
      OrderM.findAll({ attributes: ['customerMobile', 'status', 'totalPaisa', 'createdAt'], order: [['seq', 'DESC']], raw: true }),
      CodBlockM.findAll({ raw: true }),
    ])
    const blocked = new Set(blocks.map((b) => b.mobile))
    return customers.map((c) => {
      const os = orders.filter((o) => o.customerMobile === c.mobile)
      return {
        customer: customerOut(c, addresses.filter((a) => a.customerId === c.id), consents.filter((k) => k.customerId === c.id)),
        orders: os.length,
        spentPaisa: os.filter((o) => ['DELIVERED', 'PARTIALLY_DELIVERED'].includes(o.status)).reduce((n, o) => n + o.totalPaisa, 0),
        rtoCount: os.filter((o) => o.status === 'RETURNED_TO_ORIGIN').length,
        blacklisted: blocked.has(c.mobile),
        lastOrderAt: os[0] ? iso(os[0].createdAt) : undefined,
      }
    })
  },

  setCodBlock: (ctx, mobile, blocked, reason) =>
    ctx.tx(async (t) => {
      const s = await requireStaff(ctx, 'customers.manage', t)
      if (!reason.trim()) throw new ApiError('REASON', 'Give a reason.')
      await CodBlockM.destroy({ where: { mobile }, transaction: t })
      if (blocked) await CodBlockM.create({ mobile, at: new Date() }, { transaction: t })
      await audit(t, s.id, blocked ? 'customer.cod_blocked' : 'customer.cod_unblocked', 'customer', mobile, reason)
      return blocked
    }),

  // ---------- audit ----------
  auditLog: async (ctx) => {
    await requireStaff(ctx, 'audit')
    return (await AuditM.findAll({ order: [['seq', 'DESC']], limit: 500, raw: true })).map(auditOut)
  },
}
