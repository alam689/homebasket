/**
 * Reset a staff member's password from the terminal, e.g. when the super admin is locked out.
 *   npm --prefix server run staff-password -- admin@homebusket.test
 * Stop the API server first: it keeps its own copy of the data and would overwrite this change.
 */
import { PORT } from './config'
import { configureRuntime } from '../../shared/src/runtime'
import { printPassword, setTemporaryPassword } from './bootstrap'
import { loadFromDb, migrate, pgStore, pool } from './store'

const email = process.argv[2]
if (!email) {
  console.error('Usage: npm --prefix server run staff-password -- <staff email>')
  process.exit(1)
}
const running = await fetch(`http://127.0.0.1:${PORT}/api/health`).then(() => true, () => false)
if (running) {
  console.error(`The API server is running on port ${PORT}. Stop it first, then run this again.`)
  process.exit(1)
}
configureRuntime({ db: pgStore, latency: false, demo: false, sessions: { get: () => null, set: () => {}, remove: () => {} } })
await migrate()
await loadFromDb()
const t = await setTemporaryPassword(email)
if (!t) {
  console.error(`No staff account with email ${email}.`)
  process.exitCode = 1
} else printPassword(t, `Temporary password for ${t.name}:`)
await pool.end()
