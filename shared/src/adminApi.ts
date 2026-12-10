/**
 * Back-office API (admin panel, including the Operations section).
 * Mirrors the NestJS admin endpoints. Every mutation checks a permission,
 * writes an audit entry, and refunds, stock adjustments and price changes go
 * through maker-checker approval.
 */
import {
  addMs,
  audit,
  call,
  cancel,
  confirm,
  CUSTOMER_CANCELLABLE,
  DAY,
  deductOnDispatch,
  findVariant,
  MAX_DELIVERY_ATTEMPTS,
  move,
  nextId,
  now,
  productViews,
  transition,
  tx,
  type Db,
} from './db'
import {
  ApiError,
  type Approval,
  type ApprovalDetail,
  type CourierId,
  type Customer,
  type Order,
  type OrderStatus,
  type Permission,
  type Brand,
  type Category,
  type Product,
  type ProductView,
  type Refund,
  type Slide,
  type Staff,
  type StaffAccount,
  type StaffInput,
  type StaffRecord,
} from './types'
import { hashPassword, passwordProblem, verifyPassword } from './password'
import {
  addRefundDue,
  applyDeliveryOutcome,
  applyPicks,
  BAD_LOGIN,
  checkAdjustment,
  checkProductInput,
  checkStaff,
  checkVariantPrice,
  cleanBrand,
  cleanCategory,
  cleanSlide,
  cleanStaffInput,
  emailTaken,
  emptyStock,
  GONE,
  LOCK_MINUTES,
  lockedMessage,
  MAX_FAILED_LOGINS,
  priceChangeDetails,
  priceChangeSummary,
  publicStaff,
  refundDetails,
  REFUND_GONE,
  refundDueReason,
  RTO_BLACKLIST_THRESHOLD,
  sessionStaffOf,
  sessionValue,
  slaState,
  stockAdjustmentDetails,
  stockAdjustmentSummary,
  type DeliveryOutcome,
} from './rules'
import { runtime } from './runtime'

// Shared with the API server; re-exported for the apps.
export { can, handoverState, PERMISSIONS, slaState, type DeliveryOutcome, type SlaState } from './rules'

const SESSION = 'hb.admin.session'

function sessionStaff(db: Db): StaffRecord | undefined {
  return sessionStaffOf(runtime.sessions.get(SESSION), (id) => db.staff.find((x) => x.id === id))
}

/** Check a staff form, and that the email is not used by anyone else. */
function cleanStaff(db: Db, input: StaffInput) {
  const v = cleanStaffInput(input)
  if (db.staff.some((x) => x.id !== input.id && x.email.toLowerCase() === v.email)) throw emailTaken(v.email)
  return v
}

const findByEmail = (db: Db, email: string) => db.staff.find((x) => x.email.toLowerCase() === email.trim().toLowerCase())

function requireStaff(db: Db, perm?: Permission): Staff {
  return checkStaff(sessionStaff(db), perm)
}

function getOrder(db: Db, id: string): Order {
  const o = db.orders.find((x) => x.id === id)
  if (!o) throw new ApiError('NOT_FOUND', 'Order not found.')
  return o
}

function newApproval(db: Db, by: Staff, a: Omit<Approval, 'id' | 'status' | 'requestedBy' | 'requestedAt'>): Approval {
  const approval: Approval = { ...a, id: nextId(db, 'apr'), status: 'PENDING', requestedBy: by.id, requestedAt: now() }
  db.approvals.unshift(approval)
  audit(db, by.id, 'approval.requested', a.kind, approval.id, a.summary)
  return approval
}

/** What an approver needs to see before deciding: the request against the live figures it changes. */
function approvalDetails(db: Db, a: Approval): ApprovalDetail[] {
  const p = a.payload
  if (p.kind === 'PRICE_CHANGE') {
    const fv = findVariant(db, p.variantId)
    if (!fv) return GONE
    return priceChangeDetails(fv.product, fv.variant, db.stock[p.variantId]?.avgCostPaisa ?? 0, p)
  }
  if (p.kind === 'STOCK_ADJUSTMENT') {
    const fv = findVariant(db, p.variantId)
    const st = db.stock[p.variantId]
    if (!fv || !st) return GONE
    return stockAdjustmentDetails(fv.product, fv.variant, st, p)
  }
  const rf = db.refunds.find((r) => r.id === p.refundId)
  if (!rf) return REFUND_GONE
  const o = db.orders.find((x) => x.id === rf.orderId)
  return refundDetails(rf, o, refundedSoFar(db, rf.orderId) - (rf.status === 'REJECTED' ? 0 : rf.amountPaisa))
}

function refundedSoFar(db: Db, orderId: string) {
  return db.refunds.filter((r) => r.orderId === orderId && r.status !== 'REJECTED').reduce((n, r) => n + r.amountPaisa, 0)
}

export interface DashboardData {
  kpis: {
    ordersToday: number
    gmv7dPaisa: number
    awaitingVerification: number
    toPack: number
    toDispatch: number
    onTheRoad: number
    deadlineBreaches: number
    lowStock: number
    pendingApprovals: number
    codWithCourierPaisa: number
    returnsOpen: number
  }
  daily: { date: string; orders: number; gmvPaisa: number }[]
  byStatus: Partial<Record<OrderStatus, number>>
}

export interface CustomerRow {
  customer: Customer
  orders: number
  spentPaisa: number
  rtoCount: number
  blacklisted: boolean
  lastOrderAt?: string
}

export const adminApi = {
  // ---------- session ----------
  /** Names and roles of all staff, for showing who did what. Signed-in staff only. */
  staffList: () =>
    call(() =>
      tx((db) => {
        requireStaff(db)
        return db.staff.map(publicStaff)
      }),
    ),

  /**
   * Sign in with email and password. After MAX_FAILED_LOGINS wrong passwords in a row the account
   * is locked for LOCK_MINUTES. Unknown emails and wrong passwords get the same answer.
   */
  signIn: async (email: string, password: string) => {
    const found = await call(() =>
      tx((db) => {
        const s = findByEmail(db, email)
        return s ? { hash: s.passwordHash, lockedUntil: s.lockedUntil } : null
      }),
    )
    if (found?.lockedUntil && Date.parse(found.lockedUntil) > Date.now()) throw new ApiError('LOCKED', lockedMessage(found.lockedUntil))
    // Hash even for unknown accounts, so response time does not reveal which emails exist.
    const ok = found?.hash ? await verifyPassword(password, found.hash) : (await hashPassword(password), false)
    const r = await call(() =>
      tx((db): { staff: Staff } | { error: string } => {
        const s = findByEmail(db, email)
        if (!s) return { error: BAD_LOGIN }
        if (!ok) {
          s.failedLogins = (s.failedLogins ?? 0) + 1
          audit(db, s.id, 'auth.sign_in_failed', 'staff', s.id, `attempt ${s.failedLogins}`)
          if (s.failedLogins >= MAX_FAILED_LOGINS) {
            s.failedLogins = 0
            s.lockedUntil = addMs(LOCK_MINUTES * 60_000)
            audit(db, s.id, 'auth.locked', 'staff', s.id, `${LOCK_MINUTES} minutes`)
            return { error: `Too many wrong passwords. The account is locked for ${LOCK_MINUTES} minutes.` }
          }
          return { error: BAD_LOGIN }
        }
        if (s.disabled) return { error: 'This account is disabled. Ask the super admin.' }
        delete s.failedLogins
        delete s.lockedUntil
        runtime.sessions.set(SESSION, sessionValue(s))
        audit(db, s.id, 'auth.sign_in', 'staff', s.id)
        return { staff: publicStaff(s) }
      }),
    )
    if ('error' in r) throw new ApiError('BAD_LOGIN', r.error)
    return r.staff
  },

  signOut: async () => {
    runtime.sessions.remove(SESSION)
  },

  me: () =>
    call(() =>
      tx((db) => {
        const s = sessionStaff(db)
        return s ? publicStaff(s) : null
      }),
    ),

  /** Change your own password. Other sessions of this account end; this one continues. */
  changePassword: async (current: string, next: string) => {
    const problem = passwordProblem(next)
    if (problem) throw new ApiError('WEAK_PASSWORD', problem)
    if (current === next) throw new ApiError('SAME_PASSWORD', 'Choose a password different from the current one.')
    const me = await call(() =>
      tx((db) => {
        const s = sessionStaff(db)
        if (!s) throw new ApiError('UNAUTHENTICATED', 'Please sign in.')
        return { hash: s.passwordHash! }
      }),
    )
    if (!(await verifyPassword(current, me.hash))) throw new ApiError('BAD_PASSWORD', 'Your current password is wrong.')
    const hash = await hashPassword(next)
    return call(() =>
      tx((db) => {
        const s = sessionStaff(db)
        if (!s) throw new ApiError('UNAUTHENTICATED', 'Please sign in.')
        s.passwordHash = hash
        s.passwordStamp = now()
        delete s.mustChangePassword
        runtime.sessions.set(SESSION, sessionValue(s))
        audit(db, s.id, 'auth.password_changed', 'staff', s.id)
        return publicStaff(s)
      }),
    )
  },

  /** Staff accounts with their sign-in state. Super admin only. */
  staffAccounts: () =>
    call(() =>
      tx((db): StaffAccount[] => {
        requireStaff(db, 'staff.manage')
        return db.staff.map((s) => ({
          ...publicStaff(s),
          hasPassword: !!s.passwordHash,
          ...(s.lockedUntil && Date.parse(s.lockedUntil) > Date.now() ? { lockedUntil: s.lockedUntil } : {}),
        }))
      }),
    ),

  /**
   * Give another staff member a temporary password: it unlocks the account, ends their sessions,
   * and they must choose a new password when they sign in. Super admin only.
   */
  /** Create a staff account with a temporary password, which they change at first sign-in. Super admin only. */
  createStaff: async (input: StaffInput, temporary: string) => {
    const problem = passwordProblem(temporary)
    if (problem) throw new ApiError('WEAK_PASSWORD', problem)
    const hash = await hashPassword(temporary)
    return call(() =>
      tx((db) => {
        const me = requireStaff(db, 'staff.manage')
        const v = cleanStaff(db, { ...input, id: '' })
        const s: StaffRecord = {
          id: nextId(db, 'st'),
          ...v,
          warehouseId: me.warehouseId,
          passwordHash: hash,
          passwordStamp: now(),
          mustChangePassword: true,
        }
        db.staff.push(s)
        audit(db, me.id, 'staff.created', 'staff', s.id, `${s.name} <${s.email}> as ${s.role}`)
        return publicStaff(s)
      }),
    )
  },

  /**
   * Edit name, email, role, or disable/enable an account. You cannot change your own role or
   * disable yourself, and at least one active super admin must remain. Super admin only.
   */
  updateStaff: (input: StaffInput) =>
    call(() =>
      tx((db) => {
        const me = requireStaff(db, 'staff.manage')
        const s = db.staff.find((x) => x.id === input.id)
        if (!s) throw new ApiError('NOT_FOUND', 'Unknown staff account.')
        const v = cleanStaff(db, input)
        const disabled = !!input.disabled
        if (s.id === me.id && (v.role !== s.role || disabled)) throw new ApiError('OWN_ACCOUNT', 'You cannot change your own role or disable your own account.')
        const superAdminsLeft = db.staff.filter((x) => (x.id === s.id ? v.role === 'SUPER_ADMIN' && !disabled : x.role === 'SUPER_ADMIN' && !x.disabled)).length
        if (!superAdminsLeft) throw new ApiError('LAST_SUPER_ADMIN', 'At least one active super admin must remain.')
        const changes = [
          v.name !== s.name && `name ${s.name} → ${v.name}`,
          v.email !== s.email && `email ${s.email} → ${v.email}`,
          v.role !== s.role && `role ${s.role} → ${v.role}`,
          disabled !== !!s.disabled && (disabled ? 'disabled' : 'enabled'),
        ].filter(Boolean)
        if (!changes.length) return publicStaff(s)
        // Disabling, or changing the sign-in email, ends their current sessions.
        if ((disabled && !s.disabled) || v.email !== s.email) s.passwordStamp = now()
        Object.assign(s, v)
        if (disabled) s.disabled = true
        else delete s.disabled
        audit(db, me.id, 'staff.updated', 'staff', s.id, changes.join('; '))
        return publicStaff(s)
      }),
    ),

  setStaffPassword: async (staffId: string, temporary: string) => {
    const problem = passwordProblem(temporary)
    if (problem) throw new ApiError('WEAK_PASSWORD', problem)
    const hash = await hashPassword(temporary)
    return call(() =>
      tx((db) => {
        const me = requireStaff(db, 'staff.manage')
        const s = db.staff.find((x) => x.id === staffId)
        if (!s) throw new ApiError('NOT_FOUND', 'Unknown staff account.')
        if (s.id === me.id) throw new ApiError('OWN_ACCOUNT', 'Use Change password for your own account.')
        s.passwordHash = hash
        s.passwordStamp = now()
        s.mustChangePassword = true
        delete s.failedLogins
        delete s.lockedUntil
        audit(db, me.id, 'auth.password_set', 'staff', s.id, 'temporary password')
      }),
    )
  },

  // ---------- dashboard ----------
  dashboard: () =>
    call(() =>
      tx((db): DashboardData => {
        requireStaff(db, 'dashboard')
        const t = Date.now()
        const startToday = new Date()
        startToday.setHours(0, 0, 0, 0)
        const counted = db.orders.filter((o) => !['CANCELLED', 'AWAITING_PAYMENT', 'PAYMENT_FAILED'].includes(o.status))
        const daily = Array.from({ length: 7 }, (_, i) => {
          const d = new Date(startToday.getTime() - (6 - i) * DAY)
          const next = d.getTime() + DAY
          const xs = counted.filter((o) => Date.parse(o.createdAt) >= d.getTime() && Date.parse(o.createdAt) < next)
          return { date: d.toISOString(), orders: xs.length, gmvPaisa: xs.reduce((n, o) => n + o.totalPaisa, 0) }
        })
        const byStatus: DashboardData['byStatus'] = {}
        for (const o of db.orders) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1
        return {
          kpis: {
            ordersToday: db.orders.filter((o) => Date.parse(o.createdAt) >= startToday.getTime()).length,
            gmv7dPaisa: daily.reduce((n, d) => n + d.gmvPaisa, 0),
            awaitingVerification: byStatus.AWAITING_VERIFICATION ?? 0,
            toPack: db.orders.filter((o) => o.status === 'CONFIRMED' || (o.status === 'PACKING' && !o.packed)).length,
            toDispatch: db.orders.filter((o) => o.status === 'PACKING' && o.packed).length,
            onTheRoad: (byStatus.DISPATCHED ?? 0) + (byStatus.OUT_FOR_DELIVERY ?? 0) + (byStatus.DELIVERY_FAILED ?? 0),
            deadlineBreaches: db.orders.filter((o) => slaState(o, t) === 'BREACHED').length,
            lowStock: Object.values(db.stock).filter((s) => s.onHand - s.reserved <= s.reorderLevel).length,
            pendingApprovals: db.approvals.filter((a) => a.status === 'PENDING').length,
            codWithCourierPaisa: db.orders.filter((o) => o.paymentStatus === 'COD_WITH_COURIER').reduce((n, o) => n + (o.codCollectedPaisa ?? 0), 0),
            returnsOpen: db.returns.filter((r) => r.status === 'REQUESTED' || r.status === 'APPROVED').length,
          },
          daily,
          byStatus,
        }
      }),
    ),

  // ---------- orders ----------
  listOrders: () =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'orders.view')
        return db.orders
      }),
    ),

  orderDetail: (id: string) =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'orders.view')
        const order = getOrder(db, id)
        return {
          order,
          customer: db.customers[order.customerMobile] ?? null,
          returns: db.returns.filter((r) => r.orderId === id),
          refunds: db.refunds.filter((r) => r.orderId === id),
          customerOrderCount: db.orders.filter((o) => o.customerMobile === order.customerMobile).length,
          blacklisted: db.codBlacklist.includes(order.customerMobile),
        }
      }),
    ),

  verifyByCall: (id: string, note: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'orders.verify')
        const o = getOrder(db, id)
        if (o.status !== 'AWAITING_VERIFICATION') throw new ApiError('INVALID_STATE', 'Order is not awaiting verification.')
        confirm(o, `Verified by call (${s.name})${note ? `: ${note}` : ''}`)
        audit(db, s.id, 'order.verified', 'order', o.number, note)
        return o
      }),
    ),

  cancelOrder: (id: string, reason: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'orders.manage')
        const o = getOrder(db, id)
        if (!CUSTOMER_CANCELLABLE.includes(o.status)) throw new ApiError('NOT_CANCELLABLE', 'Orders cannot be cancelled after dispatch.')
        if (!reason.trim()) throw new ApiError('REASON', 'Give a cancellation reason.')
        cancel(db, o, `${reason} (by ${s.name})`)
        audit(db, s.id, 'order.cancelled', 'order', o.number, reason)
        return o
      }),
    ),

  addNote: (id: string, text: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'orders.view')
        const o = getOrder(db, id)
        o.notes = [...(o.notes ?? []), { at: now(), by: s.id, text }]
        audit(db, s.id, 'order.note', 'order', o.number, text)
        return o
      }),
    ),

  // ---------- operations: packing ----------
  startPacking: (id: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'ops.packing')
        const o = getOrder(db, id)
        transition(o, 'PACKING', `Picking started by ${s.name}`)
        audit(db, s.id, 'order.packing_started', 'order', o.number)
        return o
      }),
    ),

  /** Record picked quantities. A short pick cancels the missing units. */
  completePacking: (id: string, picks: Record<string, number>) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'ops.packing')
        const o = getOrder(db, id)
        if (o.status !== 'PACKING' || o.packed) throw new ApiError('INVALID_STATE', 'Order is not being packed.')
        const { shortUnits, released } = applyPicks(o, picks)
        for (const x of released) db.stock[x.variantId].reserved = Math.max(0, db.stock[x.variantId].reserved - x.qty)
        audit(db, s.id, 'order.packed', 'order', o.number, shortUnits ? `short ${shortUnits}` : undefined)
        return o
      }),
    ),

  // ---------- operations: dispatch and delivery ----------
  dispatch: (id: string, courier: CourierId, trackingId: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'ops.dispatch')
        const o = getOrder(db, id)
        if (o.status !== 'PACKING' || !o.packed) throw new ApiError('INVALID_STATE', 'Only packed orders can be dispatched.')
        if (courier !== 'OWN' && !trackingId.trim()) throw new ApiError('TRACKING', 'Enter the courier tracking ID.')
        transition(o, 'DISPATCHED', `Handed to ${courier}${trackingId ? ` (${trackingId})` : ''}`)
        o.courier = { provider: courier, trackingId: trackingId.trim(), dispatchedAt: o.updatedAt }
        deductOnDispatch(db, o, s.id)
        audit(db, s.id, 'order.dispatched', 'order', o.number, courier)
        return o
      }),
    ),

  outForDelivery: (id: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'ops.dispatch')
        const o = getOrder(db, id)
        if (o.deliveryAttempts >= MAX_DELIVERY_ATTEMPTS) throw new ApiError('ATTEMPTS', `Maximum ${MAX_DELIVERY_ATTEMPTS} attempts reached. Return to origin.`)
        o.deliveryAttempts += 1
        transition(o, 'OUT_FOR_DELIVERY', `Attempt ${o.deliveryAttempts}`)
        audit(db, s.id, 'order.out_for_delivery', 'order', o.number, `attempt ${o.deliveryAttempts}`)
        return o
      }),
    ),

  recordDelivery: (id: string, outcome: DeliveryOutcome) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'ops.dispatch')
        const o = getOrder(db, id)
        applyDeliveryOutcome(o, outcome)
        audit(db, s.id, `order.delivery_${outcome.type.toLowerCase()}`, 'order', o.number)
        return o
      }),
    ),

  returnToOrigin: (id: string, reason: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'ops.dispatch')
        const o = getOrder(db, id)
        transition(o, 'RETURNED_TO_ORIGIN', reason || `Returned after ${o.deliveryAttempts} attempt(s)`)
        o.pendingReceipt = o.lines.map((l) => ({ variantId: l.variantId, qty: l.qty - l.cancelledQty })).filter((x) => x.qty > 0)
        if (o.paymentMethod === 'COD') {
          o.paymentStatus = 'UNPAID'
          const rtos = db.orders.filter((x) => x.customerMobile === o.customerMobile && x.paymentMethod === 'COD' && x.status === 'RETURNED_TO_ORIGIN').length
          if (rtos >= RTO_BLACKLIST_THRESHOLD && !db.codBlacklist.includes(o.customerMobile)) {
            db.codBlacklist.push(o.customerMobile)
            audit(db, s.id, 'customer.cod_blocked', 'customer', o.customerMobile, `${rtos} refused COD deliveries`)
          }
        } else addRefundDue(o, o.totalPaisa - refundedSoFar(db, o.id))
        audit(db, s.id, 'order.returned_to_origin', 'order', o.number, reason)
        return o
      }),
    ),

  /** Warehouse receives goods coming back from the courier and inspects them. */
  receiveReturnedGoods: (id: string, decisions: Record<string, { restock: number; damaged: number }>) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'ops.packing')
        const o = getOrder(db, id)
        if (!o.pendingReceipt?.length) throw new ApiError('INVALID_STATE', 'Nothing is waiting to be received.')
        for (const p of o.pendingReceipt) {
          const d = decisions[p.variantId] ?? { restock: p.qty, damaged: 0 }
          if (d.restock + d.damaged !== p.qty || d.restock < 0 || d.damaged < 0) {
            throw new ApiError('QTY', `Restocked plus damaged must equal ${p.qty} for ${p.variantId}.`)
          }
          const st = db.stock[p.variantId]
          if (d.restock) {
            st.onHand += d.restock
            move(db, p.variantId, 'RETURN_RESTOCK', d.restock, s.id, o.number, st.avgCostPaisa)
          }
          if (d.damaged) {
            st.damaged += d.damaged
            move(db, p.variantId, 'DAMAGE', d.damaged, s.id, o.number)
          }
        }
        o.pendingReceipt = []
        o.notes = [...(o.notes ?? []), { at: now(), by: s.id, text: 'Returned goods received and inspected.' }]
        audit(db, s.id, 'order.goods_received', 'order', o.number)
        return o
      }),
    ),

  // ---------- inventory ----------
  inventory: () =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'inventory.view')
        const rows = db.products.flatMap((product) =>
          product.variants.map((variant) => ({ product, variant, stock: db.stock[variant.id], available: db.stock[variant.id].onHand - db.stock[variant.id].reserved })),
        )
        return { rows, movements: db.movements.slice(0, 300), categories: db.categories }
      }),
    ),

  receiveStock: (variantId: string, qty: number, unitCostPaisa: number, ref: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'inventory.receive')
        if (!Number.isInteger(qty) || qty <= 0) throw new ApiError('QTY', 'Quantity must be a positive whole number.')
        if (!Number.isInteger(unitCostPaisa) || unitCostPaisa <= 0) throw new ApiError('COST', 'Enter the unit cost.')
        const st = db.stock[variantId]
        if (!st) throw new ApiError('NOT_FOUND', 'Unknown variant.')
        // Weighted-average cost.
        st.avgCostPaisa = Math.round((st.onHand * st.avgCostPaisa + qty * unitCostPaisa) / (st.onHand + qty))
        st.onHand += qty
        move(db, variantId, 'RECEIPT', qty, s.id, ref || 'Goods receipt', unitCostPaisa)
        audit(db, s.id, 'stock.received', 'variant', findVariant(db, variantId)?.variant.sku ?? variantId, `${qty} @ ${unitCostPaisa}`)
        return st
      }),
    ),

  requestAdjustment: (variantId: string, bucket: 'onHand' | 'damaged', delta: number, reason: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'inventory.adjust')
        const st = db.stock[variantId]
        const fv = findVariant(db, variantId)
        if (!st || !fv) throw new ApiError('NOT_FOUND', 'Unknown variant.')
        checkAdjustment(st, bucket, delta, reason)
        return newApproval(db, s, {
          kind: 'STOCK_ADJUSTMENT',
          summary: stockAdjustmentSummary(bucket, delta, fv.variant.sku, fv.product.name.en, reason),
          amountPaisa: Math.abs(delta) * st.avgCostPaisa,
          payload: { kind: 'STOCK_ADJUSTMENT', variantId, bucket, delta, reason },
        })
      }),
    ),

  setReorderLevel: (variantId: string, level: number) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'inventory.adjust')
        db.stock[variantId].reorderLevel = Math.max(0, Math.floor(level))
        audit(db, s.id, 'stock.reorder_level', 'variant', variantId, String(level))
        return db.stock[variantId]
      }),
    ),

  // ---------- catalog ----------
  catalog: () =>
    call(() =>
      tx((db) => {
        requireStaff(db)
        return { products: productViews(db, true), categories: db.categories, brands: db.brands, stock: db.stock, pendingPrices: db.approvals.filter((a) => a.status === 'PENDING' && a.kind === 'PRICE_CHANGE') }
      }),
    ),

  /** Categories and brands, with how many products use each. */
  taxonomy: () =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'catalog.edit')
        const count = (key: 'categoryId' | 'brandId') => {
          const n: Record<string, number> = {}
          for (const p of db.products) n[p[key]] = (n[p[key]] ?? 0) + 1
          return n
        }
        return { categories: db.categories, brands: db.brands, productsByCategory: count('categoryId'), productsByBrand: count('brandId') }
      }),
    ),

  /** Create a category (empty id) or update one. */
  saveCategory: (input: Category) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'catalog.edit')
        const c = cleanCategory(input)
        if (db.categories.some((x) => x.slug === c.slug && x.id !== c.id)) throw new ApiError('SLUG', 'Slug must be unique.')
        const i = db.categories.findIndex((x) => x.id === c.id)
        if (i < 0) {
          c.id = nextId(db, 'c')
          db.categories.push(c)
          audit(db, s.id, 'category.created', 'category', c.slug)
        } else {
          db.categories[i] = c
          audit(db, s.id, 'category.updated', 'category', c.slug)
        }
        return c
      }),
    ),

  /** Move a category one place up (-1) or down (1) in the storefront menu. */
  moveCategory: (id: string, dir: -1 | 1) =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'catalog.edit')
        const i = db.categories.findIndex((x) => x.id === id)
        const j = i + dir
        if (i < 0 || j < 0 || j >= db.categories.length) return
        ;[db.categories[i], db.categories[j]] = [db.categories[j], db.categories[i]]
      }),
    ),

  /** Delete a category. Refused while any product is in it. */
  deleteCategory: (id: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'catalog.edit')
        const c = db.categories.find((x) => x.id === id)
        if (!c) throw new ApiError('NOT_FOUND', 'Category not found.')
        const n = db.products.filter((p) => p.categoryId === id).length
        if (n) throw new ApiError('IN_USE', `${n} product(s) are in ${c.name.en}. Move them to another category first.`)
        db.categories = db.categories.filter((x) => x.id !== id)
        audit(db, s.id, 'category.deleted', 'category', c.slug)
      }),
    ),

  /** Create a brand (empty id) or update one. */
  saveBrand: (input: Brand) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'catalog.edit')
        const b = cleanBrand(input)
        if (db.brands.some((x) => x.name.en.toLowerCase() === b.name.en.toLowerCase() && x.id !== b.id)) throw new ApiError('NAME', `A brand named ${b.name.en} already exists.`)
        const i = db.brands.findIndex((x) => x.id === b.id)
        if (i < 0) {
          b.id = nextId(db, 'b')
          db.brands.push(b)
          audit(db, s.id, 'brand.created', 'brand', b.id, b.name.en)
        } else {
          db.brands[i] = b
          audit(db, s.id, 'brand.updated', 'brand', b.id, b.name.en)
        }
        return b
      }),
    ),

  /** Delete a brand. Refused while any product uses it. */
  deleteBrand: (id: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'catalog.edit')
        const b = db.brands.find((x) => x.id === id)
        if (!b) throw new ApiError('NOT_FOUND', 'Brand not found.')
        const n = db.products.filter((p) => p.brandId === id).length
        if (n) throw new ApiError('IN_USE', `${n} product(s) use ${b.name.en}. Move them to another brand first.`)
        db.brands = db.brands.filter((x) => x.id !== id)
        audit(db, s.id, 'brand.deleted', 'brand', id, b.name.en)
      }),
    ),

  /** Every slide, hidden ones too, in display order. */
  slides: () =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'catalog.edit')
        return db.slides
      }),
    ),

  /** Create a slide (empty id) or update one. A new slide goes last. */
  saveSlide: (input: Slide) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'catalog.edit')
        const sl = cleanSlide(input)
        const i = db.slides.findIndex((x) => x.id === sl.id)
        if (i < 0) {
          sl.id = nextId(db, 'sl')
          db.slides.push(sl)
          audit(db, s.id, 'slide.created', 'slide', sl.id, sl.title.en)
        } else {
          db.slides[i] = sl
          audit(db, s.id, 'slide.updated', 'slide', sl.id, sl.title.en)
        }
        return sl
      }),
    ),

  moveSlide: (id: string, dir: -1 | 1) =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'catalog.edit')
        const i = db.slides.findIndex((x) => x.id === id)
        const j = i + dir
        if (i < 0 || j < 0 || j >= db.slides.length) return
        ;[db.slides[i], db.slides[j]] = [db.slides[j], db.slides[i]]
      }),
    ),

  deleteSlide: (id: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'catalog.edit')
        const sl = db.slides.find((x) => x.id === id)
        if (!sl) throw new ApiError('NOT_FOUND', 'Slide not found.')
        db.slides = db.slides.filter((x) => x.id !== id)
        audit(db, s.id, 'slide.deleted', 'slide', id, sl.title.en)
      }),
    ),

  /**
   * Save a product. Price changes on existing variants are not applied: they
   * become PRICE_CHANGE approvals. New variants take their price directly.
   */
  saveProduct: (product: Product) =>
    call(() =>
      tx((db) => {
        // Callers often pass a ProductView: keep its computed fields out of the stored product.
        const { available: _available, photos: _photos, ...input } = product as Product & Partial<ProductView>
        if (!input.uploadedPhotos?.length) delete input.uploadedPhotos
        const s = requireStaff(db, 'catalog.edit')
        checkProductInput(input)
        if (!db.categories.some((c) => c.id === input.categoryId)) throw new ApiError('CATEGORY', 'Choose a category.')
        if (!db.brands.some((b) => b.id === input.brandId)) throw new ApiError('BRAND', 'Choose a brand.')
        const slugTaken = db.products.some((p) => p.slug === input.slug && p.id !== input.id)
        if (!input.slug.trim() || slugTaken) throw new ApiError('SLUG', 'Slug must be unique.')
        for (const v of input.variants) {
          const clash = db.products.some((p) => p.id !== input.id && p.variants.some((x) => x.sku === v.sku))
          if (clash) throw new ApiError('SKU', `SKU ${v.sku} is already used.`)
          checkVariantPrice(v)
        }

        const existing = db.products.find((p) => p.id === input.id)
        let pending = 0
        if (!existing) {
          const id = nextId(db, 'p')
          const product: Product = {
            ...input,
            id,
            variants: input.variants.map((v, i) => ({ ...v, id: `${id}-v${i + 1}` })),
          }
          for (const v of product.variants) db.stock[v.id] = emptyStock()
          db.products.push(product)
          audit(db, s.id, 'product.created', 'product', product.slug)
          return { product, pendingPriceChanges: 0 }
        }

        const next: Product = { ...input, variants: [] }
        for (const v of input.variants) {
          const old = existing.variants.find((x) => x.id === v.id)
          if (!old) {
            const nv = { ...v, id: `${existing.id}-v${Date.now().toString(36)}${next.variants.length}` }
            db.stock[nv.id] = emptyStock()
            next.variants.push(nv)
            continue
          }
          next.variants.push({ ...v, pricePaisa: old.pricePaisa, mrpPaisa: old.mrpPaisa })
          if (old.pricePaisa !== v.pricePaisa || old.mrpPaisa !== v.mrpPaisa) {
            for (const a of db.approvals) {
              if (a.status === 'PENDING' && a.payload.kind === 'PRICE_CHANGE' && a.payload.variantId === v.id) {
                a.status = 'REJECTED'
                a.decisionNote = 'Superseded by a newer request.'
              }
            }
            const cost = db.stock[v.id]?.avgCostPaisa ?? 0
            newApproval(db, s, {
              kind: 'PRICE_CHANGE',
              summary: priceChangeSummary(v.sku, old.pricePaisa, v.pricePaisa, cost),
              amountPaisa: v.pricePaisa,
              payload: { kind: 'PRICE_CHANGE', productId: existing.id, variantId: v.id, pricePaisa: v.pricePaisa, mrpPaisa: v.mrpPaisa },
            })
            pending++
          }
        }
        // Variants with reserved stock cannot be removed.
        for (const old of existing.variants) {
          if (!next.variants.some((v) => v.id === old.id) && (db.stock[old.id]?.reserved ?? 0) > 0) {
            throw new ApiError('VARIANT_IN_USE', `${old.sku} has reserved stock and cannot be removed.`)
          }
        }
        Object.assign(existing, next)
        audit(db, s.id, 'product.updated', 'product', existing.slug, pending ? `${pending} price change(s) sent for approval` : undefined)
        return { product: existing, pendingPriceChanges: pending }
      }),
    ),

  // ---------- returns ----------
  listReturns: () =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'orders.view')
        return db.returns
      }),
    ),

  decideReturn: (id: string, approve: boolean, note: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'returns.manage')
        const r = db.returns.find((x) => x.id === id)
        if (!r || r.status !== 'REQUESTED') throw new ApiError('INVALID_STATE', 'Return is not awaiting a decision.')
        r.status = approve ? 'APPROVED' : 'REJECTED'
        r.decidedBy = s.id
        if (note) r.note = `${r.note}\n[${s.name}] ${note}`.trim()
        audit(db, s.id, approve ? 'return.approved' : 'return.rejected', 'return', r.id, note)
        return r
      }),
    ),

  receiveReturn: (id: string, inspection: Record<string, { restock: number; damaged: number }>) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'returns.manage')
        const r = db.returns.find((x) => x.id === id)
        if (!r || r.status !== 'APPROVED') throw new ApiError('INVALID_STATE', 'Approve the return before receiving it.')
        const o = getOrder(db, r.orderId)
        for (const item of r.items) {
          const d = inspection[item.variantId] ?? { restock: item.qty, damaged: 0 }
          if (d.restock + d.damaged !== item.qty) throw new ApiError('QTY', `Restocked plus damaged must equal ${item.qty}.`)
          item.restockQty = d.restock
          item.damagedQty = d.damaged
          const st = db.stock[item.variantId]
          if (d.restock) {
            st.onHand += d.restock
            move(db, item.variantId, 'RETURN_RESTOCK', d.restock, s.id, r.id, st.avgCostPaisa)
          }
          if (d.damaged) {
            st.damaged += d.damaged
            move(db, item.variantId, 'DAMAGE', d.damaged, s.id, r.id)
          }
          const line = o.lines.find((l) => l.variantId === item.variantId)
          if (line) line.returnedQty += item.qty
        }
        r.status = 'RECEIVED'
        audit(db, s.id, 'return.received', 'return', r.id)
        return r
      }),
    ),

  // ---------- refunds (maker-checker) ----------
  refundQueue: () =>
    call(() =>
      tx((db) => {
        requireStaff(db)
        const fromOrders = db.orders
          .filter((o) => (o.refundDuePaisa ?? 0) - refundedSoFar(db, o.id) > 0)
          .map((o) => ({ order: o, returnId: undefined as string | undefined, amountPaisa: (o.refundDuePaisa ?? 0) - refundedSoFar(db, o.id), reason: refundDueReason(o) }))
        const fromReturns = db.returns
          .filter((r) => r.status === 'RECEIVED' && !r.refundId)
          .map((r) => ({ order: db.orders.find((o) => o.id === r.orderId)!, returnId: r.id as string | undefined, amountPaisa: r.refundPaisa, reason: `Customer return (${r.reason})` }))
        return { queue: [...fromOrders, ...fromReturns], refunds: db.refunds }
      }),
    ),

  initiateRefund: (input: { orderId: string; returnId?: string; amountPaisa: number; method: Refund['method']; account?: string }) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'refunds.initiate')
        const o = getOrder(db, input.orderId)
        if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) throw new ApiError('AMOUNT', 'Enter a refund amount.')
        const paid = o.paymentMethod !== 'COD' ? o.totalPaisa + (o.refundDuePaisa ?? 0) : (o.codCollectedPaisa ?? 0)
        if (refundedSoFar(db, o.id) + input.amountPaisa > Math.max(paid, o.totalPaisa)) throw new ApiError('AMOUNT', 'Refunds would exceed what the customer paid.')
        if (input.method !== 'CASH' && !input.account?.trim()) throw new ApiError('ACCOUNT', 'Enter the account to refund to.')
        const refund: Refund = {
          id: nextId(db, 'rf'),
          orderId: o.id,
          orderNumber: o.number,
          returnId: input.returnId,
          amountPaisa: input.amountPaisa,
          method: input.method,
          account: input.account?.trim(),
          status: 'PENDING_APPROVAL',
          createdAt: now(),
          approvalId: '',
        }
        db.refunds.unshift(refund)
        if (input.returnId) {
          const r = db.returns.find((x) => x.id === input.returnId)
          if (r) r.refundId = refund.id
        }
        const a = newApproval(db, s, {
          kind: 'REFUND',
          summary: `Refund ${o.number} via ${input.method}${input.account ? ` to ${input.account}` : ''}`,
          amountPaisa: input.amountPaisa,
          payload: { kind: 'REFUND', refundId: refund.id },
        })
        refund.approvalId = a.id
        return refund
      }),
    ),

  // ---------- approvals ----------
  listApprovals: () =>
    call(() =>
      tx((db) => {
        requireStaff(db)
        return db.approvals.map((a) => ({ ...a, details: a.status === 'PENDING' ? approvalDetails(db, a) : [] }))
      }),
    ),

  decide: (approvalId: string, approve: boolean, note: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'approvals.decide')
        const a = db.approvals.find((x) => x.id === approvalId)
        if (!a || a.status !== 'PENDING') throw new ApiError('INVALID_STATE', 'Approval is no longer pending.')
        if (a.requestedBy === s.id) throw new ApiError('MAKER_CHECKER', 'You cannot approve your own request.')
        a.status = approve ? 'APPROVED' : 'REJECTED'
        a.decidedBy = s.id
        a.decidedAt = now()
        a.decisionNote = note || undefined
        const p = a.payload
        if (p.kind === 'REFUND') {
          const rf = db.refunds.find((r) => r.id === p.refundId)!
          rf.status = approve ? 'PAID' : 'REJECTED'
          const o = getOrder(db, rf.orderId)
          if (approve) {
            if (rf.returnId) {
              const r = db.returns.find((x) => x.id === rf.returnId)
              if (r) r.status = 'REFUNDED'
            }
            const due = o.refundDuePaisa ?? 0
            const paidOut = db.refunds.filter((r) => r.orderId === o.id && r.status === 'PAID' && !r.returnId).reduce((n, r) => n + r.amountPaisa, 0)
            if (due > 0 && paidOut >= due) o.paymentStatus = 'REFUNDED'
          } else if (rf.returnId) {
            const r = db.returns.find((x) => x.id === rf.returnId)
            if (r) r.refundId = undefined
          }
        } else if (p.kind === 'STOCK_ADJUSTMENT' && approve) {
          const st = db.stock[p.variantId]
          if (p.bucket === 'onHand') {
            if (st.onHand + p.delta < st.reserved) throw new ApiError('QTY', 'Stock changed since the request: on-hand would drop below reserved.')
            st.onHand += p.delta
            move(db, p.variantId, 'ADJUSTMENT', p.delta, s.id, `${a.id}: ${p.reason}`, st.avgCostPaisa)
          } else {
            if (st.damaged + p.delta < 0) throw new ApiError('QTY', 'Not enough damaged units recorded.')
            st.damaged += p.delta
            move(db, p.variantId, p.delta < 0 ? 'WRITE_OFF' : 'DAMAGE', p.delta, s.id, `${a.id}: ${p.reason}`, st.avgCostPaisa)
          }
        } else if (p.kind === 'PRICE_CHANGE' && approve) {
          const v = findVariant(db, p.variantId)?.variant
          if (v) {
            v.pricePaisa = p.pricePaisa
            v.mrpPaisa = p.mrpPaisa
          }
        }
        audit(db, s.id, approve ? 'approval.approved' : 'approval.rejected', a.kind, a.id, note)
        return a
      }),
    ),

  // ---------- COD settlement ----------
  codSettlement: () =>
    call(() =>
      tx((db) => {
        requireStaff(db)
        return {
          pending: db.orders.filter((o) => o.paymentStatus === 'COD_WITH_COURIER' && !o.settlementId),
          settlements: db.settlements,
        }
      }),
    ),

  /** Courier COD is confirmed from the settlement file, not at the door. */
  settleCod: (courier: CourierId, orderIds: string[], reference: string, amountPaisa: number) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'cod.settle')
        if (!orderIds.length) throw new ApiError('ORDERS', 'Select orders in the settlement file.')
        if (!reference.trim()) throw new ApiError('REF', 'Enter the settlement reference.')
        const orders = orderIds.map((id) => getOrder(db, id))
        if (orders.some((o) => o.paymentStatus !== 'COD_WITH_COURIER' || o.courier?.provider !== courier)) {
          throw new ApiError('ORDERS', `All orders must be unsettled COD with ${courier}.`)
        }
        const expected = orders.reduce((n, o) => n + (o.codCollectedPaisa ?? 0), 0)
        if (expected !== amountPaisa) {
          throw new ApiError('VARIANCE', `Amount does not match: expected ৳${expected / 100}, file says ৳${amountPaisa / 100}. Investigate before settling.`)
        }
        const st = { id: nextId(db, 'set'), courier, reference: reference.trim(), at: now(), by: s.id, orderIds, amountPaisa }
        db.settlements.unshift(st)
        for (const o of orders) {
          o.paymentStatus = 'COD_COLLECTED'
          o.settlementId = st.id
        }
        audit(db, s.id, 'cod.settled', 'settlement', st.reference, `${orders.length} orders`)
        return st
      }),
    ),

  // ---------- customers ----------
  customers: () =>
    call(() =>
      tx((db): CustomerRow[] => {
        requireStaff(db)
        return Object.values(db.customers).map((customer) => {
          const os = db.orders.filter((o) => o.customerMobile === customer.mobile)
          return {
            customer,
            orders: os.length,
            spentPaisa: os.filter((o) => ['DELIVERED', 'PARTIALLY_DELIVERED'].includes(o.status)).reduce((n, o) => n + o.totalPaisa, 0),
            rtoCount: os.filter((o) => o.status === 'RETURNED_TO_ORIGIN').length,
            blacklisted: db.codBlacklist.includes(customer.mobile),
            lastOrderAt: os[0]?.createdAt,
          }
        })
      }),
    ),

  setCodBlock: (mobile: string, blocked: boolean, reason: string) =>
    call(() =>
      tx((db) => {
        const s = requireStaff(db, 'customers.manage')
        if (!reason.trim()) throw new ApiError('REASON', 'Give a reason.')
        db.codBlacklist = db.codBlacklist.filter((m) => m !== mobile)
        if (blocked) db.codBlacklist.push(mobile)
        audit(db, s.id, blocked ? 'customer.cod_blocked' : 'customer.cod_unblocked', 'customer', mobile, reason)
        return blocked
      }),
    ),

  // ---------- audit ----------
  auditLog: () =>
    call(() =>
      tx((db) => {
        requireStaff(db, 'audit')
        return db.audit.slice(0, 500)
      }),
    ),
}

