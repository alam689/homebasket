/**
 * Staff passwords on the server. The seed data has none, so on first start the super admin gets
 * a random one-time password, printed once to the console. `staff-password.ts` sets them by hand.
 */
import { audit, now, tx } from '../../shared/src/db'
import { hashPassword, randomPassword } from '../../shared/src/password'
import { persist } from './store'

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
  const targets = tx((db) =>
    db.staff
      .filter((s) => (who === 'all' ? !s.disabled : who ? s.email.toLowerCase() === who.toLowerCase() : s.role === 'SUPER_ADMIN'))
      .slice(0, who === undefined ? 1 : undefined)
      .map((s) => ({ id: s.id, name: s.name, email: s.email })),
  )
  const out: (TemporaryPassword & { id: string; hash: string })[] = []
  for (const t of targets) {
    const pw = password ?? randomPassword()
    out.push({ ...t, password: pw, hash: await hashPassword(pw) })
  }
  tx((db) => {
    for (const t of out) {
      const s = db.staff.find((x) => x.id === t.id)!
      s.passwordHash = t.hash
      s.passwordStamp = now()
      s.mustChangePassword = true
      delete s.failedLogins
      delete s.lockedUntil
      audit(db, 'system', 'auth.password_set', 'staff', s.id, reason)
    }
  })
  await persist()
  return out.map(({ name, email, password }) => ({ name, email, password }))
}

export function printPasswords(list: TemporaryPassword[], why: string) {
  const lines = [why, '', ...list.map((t) => `  ${t.email.padEnd(30)} ${t.password}   (${t.name})`), '', 'Each person must choose their own password at their next sign-in.']
  const width = Math.max(...lines.map((l) => l.length)) + 4
  console.log(`\n${'='.repeat(width)}\n${lines.map((l) => `  ${l}`).join('\n')}\n${'='.repeat(width)}\n`)
}

/** First start: no staff member has a password yet, so nobody could sign in. */
export async function ensureFirstPassword() {
  const anyPassword = tx((db) => db.staff.some((s) => s.passwordHash))
  if (anyPassword) return
  const list = await setTemporaryPasswords(undefined, undefined, 'first start')
  if (list.length) printPasswords(list, 'No staff account has a password yet. Temporary super admin password (shown only once):')
}
