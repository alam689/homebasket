/**
 * Staff passwords on the server. The sample data has none, so on first start the super admin gets
 * a random one-time password, printed once to the console. `staff-password.ts` sets them by hand.
 */
import { Op, type WhereOptions } from 'sequelize'
import { hashPassword, randomPassword } from '../../shared/src/password'
import { now } from '../../shared/src/rules'
import { audit } from './db/ids'
import { StaffM, type StaffRowDb } from './db/models'
import { sequelize } from './db/sequelize'
import { staffChanged } from './domain/staff'

export interface TemporaryPassword {
  name: string
  email: string
  password: string
}

/**
 * Give staff a temporary password they must change at their next sign-in. `who` is an email,
 * 'all' (every active account), or undefined (the first super admin). `password` defaults to a
 * random one per account. Unlocks the accounts and ends their sessions.
 */
export async function setTemporaryPasswords(who?: string, password?: string, reason = 'set from the server console'): Promise<TemporaryPassword[]> {
  const where: WhereOptions<StaffRowDb> =
    who === 'all' ? { disabled: false } : who ? { email: who.trim().toLowerCase() } : { role: 'SUPER_ADMIN' }
  const targets = await StaffM.findAll({ where, order: [['position', 'ASC']], limit: who === undefined ? 1 : undefined, raw: true })
  const out: (TemporaryPassword & { id: string; hash: string })[] = []
  for (const s of targets) {
    const pw = password ?? randomPassword()
    out.push({ id: s.id, name: s.name, email: s.email, password: pw, hash: await hashPassword(pw) })
  }
  await sequelize.transaction(async (t) => {
    for (const s of out) {
      await StaffM.update(
        { passwordHash: s.hash, passwordStamp: now(), mustChangePassword: true, failedLogins: 0, lockedUntil: null },
        { where: { id: s.id }, transaction: t },
      )
      await audit(t, 'system', 'auth.password_set', 'staff', s.id, reason)
    }
    staffChanged(t)
  })
  return out.map(({ name, email, password }) => ({ name, email, password }))
}

export function printPasswords(list: TemporaryPassword[], why: string) {
  const lines = [why, '', ...list.map((t) => `  ${t.email.padEnd(30)} ${t.password}   (${t.name})`), '', 'Each person must choose their own password at their next sign-in.']
  const width = Math.max(...lines.map((l) => l.length)) + 4
  console.log(`\n${'='.repeat(width)}\n${lines.map((l) => `  ${l}`).join('\n')}\n${'='.repeat(width)}\n`)
}

/** First start: no staff member has a password yet, so nobody could sign in. */
export async function ensureFirstPassword() {
  if (await StaffM.count({ where: { passwordHash: { [Op.ne]: null } } })) return
  const list = await setTemporaryPasswords(undefined, undefined, 'first start')
  if (list.length) printPasswords(list, 'No staff account has a password yet. Temporary super admin password (shown only once):')
}
