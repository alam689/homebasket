/**
 * HomeBasket API server. Runs the shared business logic (shared/src) against Postgres.
 *
 *   POST /api/customer/<method>   body: JSON array of arguments → { result } or { error }
 *   POST /api/admin/<method>
 *   GET  /api/health
 *
 * Sign-in: requests carry X-Customer-Token / X-Admin-Token. When a call signs someone in or
 * out, the response sets X-Set-Customer-Token / X-Set-Admin-Token (empty = signed out).
 */
import { HOST, PORT } from './config'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { adminApi } from '../../shared/src/adminApi'
import { customerApi } from '../../shared/src/customerApi'
import { configureRuntime, type SessionStore } from '../../shared/src/runtime'
import { ApiError } from '../../shared/src/types'
import { ensureFirstPassword } from './bootstrap'
import { createSession, endSession, loadFromDb, migrate, persist, pgStore, pool, sessionSubject, type Scope } from './store'

/** Session key the shared code uses → token scope. */
const SCOPE_OF: Record<string, Scope> = { 'hb.session': 'customer', 'hb.admin.session': 'admin' }
const HEADER: Record<Scope, string> = { customer: 'X-Customer-Token', admin: 'X-Admin-Token' }
const SET_HEADER: Record<Scope, string> = { customer: 'X-Set-Customer-Token', admin: 'X-Set-Admin-Token' }
const MAX_BODY = 25 * 1024 * 1024

interface Ctx {
  tokens: Partial<Record<Scope, string>>
  subjects: Partial<Record<Scope, string | null>>
  /** Sign-ins and sign-outs made by this call, applied once it succeeds. */
  changes: Map<Scope, string | null>
}
const als = new AsyncLocalStorage<Ctx>()

const sessions: SessionStore = {
  get(key) {
    return als.getStore()?.subjects[SCOPE_OF[key]] ?? null
  },
  set(key, value) {
    const ctx = als.getStore()!
    ctx.subjects[SCOPE_OF[key]] = value
    ctx.changes.set(SCOPE_OF[key], value)
  },
  remove(key) {
    const ctx = als.getStore()!
    ctx.subjects[SCOPE_OF[key]] = null
    ctx.changes.set(SCOPE_OF[key], null)
  },
}

configureRuntime({ db: pgStore, sessions, latency: false, demo: false })

const APIS: Record<Scope, Record<string, unknown>> = { customer: customerApi, admin: adminApi }

/** One call at a time: the in-memory working copy and its persist must not interleave. */
let queue: Promise<unknown> = Promise.resolve()
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage): Promise<unknown[]> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > MAX_BODY) throw new ApiError('TOO_LARGE', 'Request is too large.')
    chunks.push(c as Buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  const args = text ? JSON.parse(text) : []
  if (!Array.isArray(args)) throw new ApiError('BAD_REQUEST', 'Body must be a JSON array of arguments.')
  return args
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (req.method === 'GET' && url.pathname === '/api/health') {
    await pool.query('select 1')
    return send(res, 200, { ok: true })
  }
  const m = /^\/api\/(customer|admin)\/([A-Za-z]+)$/.exec(url.pathname)
  if (req.method !== 'POST' || !m) return send(res, 404, { error: { code: 'NOT_FOUND', message: 'No such endpoint.' } })
  const scope = m[1] as Scope
  // Wiping the whole database is for the browser demo only. On the server it needs HB_ALLOW_DEMO_RESET=1.
  if (m[2] === 'demoReset' && process.env.HB_ALLOW_DEMO_RESET !== '1') {
    return send(res, 403, { error: { code: 'FORBIDDEN', message: 'Resetting the data is turned off on this server.' } })
  }
  const fn = Object.hasOwn(APIS[scope], m[2]) ? APIS[scope][m[2]] : undefined
  if (typeof fn !== 'function') return send(res, 404, { error: { code: 'NOT_FOUND', message: `Unknown method ${m[2]}.` } })

  const args = await readBody(req)
  const ctx: Ctx = { tokens: {}, subjects: {}, changes: new Map() }
  for (const s of ['customer', 'admin'] as const) {
    const t = req.headers[HEADER[s].toLowerCase()]
    if (typeof t === 'string' && t) {
      ctx.tokens[s] = t
      ctx.subjects[s] = await sessionSubject(t, s)
    }
  }

  const result = await serialize(async () => {
    try {
      return await als.run(ctx, () => (fn as (...a: unknown[]) => Promise<unknown>)(...args))
    } finally {
      // Also after a failed call: an earlier step of it may have changed data.
      await persist()
    }
  })

  for (const [s, subject] of ctx.changes) {
    if (ctx.tokens[s]) await endSession(ctx.tokens[s]!)
    if (subject) {
      const token = randomBytes(32).toString('base64url')
      await createSession(token, s, subject)
      res.setHeader(SET_HEADER[s], token)
    } else res.setHeader(SET_HEADER[s], '')
  }
  send(res, 200, { result: result ?? null })
}

await migrate()
await loadFromDb()
await ensureFirstPassword()
// Save what load() filled in or upgraded (new collections, data fixes) right away.
await persist()

createServer((req, res) => {
  handle(req, res).catch((e: unknown) => {
    if (e instanceof ApiError) return send(res, 400, { error: { code: e.code, message: e.message } })
    if (e instanceof SyntaxError) return send(res, 400, { error: { code: 'BAD_REQUEST', message: 'Body is not valid JSON.' } })
    console.error(e)
    send(res, 500, { error: { code: 'SERVER', message: 'Something went wrong on the server.' } })
  })
}).listen(PORT, HOST, () => {
  console.log(`api: http://${HOST}:${PORT}/api  (Postgres ${process.env.PGUSER}@${process.env.PGHOST}:${process.env.PGPORT}/${process.env.PGDATABASE})`)
})
