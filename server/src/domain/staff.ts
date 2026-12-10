/**
 * Staff accounts and the signed-in staff member. A session is "<staff id>|<password stamp>"
 * (shared/src/rules.ts): changing the password or disabling the account ends older sessions.
 */
import type { Transaction } from 'sequelize'
import { checkStaff, sessionStaffOf } from '../../../shared/src/rules'
import type { Permission, Staff, StaffRecord } from '../../../shared/src/types'
import { staffOut } from '../db/mappers'
import { StaffM } from '../db/models'
import type { Ctx } from '../api/context'

/**
 * Staff records by id, for the session check most admin calls start with. Kept briefly, since the
 * staff-password script (another process) can change them; this process drops it on every change.
 */
let cache: { at: number; byId: Map<string, StaffRecord> } | null = null
const TTL_MS = 5_000

export function staffChanged(t?: Transaction) {
  if (t) t.afterCommit(() => void (cache = null))
  else cache = null
}

export async function allStaff(t?: Transaction): Promise<StaffRecord[]> {
  const rows = await StaffM.findAll({ order: [['position', 'ASC']], raw: true, transaction: t })
  return rows.map(staffOut)
}

async function staffById(id: string): Promise<StaffRecord | undefined> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const list = await allStaff()
    cache = { at: Date.now(), byId: new Map(list.map((s) => [s.id, s])) }
  }
  return cache.byId.get(id)
}

/**
 * The signed-in staff member, if the session still counts. Read fresh from the table inside a
 * transaction or when asked (sign-in and password checks); otherwise from the short-lived cache.
 */
export async function sessionStaff(ctx: Ctx, t?: Transaction, fresh = !!t): Promise<StaffRecord | undefined> {
  const value = ctx.subject('admin')
  if (!value) return undefined
  const id = value.split('|')[0]
  const s = fresh ? await StaffM.findByPk(id, { raw: true, transaction: t }).then((r) => (r ? staffOut(r) : undefined)) : await staffById(id)
  return sessionStaffOf(value, () => s)
}

export async function requireStaff(ctx: Ctx, perm?: Permission, t?: Transaction): Promise<Staff & StaffRecord> {
  return checkStaff(await sessionStaff(ctx, t), perm)
}
