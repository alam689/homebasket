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
  deliverAll,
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
  type Role,
  type Slide,
  type Staff,
  type StaffAccount,
  type StaffInput,
  type StaffRecord,
} from './types'
import { formatMoney } from './money'
import { isImageIcon } from './media'
import { hashPassword, passwordProblem, verifyPassword } from './password'
import { runtime } from './runtime'

export const PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: [
    'dashboard', 'orders.view', 'orders.manage', 'orders.verify', 'ops.packing', 'ops.dispatch', 'inventory.view',
    'inventory.receive', 'inventory.adjust', 'catalog.edit', 'returns.manage', 'refunds.initiate', 'cod.settle',
    'approvals.decide', 'customers.manage', 'reports', 'audit', 'staff.manage',
  ],
  MANAGER: [
    'dashboard', 'orders.view', 'orders.manage', 'orders.verify', 'inventory.view', 'catalog.edit', 'returns.manage',
    'approvals.decide', 'customers.manage', 'reports', 'audit',
  ],
  WAREHOUSE: ['dashboard', 'orders.view', 'ops.packing', 'inventory.view', 'inventory.receive', 'inventory.adjust'],
  DISPATCH: ['dashboard', 'orders.view', 'ops.dispatch'],
  FINANCE: ['dashboard', 'orders.view', 'refunds.initiate', 'cod.settle', 'approvals.decide', 'reports'],
  SUPPORT: ['dashboard', 'orders.view', 'orders.manage', 'orders.verify', 'returns.manage', 'customers.manage'],
}

export const can = (staff: Staff | null | undefined, p: Permission) => !!staff && PERMISSIONS[staff.role].includes(p)

const SESSION = 'hb.admin.session'
/** Customers refusing this many COD deliveries are blocked from COD. */
const RTO_BLACKLIST_THRESHOLD = 2

/** Wrong passwords in a row before an account is locked, and for how long. */
const MAX_FAILED_LOGINS = 5
const LOCK_MINUTES = 15
const BAD_LOGIN = 'Wrong email or password.'

/** A session is "<staff id>|<password stamp>": changing the password ends older sessions. */
const sessionValue = (s: StaffRecord) => `${s.id}|${s.passwordStamp ?? ''}`

function sessionStaff(db: Db): StaffRecord | undefined {
  const [id, stamp] = (runtime.sessions.get(SESSION) ?? '').split('|')
  const s = db.staff.find((x) => x.id === id)
  return s && !s.disabled && stamp !== undefined && stamp === (s.passwordStamp ?? '') && s.passwordHash ? s : undefined
}

/** Staff as the apps see them: without the password hash and lockout counters. */
function publicStaff(s: StaffRecord): Staff {
  const { id, name, email, role, warehouseId, mustChangePassword, disabled } = s
  return { id, name, email, role, warehouseId, ...(mustChangePassword ? { mustChangePassword } : {}), ...(disabled ? { disabled } : {}) }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ROLES: Role[] = ['SUPER_ADMIN', 'MANAGER', 'WAREHOUSE', 'DISPATCH', 'FINANCE', 'SUPPORT']

/** Check a staff form: trimmed name and lower-case email, valid role, email not used by anyone else. */
function cleanStaff(db: Db, input: StaffInput) {
  const name = input.name.trim()
  const email = input.email.trim().toLowerCase()
  if (!name) throw new ApiError('NAME', 'Enter the name.')
  if (!EMAIL_RE.test(email)) throw new ApiError('EMAIL', 'Enter a valid email address.')
  if (!ROLES.includes(input.role)) throw new ApiError('ROLE', 'Choose a role.')
  if (db.staff.some((x) => x.id !== input.id && x.email.toLowerCase() === email)) throw new ApiError('EMAIL', `${email} is already used by another account.`)
  return { name, email, role: input.role }
}

const findByEmail = (db: Db, email: string) => db.staff.find((x) => x.email.toLowerCase() === email.trim().toLowerCase())

function requireStaff(db: Db, perm?: Permission): Staff {
  const s = sessionStaff(db)
  if (!s) throw new ApiError('UNAUTHENTICATED', 'Please sign in.')
  // A temporary password must be replaced first; changePassword checks the session itself.
  if (s.mustChangePassword) throw new ApiError('PASSWORD_CHANGE_REQUIRED', 'Set a new password first.')
  if (perm && !can(s, perm)) throw new ApiError('FORBIDDEN', `Your role (${s.role}) cannot do this.`)
  return s
}

function getOrder(db: Db, id: string): Order {
  const o = db.orders.find((x) => x.id === id)
  if (!o) throw new ApiError('NOT_FOUND', 'Order not found.')
  return o
}

const live = (l: Order['lines'][number]) => l.qty - l.cancelledQty

/** Recompute order money after lines shrink. Returns the reduction in total. */
function repriceAfterShrink(o: Order, keep: (l: Order['lines'][number]) => number): number {
  const before = o.totalPaisa
  const subtotal = o.lines.reduce((n, l) => n + l.unitPricePaisa * keep(l), 0)
  const discount = Math.min(o.discountPaisa, subtotal)
  const after = subtotal === 0 ? 0 : subtotal - discount + o.deliveryFeePaisa
  return before - after
}

function addRefundDue(o: Order, amount: number) {
  if (amount <= 0 || o.paymentMethod === 'COD' || !['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(o.paymentStatus)) return
  o.refundDuePaisa = (o.refundDuePaisa ?? 0) + amount
  o.paymentStatus = 'REFUND_PENDING'
}

function newApproval(db: Db, by: Staff, a: Omit<Approval, 'id' | 'status' | 'requestedBy' | 'requestedAt'>): Approval {
  const approval: Approval = { ...a, id: nextId(db, 'apr'), status: 'PENDING', requestedBy: by.id, requestedAt: now() }
  db.approvals.unshift(approval)
  audit(db, by.id, 'approval.requested', a.kind, approval.id, a.summary)
  return approval
}

const tk = (p: number) => formatMoney(p, 'en')

/** What an approver needs to see before deciding: the request against the live figures it changes. */
function approvalDetails(db: Db, a: Approval): ApprovalDetail[] {
  const p = a.payload
  if (p.kind === 'PRICE_CHANGE') {
    const fv = findVariant(db, p.variantId)
    if (!fv) return [{ label: 'Variant', value: 'No longer exists', warn: true }]
    const cost = db.stock[p.variantId]?.avgCostPaisa ?? 0
    const old = fv.variant.pricePaisa
    const pct = old ? Math.round(((p.pricePaisa - old) / old) * 1000) / 10 : 0
    return [
      { label: 'Product', value: `${fv.product.name.en} · ${fv.variant.label.en}` },
      { label: 'SKU', value: fv.variant.sku },
      { label: 'Price', value: `${tk(old)} → ${tk(p.pricePaisa)} (${pct > 0 ? '+' : ''}${pct}%)` },
      { label: 'MRP', value: `${fv.variant.mrpPaisa ? tk(fv.variant.mrpPaisa) : 'none'} → ${p.mrpPaisa ? tk(p.mrpPaisa) : 'none'}` },
      { label: 'Average cost', value: tk(cost) },
      { label: 'Margin after change', value: cost ? tk(p.pricePaisa - cost) : 'unknown', warn: p.pricePaisa < cost },
    ]
  }
  if (p.kind === 'STOCK_ADJUSTMENT') {
    const fv = findVariant(db, p.variantId)
    const st = db.stock[p.variantId]
    if (!fv || !st) return [{ label: 'Variant', value: 'No longer exists', warn: true }]
    const cur = p.bucket === 'onHand' ? st.onHand : st.damaged
    return [
      { label: 'Product', value: `${fv.product.name.en} · ${fv.variant.label.en}` },
      { label: 'SKU', value: fv.variant.sku },
      { label: 'Bucket', value: p.bucket === 'onHand' ? 'On hand' : 'Damaged' },
      { label: 'Quantity', value: `${cur} → ${cur + p.delta} (${p.delta > 0 ? '+' : ''}${p.delta})` },
      { label: 'Reserved now', value: String(st.reserved), warn: p.bucket === 'onHand' && cur + p.delta < st.reserved },
      { label: 'Value at average cost', value: tk(Math.abs(p.delta) * st.avgCostPaisa) },
      { label: 'Reason', value: p.reason },
    ]
  }
  const rf = db.refunds.find((r) => r.id === p.refundId)
  if (!rf) return [{ label: 'Refund', value: 'No longer exists', warn: true }]
  const o = db.orders.find((x) => x.id === rf.orderId)
  const other = refundedSoFar(db, rf.orderId) - (rf.status === 'REJECTED' ? 0 : rf.amountPaisa)
  return [
    { label: 'Order', value: rf.orderNumber },
    { label: 'Customer', value: o?.customerMobile ?? '—' },
    { label: 'Order total', value: o ? `${tk(o.totalPaisa)} · paid by ${o.paymentMethod}` : '—' },
    { label: 'Other refunds on this order', value: tk(other) },
    { label: 'This refund', value: tk(rf.amountPaisa) },
    { label: 'Pay via', value: rf.method + (rf.account ? ` to ${rf.account}` : '') },
    ...(rf.returnId ? [{ label: 'Return', value: rf.returnId }] : []),
  ]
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

export type DeliveryOutcome =
  | { type: 'DELIVERED'; proof: 'OTP' | 'PHOTO' }
  | { type: 'PARTIAL'; proof: 'OTP' | 'PHOTO'; accepted: Record<string, number> }
  | { type: 'FAILED'; reason: string }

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
    if (found?.lockedUntil && Date.parse(found.lockedUntil) > Date.now()) {
      const until = new Date(found.lockedUntil).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
      throw new ApiError('LOCKED', `Too many wrong passwords. Try again after ${until}.`)
    }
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
        let shortUnits = 0
        for (const l of o.lines) {
          const want = live(l)
          const got = Math.max(0, Math.min(want, Math.floor(picks[l.variantId] ?? want)))
          if (got < want) {
            const short = want - got
            db.stock[l.variantId].reserved = Math.max(0, db.stock[l.variantId].reserved - short)
            l.cancelledQty += short
            shortUnits += short
          }
          l.pickedQty = got
        }
        if (o.lines.every((l) => live(l) === 0)) {
          // Nothing could be picked: cancel the order (reservation already released).
          o.lines.forEach((l) => (l.cancelledQty = l.qty))
          transition(o, 'CANCELLED', 'Out of stock at packing.')
          o.cancelReason = 'Out of stock at packing.'
          addRefundDue(o, o.totalPaisa)
          if (o.paymentMethod === 'COD') o.paymentStatus = 'UNPAID'
        } else {
          const reduction = shortUnits ? repriceAfterShrink(o, live) : 0
          if (reduction > 0) {
            o.totalPaisa -= reduction
            o.subtotalPaisa = o.lines.reduce((n, l) => n + l.unitPricePaisa * live(l), 0)
            o.discountPaisa = Math.min(o.discountPaisa, o.subtotalPaisa)
            addRefundDue(o, reduction)
          }
          o.packed = true
          o.updatedAt = now()
          o.history.push({ status: 'PACKING', at: o.updatedAt, note: shortUnits ? `Packed with ${shortUnits} unit(s) short` : 'Packed, ready for dispatch' })
        }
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
        if (o.status !== 'OUT_FOR_DELIVERY') throw new ApiError('INVALID_STATE', 'Order is not out for delivery.')
        if (outcome.type === 'DELIVERED') {
          deliverAll(o, `Proof of delivery: ${outcome.proof}`, outcome.proof)
        } else if (outcome.type === 'FAILED') {
          if (!outcome.reason.trim()) throw new ApiError('REASON', 'Give a reason.')
          transition(o, 'DELIVERY_FAILED', outcome.reason)
        } else {
          const accepted = (l: Order['lines'][number]) => Math.max(0, Math.min(live(l), Math.floor(outcome.accepted[l.variantId] ?? 0)))
          const total = o.lines.reduce((n, l) => n + accepted(l), 0)
          if (total === 0) throw new ApiError('PARTIAL', 'Nothing accepted: record a failed delivery instead.')
          const rejected = o.lines.map((l) => ({ variantId: l.variantId, qty: live(l) - accepted(l) })).filter((x) => x.qty > 0)
          if (!rejected.length) throw new ApiError('PARTIAL', 'Everything accepted: record a full delivery instead.')
          transition(o, 'PARTIALLY_DELIVERED', `Customer rejected ${rejected.reduce((n, x) => n + x.qty, 0)} unit(s). Proof: ${outcome.proof}`)
          o.proofOfDelivery = outcome.proof
          const reduction = repriceAfterShrink(o, accepted)
          for (const l of o.lines) l.deliveredQty = accepted(l)
          o.pendingReceipt = rejected
          if (o.paymentMethod === 'COD') {
            o.paymentStatus = 'COD_WITH_COURIER'
            o.codCollectedPaisa = o.totalPaisa - reduction
          } else addRefundDue(o, reduction)
        }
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
        o.pendingReceipt = o.lines.map((l) => ({ variantId: l.variantId, qty: live(l) })).filter((x) => x.qty > 0)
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
        if (!Number.isInteger(delta) || delta === 0) throw new ApiError('QTY', 'Adjustment must be a non-zero whole number.')
        if (!reason.trim()) throw new ApiError('REASON', 'Give a reason.')
        if (bucket === 'onHand' && st.onHand + delta < st.reserved) throw new ApiError('QTY', `On-hand cannot drop below reserved (${st.reserved}).`)
        if (bucket === 'damaged' && st.damaged + delta < 0) throw new ApiError('QTY', `Only ${st.damaged} damaged unit(s) recorded.`)
        return newApproval(db, s, {
          kind: 'STOCK_ADJUSTMENT',
          summary: `${bucket === 'damaged' ? 'Damaged' : 'On-hand'} ${delta > 0 ? '+' : ''}${delta} × ${fv.variant.sku} (${fv.product.name.en}): ${reason}`,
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
        const c: Category = { id: input.id, slug: input.slug.trim(), name: { en: input.name.en.trim(), bn: input.name.bn.trim() }, icon: input.icon.trim() }
        if (!c.name.en || !c.name.bn) throw new ApiError('NAME', 'Enter the name in English and Bangla.')
        if (!c.icon) throw new ApiError('ICON', 'Enter an emoji or upload an image for the icon.')
        if (isImageIcon(c.icon) && c.icon.length > 200_000) throw new ApiError('ICON', 'Icon image is too large.')
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug)) throw new ApiError('SLUG', 'Slug may use only lowercase letters, digits and single hyphens.')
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
        const b: Brand = { id: input.id, name: { en: input.name.en.trim(), bn: input.name.bn.trim() } }
        if (!b.name.en || !b.name.bn) throw new ApiError('NAME', 'Enter the name in English and Bangla.')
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
        const title = { en: input.title.en.trim(), bn: input.title.bn.trim() }
        const subtitle = { en: input.subtitle.en.trim(), bn: input.subtitle.bn.trim() }
        const sl: Slide = {
          id: input.id,
          image: input.image.trim(),
          // Bangla falls back to English, so a slide never shows an empty line.
          title: { en: title.en, bn: title.bn || title.en },
          subtitle: { en: subtitle.en, bn: subtitle.bn || subtitle.en },
          link: input.link.trim(),
          active: !!input.active,
        }
        if (!sl.image) throw new ApiError('IMAGE', 'Upload an image for the slide.')
        if (sl.image.startsWith('data:') && sl.image.length > 1_500_000) throw new ApiError('IMAGE', 'Slide image is too large. Use one under 1 MB.')
        if (!sl.title.en) throw new ApiError('TITLE', 'Enter a title in English.')
        if (sl.link && !/^(\/|https?:\/\/)/.test(sl.link)) throw new ApiError('LINK', 'The link must start with / (a page in this shop) or https://.')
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
        if (!input.name.en.trim() || !input.name.bn.trim()) throw new ApiError('NAME', 'Enter the name in English and Bangla.')
        if (!input.variants.length) throw new ApiError('VARIANTS', 'Add at least one variant.')
        if (!db.categories.some((c) => c.id === input.categoryId)) throw new ApiError('CATEGORY', 'Choose a category.')
        if (!db.brands.some((b) => b.id === input.brandId)) throw new ApiError('BRAND', 'Choose a brand.')
        const slugTaken = db.products.some((p) => p.slug === input.slug && p.id !== input.id)
        if (!input.slug.trim() || slugTaken) throw new ApiError('SLUG', 'Slug must be unique.')
        const skus = new Set<string>()
        for (const v of input.variants) {
          if (!v.sku.trim() || skus.has(v.sku)) throw new ApiError('SKU', `SKU "${v.sku}" is empty or duplicated.`)
          skus.add(v.sku)
          const clash = db.products.some((p) => p.id !== input.id && p.variants.some((x) => x.sku === v.sku))
          if (clash) throw new ApiError('SKU', `SKU ${v.sku} is already used.`)
          if (!Number.isInteger(v.pricePaisa) || v.pricePaisa <= 0) throw new ApiError('PRICE', `Enter a price for ${v.sku}.`)
          if (v.mrpPaisa !== undefined && v.mrpPaisa <= v.pricePaisa) throw new ApiError('PRICE', `MRP for ${v.sku} must be above the price, or empty.`)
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
          for (const v of product.variants) db.stock[v.id] = { onHand: 0, reserved: 0, damaged: 0, avgCostPaisa: 0, reorderLevel: 5 }
          db.products.push(product)
          audit(db, s.id, 'product.created', 'product', product.slug)
          return { product, pendingPriceChanges: 0 }
        }

        const next: Product = { ...input, variants: [] }
        for (const v of input.variants) {
          const old = existing.variants.find((x) => x.id === v.id)
          if (!old) {
            const nv = { ...v, id: `${existing.id}-v${Date.now().toString(36)}${next.variants.length}` }
            db.stock[nv.id] = { onHand: 0, reserved: 0, damaged: 0, avgCostPaisa: 0, reorderLevel: 5 }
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
              summary: `${v.sku} price ৳${old.pricePaisa / 100} → ৳${v.pricePaisa / 100}${v.pricePaisa < cost ? ' (BELOW COST)' : ''}`,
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
          .map((o) => ({ order: o, returnId: undefined as string | undefined, amountPaisa: (o.refundDuePaisa ?? 0) - refundedSoFar(db, o.id), reason: o.status === 'CANCELLED' ? 'Cancelled after payment' : o.status === 'RETURNED_TO_ORIGIN' ? 'Returned to origin' : 'Short pick or rejected at door' }))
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

export type SlaState = 'OK' | 'AT_RISK' | 'BREACHED' | 'MET' | 'N/A'

/** Delivery deadline status (Digital Commerce Operation Guidelines 2021). */
export function slaState(o: Order, t = Date.now()): SlaState {
  if (!o.deliveryDeadline) return 'N/A'
  if (o.status === 'CANCELLED') return 'N/A'
  const done = [...o.history].reverse().find((h) => h.status === 'DELIVERED' || h.status === 'PARTIALLY_DELIVERED')
  const deadline = Date.parse(o.deliveryDeadline)
  if (done) return Date.parse(done.at) <= deadline ? 'MET' : 'BREACHED'
  if (o.status === 'RETURNED_TO_ORIGIN') return 'N/A'
  if (t > deadline) return 'BREACHED'
  if (deadline - t < DAY) return 'AT_RISK'
  return 'OK'
}

/** Prepaid orders must reach the courier within 48 hours of payment. */
export function handoverState(o: Order, t = Date.now()): SlaState {
  if (!o.handoverDeadline || o.status === 'CANCELLED') return 'N/A'
  const d = Date.parse(o.handoverDeadline)
  if (o.courier) return Date.parse(o.courier.dispatchedAt) <= d ? 'MET' : 'BREACHED'
  if (t > d) return 'BREACHED'
  if (d - t < 12 * 3_600_000) return 'AT_RISK'
  return 'OK'
}
