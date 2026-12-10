/**
 * HomeBasket API server: Express routes over Postgres through Sequelize. Routes are in app.ts,
 * the API methods in api/, the tables in db/models.ts.
 */
import { HOST, PORT } from './config'
import { createApp } from './app'
import { ensureFirstPassword } from './bootstrap'
import { setupDatabase } from './db/setup'
import { sequelize } from './db/sequelize'
import { sweepExpiredHolds } from './domain/orders'

const source = await setupDatabase()
if (source === 'imported') console.log('Copied the data of the previous server version (hb_* tables) into the new tables. The old tables are kept.')
if (source === 'sample') console.log('New database: loaded the sample data.')
await ensureFirstPassword()

// Unpaid or unverified orders give their stock back when the hold runs out.
const SWEEP_MS = 10_000
const sweep = setInterval(() => sweepExpiredHolds().catch((e) => console.error('Hold sweep failed:', e)), SWEEP_MS)

const server = createApp().listen(PORT, HOST, () => {
  console.log(`api: http://${HOST}:${PORT}/api  (Postgres ${process.env.PGUSER}@${process.env.PGHOST}:${process.env.PGPORT}/${process.env.PGDATABASE})`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    clearInterval(sweep)
    server.close(() => void sequelize.close().then(() => process.exit(0)))
    setTimeout(() => process.exit(0), 3_000).unref()
  })
}
