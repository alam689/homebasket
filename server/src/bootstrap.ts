/**
 * Staff passwords on the server. The seed data has none, so on first start the super admin gets
 * a random one-time password, printed once to the console. `staff-password.ts` resets one by hand.
 */
import { audit, now, tx } from '../../shared/src/db'
import { hashPassword, randomPassword } from '../../shared/src/password'
import { persist } from './store'

/** Give `email` (or, with no email, the super admin) a new temporary password. Returns it. */
export async function setTemporaryPassword(email?: string): Promise<{ name: string; email: string; password: string } | null> {
  const target = tx((db) => {
    const s = email ? db.staff.find((x) => x.email.toLowerCase() === email.toLowerCase()) : db.staff.find((x) => x.role === 'SUPER_ADMIN')
    return s ? { id: s.id, name: s.name, email: s.email } : null
  })
  if (!target) return null
  const password = randomPassword()
  const hash = await hashPassword(password)
  tx((db) => {
    const s = db.staff.find((x) => x.id === target.id)!
    s.passwordHash = hash
    s.passwordStamp = now()
    s.mustChangePassword = true
    delete s.failedLogins
    delete s.lockedUntil
    audit(db, 'system', 'auth.password_set', 'staff', s.id, email ? 'reset from the server console' : 'first start')
  })
  await persist()
  return { ...target, password }
}

export function printPassword(t: { name: string; email: string; password: string }, why: string) {
  const lines = [why, '', `  Email:    ${t.email}  (${t.name})`, `  Password: ${t.password}`, '', 'Sign in at /admin/ and choose your own password. This is shown only once.']
  const width = Math.max(...lines.map((l) => l.length)) + 4
  console.log(`\n${'='.repeat(width)}\n${lines.map((l) => `  ${l}`).join('\n')}\n${'='.repeat(width)}\n`)
}

/** First start: no staff member has a password yet, so nobody could sign in. */
export async function ensureFirstPassword() {
  const anyPassword = tx((db) => db.staff.some((s) => s.passwordHash))
  if (anyPassword) return
  const t = await setTemporaryPassword()
  if (t) printPassword(t, 'No staff account has a password yet. Temporary super admin password:')
}
