/**
 * Parity test: runs one long shop scenario twice, through the in-browser demo API (shared/src,
 * in memory) and through this server over HTTP, starting from the same data, and checks every
 * answer is the same (times, OTP codes and payment ids aside).
 *
 *   npm --prefix server run test:parity
 *
 * Uses a scratch database (HB_TEST_DB, default homebasket_test) on localhost, which it empties.
 */
import '../src/config'
import { readFileSync } from 'node:fs'
import type { Db } from '../../shared/src/db'

/** A JSON dump of a whole store (e.g. the previous version's data) to compare on, read-only. */
const FROM = process.env.HB_PARITY_FROM

process.env.PGHOST = process.env.HB_TEST_HOST ?? 'localhost'
process.env.PGDATABASE = process.env.HB_TEST_DB ?? 'homebasket_test'
process.env.PGSSLMODE = 'disable'
if (!['localhost', '127.0.0.1'].includes(process.env.PGHOST)) throw new Error('The parity test empties its database: run it against localhost only.')

const { configureRuntime } = await import('../../shared/src/runtime')
const { seedDb, upgradeDb } = await import('../../shared/src/db')
const { sessionValue } = await import('../../shared/src/rules')
const { customerApi } = await import('../../shared/src/customerApi')
const { adminApi } = await import('../../shared/src/adminApi')
const { ApiError } = await import('../../shared/src/types')
const { sequelize } = await import('../src/db/sequelize')
const { createTables } = await import('../src/db/setup')
const { importDb } = await import('../src/db/importer')
const { ALL_MODELS, SessionM } = await import('../src/db/models')
const { SEQUENCE } = await import('../src/db/ids')
const { createApp } = await import('../src/app')
const pg = (await import('pg')).default

// ---------- a scratch database with the sample data ----------
{
  const admin = new pg.Client({ database: 'postgres' })
  await admin.connect()
  const { rowCount } = await admin.query('select 1 from pg_database where datname = $1', [process.env.PGDATABASE])
  if (!rowCount) await admin.query(`create database "${process.env.PGDATABASE}"`)
  await admin.end()
}
await createTables()
const seed: Db = FROM ? upgradeDb(JSON.parse(readFileSync(FROM, 'utf8')), false) : seedDb(true)
await sequelize.transaction(async (t) => {
  await sequelize.query(`truncate ${ALL_MODELS.map((m) => `"${m.getTableName() as string}"`).join(', ')} restart identity cascade`, { transaction: t })
  await sequelize.query(`select setval('${SEQUENCE}', 1, false)`, { transaction: t })
  await importDb(structuredClone(seed), t)
})

// ---------- the in-memory demo, from the same data ----------
let mem = structuredClone(seed)
const memSessions = new Map<string, string>()
configureRuntime({
  db: { load: () => structuredClone(mem), save: (d) => void (mem = structuredClone(d)), reset: () => void (mem = seedDb(true)) },
  sessions: { get: (k) => memSessions.get(k) ?? null, set: (k, v) => void memSessions.set(k, v), remove: (k) => void memSessions.delete(k) },
  latency: false,
  demo: true,
})

// ---------- the server, over HTTP ----------
const server = createApp().listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`
const tokens: Record<string, string> = {}
const timings: Record<string, number[]> = {}

async function http(scope: 'customer' | 'admin', method: string, args: unknown[]) {
  const started = performance.now()
  const res = await fetch(`${base}/${scope}/${method}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(tokens.customer ? { 'X-Customer-Token': tokens.customer } : {}),
      ...(tokens.admin ? { 'X-Admin-Token': tokens.admin } : {}),
    },
    body: JSON.stringify(args),
  })
  ;(timings[`${scope}.${method}`] ??= []).push(performance.now() - started)
  for (const s of ['customer', 'admin'] as const) {
    const v = res.headers.get(`X-Set-${s === 'customer' ? 'Customer' : 'Admin'}-Token`)
    if (v !== null) tokens[s] = v
  }
  const body = (await res.json()) as { result?: unknown; error?: { code: string; message: string } }
  if (body.error) throw new ApiError(body.error.code, body.error.message)
  return body.result
}

// ---------- comparing ----------
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/
function normalize(v: unknown, key = ''): unknown {
  if (Array.isArray(v)) return v.map((x) => normalize(x))
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [normalize(k) as string, normalize((v as Record<string, unknown>)[k], k)]))
  }
  if (typeof v === 'string') {
    if (ISO.test(v)) return '<time>'
    if (key === 'devCode') return '<otp>'
    if (key === 'paymentID') return '<payment>'
    return v.replace(/\b(TR|CD)[0-9A-Z]{6,}\b/g, '<payment>').replace(/(-v)[0-9a-z]{7,}(\d+)\b/g, '$1<new>$2')
  }
  return v
}

let checks = 0
const failures: string[] = []
const fail = (m: string) => {
  failures.push(m)
  console.log(`DIFF ${m}
`)
}

function firstDiff(a: unknown, b: unknown, path = ''): string | null {
  if (JSON.stringify(a) === JSON.stringify(b)) return null
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`)
      if (d) return d
    }
  }
  return `${path || '(root)'}: demo ${JSON.stringify(a)?.slice(0, 300)} | server ${JSON.stringify(b)?.slice(0, 300)}`
}

type Outcome = { ok: true; value: unknown } | { ok: false; code: string }
const settle = async (p: () => Promise<unknown>): Promise<Outcome> => {
  try {
    return { ok: true, value: JSON.parse(JSON.stringify((await p()) ?? null)) }
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, code: e.code }
    throw e
  }
}

/** Call a method on both sides and compare. Returns the server's answer (ids are the same on both). */
async function both<T = any>(scope: 'customer' | 'admin', method: string, ...args: unknown[]): Promise<T> {
  const api = (scope === 'customer' ? customerApi : adminApi) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const a = await settle(() => api[method](...structuredClone(args)))
  const b = await settle(() => http(scope, method, args))
  checks++
  const d = firstDiff(normalize(a), normalize(b))
  if (d) fail(`${scope}.${method}: ${d}`)
  return (b.ok ? b.value : a.ok ? a.value : { error: b.code }) as T
}
const c = (method: keyof typeof customerApi, ...args: unknown[]) => both('customer', method, ...args)
const a = (method: keyof typeof adminApi, ...args: unknown[]) => both('admin', method, ...args)

/** OTP codes differ on the two sides: ask both, then answer each with its own code. */
async function otpBoth(requestMethod: 'requestLoginOtp' | 'sendCodOtp', arg: string, then: (code: string) => [string, unknown[]]) {
  const memCode = ((await (customerApi as any)[requestMethod](arg)) as { devCode: string }).devCode
  const srvCode = ((await http('customer', requestMethod, [arg])) as { devCode: string }).devCode
  const [method, memArgs] = then(memCode)
  const [, srvArgs] = then(srvCode)
  const x = await settle(() => (customerApi as any)[method](...memArgs))
  const y = await settle(() => http('customer', method, srvArgs))
  checks++
  const d = firstDiff(normalize(x), normalize(y))
  if (d) fail(`customer.${method}: ${d}`)
  return (y.ok ? y.value : null) as any
}

/** Payment ids differ on the two sides: run create → gateway → verify on each. */
async function payBoth(kind: 'bkash' | 'card', orderId: string, outcome: 'success' | 'failure') {
  const card = { type: 'DEBIT', brand: 'VISA', last4: '4242' }
  const run = async (call: (m: string, args: unknown[]) => Promise<unknown>) => {
    const created = (await call(`${kind}Create`, [orderId])) as { paymentID: string }
    await call(`${kind}GatewaySubmit`, kind === 'card' ? [created.paymentID, outcome, card] : [created.paymentID, outcome])
    return { created, verified: await call(`${kind}Verify`, [created.paymentID]) }
  }
  const x = await settle(() => run((m, args) => (customerApi as any)[m](...args)))
  const y = await settle(() => run((m, args) => http('customer', m, args)))
  checks++
  const d = firstDiff(normalize(x), normalize(y))
  if (d) fail(`customer.${kind} payment: ${d}`)
}


/** Read-only checks on imported data (HB_PARITY_FROM): staff passwords are unknown, so sessions are made directly. */
async function importedScenario() {
  const staff = mem.staff.find((s) => s.role === 'SUPER_ADMIN' && !s.disabled && s.passwordHash)!
  const value = sessionValue(staff)
  memSessions.set('hb.admin.session', value)
  tokens.admin = 'parity-' + Date.now()
  await SessionM.create({ token: tokens.admin, scope: 'admin', subject: value, createdAt: new Date() })
  await c('slides')
  await c('catalog')
  for (const m of ['me', 'staffList', 'staffAccounts', 'dashboard', 'listOrders', 'inventory', 'catalog', 'taxonomy', 'slides', 'listReturns', 'refundQueue', 'listApprovals', 'codSettlement', 'customers', 'auditLog'] as const) await a(m)
  for (const o of mem.orders) await a('orderDetail', o.id)
  for (const mobile of Object.keys(mem.customers)) {
    memSessions.set('hb.session', mobile)
    tokens.customer = 'parity-c-' + mobile
    await SessionM.create({ token: tokens.customer, scope: 'customer', subject: mobile, createdAt: new Date() })
    for (const m of ['me', 'listOrders', 'listReturns', 'exportMyData'] as const) await c(m)
  }
}

// ---------- the scenario ----------
async function fullScenario() {
  const signInStaff = (email: string) => a('signIn', email, 'hb1234#')

  await c('slides')
  const cat = await c('catalog')
  const products = (cat.products as any[])
    .filter((p) => p.available[p.variants[0].id] > 3)
    .sort((x, y) => x.variants[0].pricePaisa - y.variants[0].pricePaisa)
  const [p1, p2, p3] = products
  const line = (p: any, qty: number) => ({ productId: p.id, variantId: p.variants[0].id, qty })
  await c('quote', [line(p1, 2), line(p2, 1)], 'z-dhaka', 'WELCOME10')
  await c('me')
  await c('codEligibility', 100)

  const mobile = '01712345678'
  await c('requestLoginOtp', 'bad')
  await otpBoth('requestLoginOtp', mobile, (code) => ['login', [mobile, code, { name: 'Parity Tester', marketingSms: true }]])
  await c('me')
  await c('updateProfile', { name: 'Parity T.', email: 'p@example.com' })
  const addr = await c('saveAddress', { label: 'Home', recipientName: 'Parity T.', mobile, divisionId: 'dv-dhaka', districtId: 'ds-dhaka', upazilaId: 'up-gulshan', areaId: 'ar-gulshan-1', line: 'Road 1' })
  await c('saveAddress', { label: 'Bad', recipientName: '', mobile, divisionId: '', districtId: '', upazilaId: '', areaId: '', line: '' })
  await c('setConsent', 'MARKETING_SMS', false)
  await c('setConsent', 'TERMS', false)
  await c('codEligibility', 5_000_00)

  // COD order, verified by OTP
  const cod = await c('placeOrder', { lines: [line(p1, 2), line(p2, 1)], addressId: addr.id, paymentMethod: 'COD' }, 'k-cod-1')
  await c('placeOrder', { lines: [line(p1, 2), line(p2, 1)], addressId: addr.id, paymentMethod: 'COD' }, 'k-cod-1')
  await otpBoth('sendCodOtp', cod.id, (code) => ['verifyCod', [cod.id, code]])
  // Prepaid orders: bKash success, card failure then switch to COD, one cancelled
  const bk = await c('placeOrder', { lines: [line(p3, 1)], addressId: addr.id, paymentMethod: 'BKASH' }, 'k-bk-1')
  await payBoth('bkash', bk.id, 'success')
  const cd = await c('placeOrder', { lines: [line(p2, 1)], addressId: addr.id, paymentMethod: 'CARD' }, 'k-cd-1')
  await payBoth('card', cd.id, 'failure')
  await c('switchToCod', cd.id)
  const cx = await c('placeOrder', { lines: [line(p1, 1)], addressId: addr.id, paymentMethod: 'BKASH' }, 'k-cx-1')
  await c('cancelOrder', cx.id, 'Changed my mind')
  await c('placeOrder', { lines: [line(p1, 999)], addressId: addr.id, paymentMethod: 'COD' }, 'k-oos')
  await c('listOrders')
  await c('getOrder', cod.id)
  await c('catalog')

  // ---- admin ----
  await a('me')
  await a('signIn', 'admin@homebusket.com', 'wrong-password')
  await signInStaff('admin@homebusket.com')
  await a('me')
  await a('staffList')
  await a('staffAccounts')
  await a('dashboard')
  await a('listOrders')
  await a('orderDetail', cod.id)
  await a('verifyByCall', cd.id, 'called, confirmed')
  await a('addNote', cod.id, 'Leave at the gate')

  // Fulfil the COD order: pack short, dispatch with a courier, partial delivery
  await a('startPacking', cod.id)
  await a('completePacking', cod.id, { [p1.variants[0].id]: 1, [p2.variants[0].id]: 1 })
  await a('dispatch', cod.id, 'PATHAO', 'PTH-1')
  await a('outForDelivery', cod.id)
  await a('recordDelivery', cod.id, { type: 'PARTIAL', proof: 'OTP', accepted: { [p1.variants[0].id]: 1, [p2.variants[0].id]: 0 } })
  await a('receiveReturnedGoods', cod.id, { [p2.variants[0].id]: { restock: 0, damaged: 1 } })
  await a('codSettlement')
  const pending = (await a('codSettlement')).pending as any[]
  const pathao = pending.filter((o) => o.courier?.provider === 'PATHAO')
  await a('settleCod', 'PATHAO', pathao.map((o) => o.id), 'PATHAO-FILE-1', 1)
  await a('settleCod', 'PATHAO', pathao.map((o) => o.id), 'PATHAO-FILE-1', pathao.reduce((n, o) => n + (o.codCollectedPaisa ?? 0), 0))

  // Prepaid order: full delivery, then a customer return and refund (maker: manager, checker: finance)
  await a('startPacking', bk.id)
  await a('completePacking', bk.id, {})
  await a('dispatch', bk.id, 'OWN', '')
  await a('outForDelivery', bk.id)
  await a('recordDelivery', bk.id, { type: 'DELIVERED', proof: 'PHOTO' })
  await c('createReturn', bk.id, [{ variantId: p3.variants[0].id, qty: 1 }], 'DAMAGED', 'Box was crushed')
  await c('createReturn', bk.id, [{ variantId: p3.variants[0].id, qty: 1 }], 'DAMAGED', 'again')
  await c('listReturns')
  const rets = await a('listReturns')
  await a('decideReturn', rets[0].id, true, 'ok')
  await a('receiveReturn', rets[0].id, { [p3.variants[0].id]: { restock: 1, damaged: 0 } })
  const queue = await a('refundQueue')
  await signInStaff('manager@homebusket.com')
  const ret = (queue.queue as any[]).find((x) => x.returnId)
  const refund = await a('initiateRefund', { orderId: ret.order.id, returnId: ret.returnId, amountPaisa: ret.amountPaisa, method: 'BKASH', account: '01700000000' })
  await a('decide', refund.approvalId, true, 'self')
  await a('listApprovals')

  // Card/COD order: failed delivery attempts, returned to origin
  await signInStaff('admin@homebusket.com')
  await a('startPacking', cd.id)
  await a('completePacking', cd.id, {})
  await a('dispatch', cd.id, 'STEADFAST', 'SF-9')
  await a('outForDelivery', cd.id)
  await a('recordDelivery', cd.id, { type: 'FAILED', reason: 'Not home' })
  await a('returnToOrigin', cd.id, 'Refused')
  await a('receiveReturnedGoods', cd.id, {})
  await a('cancelOrder', cd.id, 'too late')

  // Inventory and approvals
  const v1 = p1.variants[0].id
  await a('receiveStock', v1, 10, 5000, 'PO-1')
  await a('receiveStock', v1, 0, 5000, 'PO-1')
  const adj = await a('requestAdjustment', v1, 'onHand', -2, 'Counted short')
  await a('setReorderLevel', v1, 7)
  await a('inventory')
  const edited = { ...p2, variants: p2.variants.map((v: any, i: number) => (i === 0 ? { ...v, pricePaisa: v.pricePaisa + 500 } : v)) }
  await a('saveProduct', edited)
  await a('saveProduct', { ...edited, variants: [...edited.variants, { id: '', sku: 'PARITY-NEW-1', label: { en: '2 kg', bn: '২ কেজি' }, pricePaisa: 99900 }] })
  await a('saveProduct', { ...p3, id: '', slug: 'parity-copy', variants: [{ id: '', sku: 'PARITY-COPY-1', label: { en: '1 pc', bn: '১ পিস' }, pricePaisa: 12300 }] })
  await a('saveProduct', { ...p3, id: '', slug: p3.slug })
  await a('catalog')
  await signInStaff('finance@homebusket.com')
  const approvals = await a('listApprovals')
  for (const ap of approvals as any[]) if (ap.status === 'PENDING') await a('decide', ap.id, true, 'checked')
  await a('decide', adj.id, true, 'again')
  await c('catalog')

  // Taxonomy and slides
  await signInStaff('admin@homebusket.com')
  await a('taxonomy')
  const newCat = await a('saveCategory', { id: '', slug: 'parity-cat', name: { en: 'Parity', bn: 'প্যারিটি' }, icon: '🧪' })
  await a('saveCategory', { ...newCat, name: { en: 'Parity 2', bn: 'প্যারিটি ২' } })
  await a('saveCategory', { id: '', slug: 'parity-cat', name: { en: 'Dup', bn: 'ডুপ' }, icon: 'x' })
  await a('moveCategory', newCat.id, -1)
  await a('deleteCategory', p1.categoryId)
  await a('deleteCategory', newCat.id)
  const brand = await a('saveBrand', { id: '', name: { en: 'Parity Brand', bn: 'প্যারিটি ব্র্যান্ড' } })
  await a('saveBrand', { id: '', name: { en: 'parity brand', bn: 'x' } })
  await a('deleteBrand', brand.id)
  await a('slides')
  const slide = await a('saveSlide', { id: '', image: 'slides/x.jpg', title: { en: 'Hi', bn: 'হাই' }, subtitle: { en: 's', bn: 's' }, link: '/', active: true })
  await a('moveSlide', slide.id, -1)
  await a('saveSlide', { ...slide, active: false })
  await a('deleteSlide', slide.id)
  await c('slides')

  // Customers, staff, audit
  await a('customers')
  await a('setCodBlock', mobile, true, 'Too many refusals')
  await c('codEligibility', 100)
  await a('setCodBlock', mobile, false, 'Cleared')
  const st = await a('createStaff', { id: '', name: 'Parity Staff', email: 'parity@homebusket.com', role: 'SUPPORT' }, 'Temp#12345')
  await a('createStaff', { id: '', name: 'Dup', email: 'PARITY@homebusket.com', role: 'SUPPORT' }, 'Temp#12345')
  await a('updateStaff', { ...st, role: 'WAREHOUSE' })
  await a('updateStaff', { id: 'st-admin', name: 'Farhana Akter', email: 'admin@homebusket.com', role: 'MANAGER' })
  await a('setStaffPassword', st.id, 'Other#12345')
  await a('signIn', 'parity@homebusket.com', 'Other#12345')
  await a('dashboard')
  await a('changePassword', 'Other#12345', 'Mine#123456')
  await a('me')
  await a('dashboard')
  await signInStaff('admin@homebusket.com')
  await a('updateStaff', { ...st, role: 'WAREHOUSE', disabled: true })
  await a('staffAccounts')
  await a('auditLog')
  await a('dashboard')
  await a('listOrders')

  // Customer account data, then sign out
  await c('exportMyData')
  await c('deleteAddress', addr.id)
  await c('requestDeletion')
  await c('logout')
  await c('me')
  await a('signOut')
  await a('me')
  await a('listOrders')

}

if (FROM) await importedScenario()
else await fullScenario()

// ---------- report ----------
server.close()
await sequelize.close()
const ms = Object.entries(timings).map(([k, xs]) => [k, xs.reduce((n, x) => n + x, 0) / xs.length] as const)
const avg = ms.reduce((n, [, x]) => n + x, 0) / ms.length
console.log(`server latency (local db): mean ${avg.toFixed(1)} ms per call; slowest: ${[...ms].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, x]) => `${k} ${x.toFixed(0)}ms`).join(', ')}`)
if (failures.length) {
  console.log(`\n${failures.length} of ${checks} checks differ:\n`)
  for (const f of failures) console.log(`- ${f}\n`)
  process.exit(1)
}
console.log(`parity: all ${checks} checks match`)
