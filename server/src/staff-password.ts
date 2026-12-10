/**
 * Set staff passwords from the terminal, e.g. when the super admin is locked out.
 *   npm --prefix server run staff-password -- admin@homebusket.test            random temporary password
 *   npm --prefix server run staff-password -- admin@homebusket.test 'Pass#123'  this temporary password
 *   npm --prefix server run staff-password -- --all 'hb1234#'                  every active account
 * Everyone set this way must choose their own password at their next sign-in.
 * Stop the API server first: it keeps its own copy of the data and would overwrite this change.
 */
import { PORT } from './config'
import { configureRuntime } from '../../shared/src/runtime'
import { printPasswords, setTemporaryPasswords } from './bootstrap'
import { loadFromDb, migrate, pgStore, pool } from './store'

const [target, password] = process.argv.slice(2)
if (!target) {
  console.error('Usage: npm --prefix server run staff-password -- <staff email | --all> [temporary password]')
  process.exit(1)
}
if (password !== undefined && password.length < 6) {
  console.error('Use a temporary password of at least 6 characters.')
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
const list = await setTemporaryPasswords(target === '--all' ? 'all' : target, password)
if (!list.length) {
  console.error(target === '--all' ? 'No active staff accounts.' : `No staff account with email ${target}.`)
  process.exitCode = 1
} else printPasswords(list, `Temporary password${list.length > 1 ? 's' : ''} set:`)
await pool.end()
