/**
 * Postgres persistence for the shared business logic.
 *
 * The shared code works on one in-memory `Db` object. This module keeps that object in memory
 * as the server's working copy, loads it from Postgres at startup, and after every API call
 * writes only the rows that changed, in one transaction. Each collection has its own table with
 * the record as JSONB plus a few generated columns for querying (status, totals, ...).
 *
 * One server process owns the data: calls run one at a time (see `serialize` in index.ts).
 */
import type { Db } from '../../shared/src/db'
import type { DbStore } from '../../shared/src/runtime'
import pg from 'pg'

/** Arrays of records with an id. Their order matters (e.g. categories), kept in `ord`. */
const LISTS = {
  categories: `slug text generated always as (data->>'slug') stored`,
  brands: ``,
  slides: `active boolean generated always as ((data->>'active')::boolean) stored`,
  products: `slug text generated always as (data->>'slug') stored,
    category_id text generated always as (data->>'categoryId') stored,
    brand_id text generated always as (data->>'brandId') stored,
    active boolean generated always as ((data->>'active')::boolean) stored`,
  staff: `email text generated always as (data->>'email') stored,
    role text generated always as (data->>'role') stored`,
  orders: `number text generated always as (data->>'number') stored,
    status text generated always as (data->>'status') stored,
    payment_method text generated always as (data->>'paymentMethod') stored,
    payment_status text generated always as (data->>'paymentStatus') stored,
    customer_mobile text generated always as (data->>'customerMobile') stored,
    total_paisa bigint generated always as ((data->>'totalPaisa')::bigint) stored,
    created_at text generated always as (data->>'createdAt') stored`,
  movements: `variant_id text generated always as (data->>'variantId') stored,
    type text generated always as (data->>'type') stored,
    qty integer generated always as ((data->>'qty')::integer) stored,
    at text generated always as (data->>'at') stored`,
  returns: `order_id text generated always as (data->>'orderId') stored,
    status text generated always as (data->>'status') stored`,
  refunds: `order_id text generated always as (data->>'orderId') stored,
    status text generated always as (data->>'status') stored,
    amount_paisa bigint generated always as ((data->>'amountPaisa')::bigint) stored`,
  approvals: `kind text generated always as (data->>'kind') stored,
    status text generated always as (data->>'status') stored`,
  settlements: ``,
  audit: `at text generated always as (data->>'at') stored,
    action text generated always as (data->>'action') stored,
    by_staff text generated always as (data->>'by') stored`,
} satisfies Partial<Record<keyof Db, string>>

/** Records keyed by a string (variant id, mobile, payment id ...). */
const MAPS = {
  stock: `on_hand integer generated always as ((data->>'onHand')::integer) stored,
    reserved integer generated always as ((data->>'reserved')::integer) stored,
    damaged integer generated always as ((data->>'damaged')::integer) stored`,
  customers: `name text generated always as (data->>'name') stored`,
  idempotency: ``,
  otps: ``,
  bkash: ``,
  cards: ``,
} satisfies Partial<Record<keyof Db, string>>

/** Everything else is small and kept as one row each in hb_meta. */
const META = ['seq', 'codBlacklist', 'deletionRequests'] as const satisfies readonly (keyof Db)[]

type ListName = keyof typeof LISTS
type MapName = keyof typeof MAPS
const listNames = Object.keys(LISTS) as ListName[]
const mapNames = Object.keys(MAPS) as MapName[]
const table = (name: string) => `hb_${name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`

export const pool = new pg.Pool({ max: 4 })

/**
 * Tables that migrate() just created in a database that already had data. Their collection is
 * left out when loading, so the shared load() fills it with its starting data (e.g. slides).
 */
const createdNow = new Set<string>()

/** Create the database (if missing) and the tables. */
export async function migrate() {
  const dbName = process.env.PGDATABASE ?? 'homebasket'
  const admin = new pg.Client({ database: 'postgres' })
  await admin.connect()
  try {
    const { rowCount } = await admin.query('select 1 from pg_database where datname = $1', [dbName])
    if (!rowCount) {
      await admin.query(`create database ${pg.escapeIdentifier(dbName)}`)
      console.log(`db: created database ${dbName}`)
    }
  } finally {
    await admin.end()
  }
  const sql = [
    ...listNames.map((n) => `create table if not exists ${table(n)} (
      id text primary key,
      ord double precision not null,
      data jsonb not null${LISTS[n] ? `,\n      ${LISTS[n]}` : ''}
    )`),
    ...mapNames.map((n) => `create table if not exists ${table(n)} (
      key text primary key,
      data jsonb not null${MAPS[n] ? `,\n      ${MAPS[n]}` : ''}
    )`),
    `create table if not exists hb_meta (key text primary key, data jsonb not null)`,
    `create table if not exists hb_sessions (
      token text primary key,
      scope text not null check (scope in ('customer', 'admin')),
      subject text not null,
      created_at timestamptz not null default now()
    )`,
    `create index if not exists hb_orders_status on hb_orders (status)`,
    `create index if not exists hb_orders_customer on hb_orders (customer_mobile)`,
    `create index if not exists hb_movements_variant on hb_movements (variant_id)`,
  ]
  for (const n of [...listNames, ...mapNames]) {
    const { rows } = await pool.query<{ t: string | null }>('select to_regclass($1) as t', [table(n)])
    if (!rows[0].t) createdNow.add(n)
  }
  for (const s of sql) await pool.query(s)
}

// ---------- the working copy and what Postgres last saw ----------

let memory: Db | null = null
let resetPending = false
/** Per collection: id/key → [ord, JSON] as last written (lists) or JSON (maps, meta). */
let lastLists = new Map<ListName, Map<string, { ord: number; json: string }>>()
let lastMaps = new Map<MapName, Map<string, string>>()
let lastMeta = new Map<string, string>()

/** Read everything from Postgres into memory. Leaves memory null for an empty database. */
export async function loadFromDb() {
  // Only the first load after creating them: later loads (e.g. after a failed write) read the rows.
  const skip = new Set(createdNow)
  createdNow.clear()
  lastLists = new Map()
  lastMaps = new Map()
  lastMeta = new Map()
  const meta = await pool.query<{ key: string; data: unknown }>('select key, data from hb_meta')
  if (!meta.rows.some((r) => r.key === 'seq')) {
    memory = null
    return
  }
  const db = {} as Record<string, unknown>
  for (const r of meta.rows) {
    db[r.key] = r.data
    lastMeta.set(r.key, JSON.stringify(r.data))
  }
  for (const n of listNames) {
    if (skip.has(n)) continue
    const { rows } = await pool.query<{ id: string; ord: number; data: unknown }>(`select id, ord, data from ${table(n)} order by ord`)
    db[n] = rows.map((r) => r.data)
    lastLists.set(n, new Map(rows.map((r) => [r.id, { ord: r.ord, json: JSON.stringify(r.data) }])))
  }
  for (const n of mapNames) {
    if (skip.has(n)) continue
    const { rows } = await pool.query<{ key: string; data: unknown }>(`select key, data from ${table(n)}`)
    db[n] = Object.fromEntries(rows.map((r) => [r.key, r.data]))
    lastMaps.set(n, new Map(rows.map((r) => [r.key, JSON.stringify(r.data)])))
  }
  memory = db as unknown as Db
}

export const pgStore: DbStore = {
  load: () => (memory ? structuredClone(memory) : null),
  save: (db) => {
    memory = db
  },
  reset: () => {
    memory = null
    resetPending = true
  },
}

/**
 * Positions for a list: keep each existing row's `ord` while the order still agrees with it, and
 * slot new rows between their neighbours. Renumber everything only when rows were reordered.
 */
function orderList(items: { id: string }[], prev: Map<string, { ord: number }>): number[] {
  const known = items.map((it) => prev.get(it.id)?.ord)
  const seen = known.filter((o): o is number => o !== undefined)
  if (seen.some((o, i) => i > 0 && o <= seen[i - 1])) return items.map((_, i) => i)
  const ords: number[] = []
  for (let i = 0; i < items.length; i++) {
    if (known[i] !== undefined) {
      ords.push(known[i]!)
      continue
    }
    const before = i > 0 ? ords[i - 1] : undefined
    const after = known.slice(i + 1).find((o) => o !== undefined)
    ords.push(before === undefined ? (after === undefined ? i : after - 1) : after === undefined ? before + 1 : (before + after) / 2)
  }
  return ords
}

/** Write what changed since the last persist. On failure memory is reloaded from Postgres. */
export async function persist() {
  const client = await pool.connect()
  try {
    await client.query('begin')
    if (resetPending) {
      await client.query(`truncate ${[...listNames, ...mapNames].map(table).join(', ')}, hb_meta, hb_sessions`)
      lastLists = new Map()
      lastMaps = new Map()
      lastMeta = new Map()
    }
    const nextLists = new Map(lastLists)
    const nextMaps = new Map(lastMaps)
    const nextMeta = new Map(lastMeta)
    if (memory) {
      const db = memory as unknown as Record<string, unknown>
      for (const n of listNames) {
        const items = (db[n] ?? []) as { id: string }[]
        const prev = lastLists.get(n) ?? new Map()
        const ords = orderList(items, prev)
        const now = new Map<string, { ord: number; json: string }>()
        const up: [string[], number[], string[]] = [[], [], []]
        items.forEach((it, i) => {
          if (typeof it.id !== 'string') throw new Error(`${n}[${i}] has no id`)
          const json = JSON.stringify(it)
          now.set(it.id, { ord: ords[i], json })
          const p = prev.get(it.id)
          if (!p || p.ord !== ords[i] || p.json !== json) {
            up[0].push(it.id)
            up[1].push(ords[i])
            up[2].push(json)
          }
        })
        const gone = [...prev.keys()].filter((id) => !now.has(id))
        if (gone.length) await client.query(`delete from ${table(n)} where id = any($1)`, [gone])
        if (up[0].length) {
          await client.query(
            `insert into ${table(n)} (id, ord, data) select * from unnest($1::text[], $2::float8[], $3::jsonb[])
             on conflict (id) do update set ord = excluded.ord, data = excluded.data`,
            up,
          )
        }
        nextLists.set(n, now)
      }
      for (const n of mapNames) {
        const rec = (db[n] ?? {}) as Record<string, unknown>
        const prev = lastMaps.get(n) ?? new Map()
        const now = new Map<string, string>()
        const up: [string[], string[]] = [[], []]
        for (const [k, v] of Object.entries(rec)) {
          const json = JSON.stringify(v)
          now.set(k, json)
          if (prev.get(k) !== json) {
            up[0].push(k)
            up[1].push(json)
          }
        }
        const gone = [...prev.keys()].filter((k) => !now.has(k))
        if (gone.length) await client.query(`delete from ${table(n)} where key = any($1)`, [gone])
        if (up[0].length) {
          await client.query(
            `insert into ${table(n)} (key, data) select * from unnest($1::text[], $2::jsonb[])
             on conflict (key) do update set data = excluded.data`,
            up,
          )
        }
        nextMaps.set(n, now)
      }
      for (const k of META) {
        const json = JSON.stringify(db[k] ?? null)
        if (lastMeta.get(k) !== json) {
          await client.query('insert into hb_meta (key, data) values ($1, $2::jsonb) on conflict (key) do update set data = excluded.data', [k, json])
          nextMeta.set(k, json)
        }
      }
    }
    await client.query('commit')
    lastLists = nextLists
    lastMaps = nextMaps
    lastMeta = nextMeta
    resetPending = false
  } catch (e) {
    await client.query('rollback').catch(() => {})
    resetPending = false
    await loadFromDb()
    throw e
  } finally {
    client.release()
  }
}

// ---------- sessions ----------

export type Scope = 'customer' | 'admin'

export async function sessionSubject(token: string, scope: Scope): Promise<string | null> {
  const { rows } = await pool.query<{ subject: string }>('select subject from hb_sessions where token = $1 and scope = $2', [token, scope])
  return rows[0]?.subject ?? null
}

export async function createSession(token: string, scope: Scope, subject: string) {
  await pool.query('insert into hb_sessions (token, scope, subject) values ($1, $2, $3)', [token, scope, subject])
}

export async function endSession(token: string) {
  await pool.query('delete from hb_sessions where token = $1', [token])
}
