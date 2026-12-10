/**
 * Database setup on start: create the database and tables if missing, and fill a new database once,
 * from the previous server version's hb_* tables when they exist, else from the sample data.
 */
import pg from 'pg'
import { forgetAllSessions } from '../api/context'
import { catalogChanged } from '../domain/catalog'
import { staffChanged } from '../domain/staff'
import { SEQUENCE } from './ids'
import { importDb, readLegacy, sampleData } from './importer'
import { ALL_MODELS, StaffM } from './models'
import { sequelize } from './sequelize'

/** Create the database named in PGDATABASE if it does not exist yet. */
async function createDatabase() {
  const name = process.env.PGDATABASE!
  const admin = new pg.Client({ database: 'postgres' })
  await admin.connect()
  try {
    const { rowCount } = await admin.query('select 1 from pg_database where datname = $1', [name])
    if (!rowCount) await admin.query(`create database "${name.replace(/"/g, '""')}"`)
  } finally {
    await admin.end()
  }
}

/** Create missing tables and indexes. Existing tables are left as they are. */
export async function createTables() {
  await sequelize.query(`create sequence if not exists ${SEQUENCE}`)
  await sequelize.sync()
}

/** Prepare the database. Returns where its data came from, when it was filled just now. */
export async function setupDatabase(): Promise<'existing' | 'imported' | 'sample'> {
  await createDatabase()
  await createTables()
  return sequelize.transaction(async (t) => {
    // Only one process fills a new database, even if two start at once.
    await sequelize.query('select pg_advisory_xact_lock(4801)', { transaction: t })
    if (await StaffM.count({ transaction: t })) return 'existing'
    const legacy = await readLegacy()
    await importDb(legacy ?? sampleData(process.env.HB_SEED_DEMO_PASSWORDS === '1'), t)
    return legacy ? 'imported' : 'sample'
  })
}

/** Empty every table and load the sample data again (demo reset; off unless HB_ALLOW_DEMO_RESET=1). */
export async function resetAll() {
  await sequelize.transaction(async (t) => {
    const tables = ALL_MODELS.map((m) => `"${m.getTableName() as string}"`).join(', ')
    await sequelize.query(`truncate ${tables} restart identity cascade`, { transaction: t })
    await sequelize.query(`select setval('${SEQUENCE}', 1, false)`, { transaction: t })
    await importDb(sampleData(process.env.HB_SEED_DEMO_PASSWORDS === '1'), t)
  })
  catalogChanged()
  staffChanged()
  forgetAllSessions()
}
