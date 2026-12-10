/**
 * Where the shared business logic keeps its state. In the browser (the GitHub Pages demo) the
 * database is one localStorage document and sessions are localStorage keys. The API server
 * (server/) swaps in a Postgres-backed store and per-request sessions, so the same logic runs
 * there unchanged.
 */
import type { Db } from './db'
import { ApiError } from './types'

export interface DbStore {
  /** A copy of the current database the caller may mutate, or null when there is none yet. */
  load(): Db | null
  /** Replace the database with this one. */
  save(db: Db): void
  /** Forget everything: the next load seeds a fresh database. */
  reset(): void
}

/** Who is signed in. Keys: 'hb.session' (customer mobile) and 'hb.admin.session' (staff id). */
export interface SessionStore {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

const DB_KEY = 'hb.mockdb.v3'

const browserDb: DbStore = {
  load() {
    const raw = localStorage.getItem(DB_KEY)
    if (!raw) return null
    try {
      return JSON.parse(raw) as Db
    } catch {
      return null
    }
  },
  save(db) {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db))
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        throw new ApiError('STORAGE_FULL', 'Browser storage is full. Remove some uploaded photos and try again.')
      }
      throw e
    }
  },
  reset() {
    localStorage.removeItem(DB_KEY)
  },
}

const browserSessions: SessionStore = {
  get: (k) => localStorage.getItem(k),
  set: (k, v) => localStorage.setItem(k, v),
  remove: (k) => localStorage.removeItem(k),
}

export const runtime = {
  db: browserDb,
  sessions: browserSessions,
  /** Simulated network delay for the in-browser demo; the server turns it off. */
  latency: true,
  /** Browser-only demo: staff accounts get the shared demo password. The server turns it off. */
  demo: true,
}

/** Install the server's stores. Call once at startup, before any API call. */
export function configureRuntime(opts: Partial<typeof runtime>) {
  Object.assign(runtime, opts)
}
