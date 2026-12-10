/**
 * Set staff passwords from the terminal, e.g. when the super admin is locked out.
 *   npm --prefix server run staff-password -- admin@homebusket.com            random temporary password
 *   npm --prefix server run staff-password -- admin@homebusket.com 'Pass#123'  this temporary password
 *   npm --prefix server run staff-password -- --all 'hb1234#'                  every active account
 * Everyone set this way must choose their own password at their next sign-in. The API server may
 * keep running: it reads staff accounts from the database (cached for at most a few seconds).
 */
import './config'
import { printPasswords, setTemporaryPasswords } from './bootstrap'
import { setupDatabase } from './db/setup'
import { sequelize } from './db/sequelize'

const [target, password] = process.argv.slice(2)
if (!target) {
  console.error('Usage: npm --prefix server run staff-password -- <staff email | --all> [temporary password]')
  process.exit(1)
}
if (password !== undefined && password.length < 6) {
  console.error('Use a temporary password of at least 6 characters.')
  process.exit(1)
}
await setupDatabase()
const list = await setTemporaryPasswords(target === '--all' ? 'all' : target, password)
if (!list.length) {
  console.error(target === '--all' ? 'No active staff accounts.' : `No staff account with email ${target}.`)
  process.exitCode = 1
} else printPasswords(list, `Temporary password${list.length > 1 ? 's' : ''} set:`)
await sequelize.close()
