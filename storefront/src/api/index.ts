/**
 * Single seam between the storefront and the backend. It runs against the
 * shared in-browser mock until the NestJS API exists; replace `customerApi`
 * with an HTTP client exposing the same methods (money stays integer paisa on
 * the wire, order creation sends an Idempotency-Key header).
 */
import { customerApi } from '@hb/shared'

export const api = customerApi
export type Api = typeof customerApi
export { CUSTOMER_CANCELLABLE, MOBILE_RE } from '@hb/shared'

export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}
