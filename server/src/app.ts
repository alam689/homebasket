/**
 * HTTP layer (Express).
 *
 *   POST /api/customer/<method>   body: JSON array of arguments → { result } or { error }
 *   POST /api/admin/<method>
 *   GET  /api/health
 *
 * Sign-in: requests carry X-Customer-Token / X-Admin-Token. When a call signs someone in or
 * out, the response sets X-Set-Customer-Token / X-Set-Admin-Token (empty = signed out).
 */
import express, { type NextFunction, type Request, type Response } from 'express'
import { existsSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ApiError } from '../../shared/src/types'
import { admin } from './api/admin'
import { Ctx } from './api/context'
import { customer } from './api/customer'
import { HttpError } from './api/handlers'
import type { Scope } from './db/models'
import { sequelize } from './db/sequelize'

const HANDLERS: Record<Scope, Record<string, (ctx: Ctx, ...args: unknown[]) => Promise<unknown>>> = {
  customer: customer as never,
  admin: admin as never,
}
const HEADER: Record<Scope, string> = { customer: 'x-customer-token', admin: 'x-admin-token' }
const SET_HEADER: Record<Scope, string> = { customer: 'X-Set-Customer-Token', admin: 'X-Set-Admin-Token' }

const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url))

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } })

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('etag', false)
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  app.get('/api/health', async (_req, res) => {
    await sequelize.query('select 1')
    res.json({ ok: true })
  })

  app.post('/api/:scope/:method', express.json({ limit: '25mb', strict: false, type: () => true }), async (req: Request, res: Response) => {
    const scope = req.params.scope as Scope
    const method = String(req.params.method)
    const api = Object.hasOwn(HANDLERS, scope) ? HANDLERS[scope] : undefined
    const fn = api && Object.hasOwn(api, method) ? api[method] : undefined
    if (!fn) return fail(res, 404, 'NOT_FOUND', `Unknown method ${method}.`)
    const args: unknown = req.body ?? []
    if (!Array.isArray(args)) return fail(res, 400, 'BAD_REQUEST', 'Body must be a JSON array of arguments.')

    const tokens: Partial<Record<Scope, string>> = {}
    for (const s of ['customer', 'admin'] as const) {
      const t = req.get(HEADER[s])
      if (t) tokens[s] = t
    }
    const ctx = new Ctx(tokens)
    await ctx.resolve()
    const result = await fn(ctx, ...args)
    for (const [s, token] of Object.entries(await ctx.commitSessions())) res.set(SET_HEADER[s as Scope], token)
    res.json({ result: result ?? null })
  })

  app.use('/api', (_req, res) => fail(res, 404, 'NOT_FOUND', 'No such endpoint.'))

  // The built web app (npm run build → web/dist), when present: one process serves site and API.
  if (existsSync(WEB_DIST)) {
    app.use(
      express.static(WEB_DIST, {
        index: false,
        // Vite fingerprints files in assets/, so they never change; everything else is revalidated.
        setHeaders: (res, file) =>
          res.set('Cache-Control', file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'),
      }),
    )
    // Client-side routes (/products/…, /admin/…) all load index.html; the router takes it from there.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      res.set('Cache-Control', 'no-cache').sendFile(join(WEB_DIST, 'index.html'))
    })
  }

  // Express 5 passes rejected promises from handlers here.
  app.use((e: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (e instanceof ApiError) return fail(res, 400, e.code, e.message)
    if (e instanceof HttpError) return fail(res, e.status, e.code, e.message)
    const err = e as { type?: string; status?: number }
    if (err.type === 'entity.parse.failed') return fail(res, 400, 'BAD_REQUEST', 'Body is not valid JSON.')
    if (err.type === 'entity.too.large') return fail(res, 413, 'TOO_LARGE', 'Request is too large.')
    console.error(e)
    fail(res, 500, 'SERVER', 'Something went wrong on the server.')
  })
  return app
}
