/**
 * Per-request context: who is signed in (by token), the sign-ins and sign-outs a call makes, and
 * the transaction its writes run in.
 */
import { randomBytes } from 'node:crypto'
import type { Transaction } from 'sequelize'
import { SessionM, type Scope } from '../db/models'
import { sequelize } from '../db/sequelize'

/**
 * Token → subject, so most requests need no sessions query. The table stays the source of truth:
 * a cache miss reads it, and sign-out removes the token from both.
 */
const cache = new Map<string, { scope: Scope; subject: string }>()
const CACHE_MAX = 20_000

function remember(token: string, v: { scope: Scope; subject: string }) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!)
  cache.set(token, v)
}

export function forgetAllSessions() {
  cache.clear()
}

export class Ctx {
  private subjects: Partial<Record<Scope, string | null>> = {}
  /** Sign-ins (a subject) and sign-outs (null) made by this call, applied once it succeeds. */
  readonly changes = new Map<Scope, string | null>()

  constructor(readonly tokens: Partial<Record<Scope, string>>) {}

  /** Look up both tokens at once, before the handler runs. */
  async resolve() {
    await Promise.all(
      (['customer', 'admin'] as const).map(async (scope) => {
        const token = this.tokens[scope]
        if (!token) return void (this.subjects[scope] = null)
        const hit = cache.get(token)
        if (hit) return void (this.subjects[scope] = hit.scope === scope ? hit.subject : null)
        const row = await SessionM.findByPk(token, { raw: true })
        if (row) remember(token, { scope: row.scope, subject: row.subject })
        this.subjects[scope] = row && row.scope === scope ? row.subject : null
      }),
    )
  }

  /** The signed-in subject: a customer's mobile, or "<staff id>|<password stamp>". */
  subject(scope: Scope): string | null {
    return this.subjects[scope] ?? null
  }

  signIn(scope: Scope, subject: string) {
    this.subjects[scope] = subject
    this.changes.set(scope, subject)
  }

  signOut(scope: Scope) {
    this.subjects[scope] = null
    this.changes.set(scope, null)
  }

  /** Run writes in one transaction; on any error nothing is saved. */
  tx<T>(fn: (t: Transaction) => Promise<T>): Promise<T> {
    return sequelize.transaction(fn)
  }

  /** Store this call's sign-ins and sign-outs. Returns the header value per scope (token, or '' when signed out). */
  async commitSessions(): Promise<Partial<Record<Scope, string>>> {
    const out: Partial<Record<Scope, string>> = {}
    for (const [scope, subject] of this.changes) {
      const old = this.tokens[scope]
      if (old) {
        cache.delete(old)
        await SessionM.destroy({ where: { token: old } })
      }
      if (subject) {
        const token = randomBytes(32).toString('base64url')
        await SessionM.create({ token, scope, subject, createdAt: new Date() })
        remember(token, { scope, subject })
        out[scope] = token
      } else out[scope] = ''
    }
    return out
  }
}
