import type { Transaction } from 'sequelize'
import type { MovementType } from '../../../shared/src/types'
import { AuditM, MovementM } from './models'
import { sequelize } from './sequelize'

/** One sequence numbers every new record, as the in-browser demo does with db.seq. */
export const SEQUENCE = 'hb_seq'

export async function nextSeq(t?: Transaction): Promise<number> {
  const [rows] = await sequelize.query(`select nextval('${SEQUENCE}')::int as n`, { transaction: t })
  return (rows as { n: number }[])[0].n
}

/** A new id such as "apr-1052", and its number for ordering. */
export async function nextId(prefix: string, t?: Transaction): Promise<{ id: string; seq: number }> {
  const seq = await nextSeq(t)
  return { id: `${prefix}-${seq}`, seq }
}

export async function audit(t: Transaction, by: string, action: string, entity: string, entityId: string, detail?: string) {
  const { id, seq } = await nextId('au', t)
  await AuditM.create({ id, seq, at: new Date(), by, action, entity, entityId, detail: detail ?? null }, { transaction: t })
}

export async function move(t: Transaction, variantId: string, type: MovementType, qty: number, by: string, ref?: string, unitCostPaisa?: number) {
  const { id, seq } = await nextId('mv', t)
  await MovementM.create({ id, seq, at: new Date(), variantId, type, qty, by, ref: ref ?? null, unitCostPaisa: unitCostPaisa ?? null }, { transaction: t })
}
