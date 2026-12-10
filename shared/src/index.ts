export * from './types'
export * from './money'
export * from './search'
export * from './media'
export * from './card'
export { DEMO_PASSWORD, PASSWORD_MIN, passwordProblem, randomPassword } from './password'
export * from './data/catalog'
export * from './data/locations'
export { MOBILE_RE } from './customerApi'
export { can, handoverState, PERMISSIONS, slaState } from './adminApi'

import { adminApi as localAdminApi } from './adminApi'
import { customerApi as localCustomerApi } from './customerApi'
import { remoteApi } from './remote'

/**
 * With VITE_API_URL set (e.g. /api) the apps call the API server, which keeps the data in
 * Postgres. Without it (the GitHub Pages demo) the same logic runs in the browser.
 */
const API_URL: string | undefined = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_URL
export const usingServer = !!API_URL
export const customerApi: typeof localCustomerApi = API_URL ? remoteApi(API_URL, 'customer') : localCustomerApi
export const adminApi: typeof localAdminApi = API_URL ? remoteApi(API_URL, 'admin') : localAdminApi
export type { CustomerRow, DashboardData, DeliveryOutcome, SlaState } from './adminApi'
export {
  COD_LIMIT_PAISA,
  CUSTOMER_CANCELLABLE,
  HELD_STATUSES,
  MAX_DELIVERY_ATTEMPTS,
  RETURN_WINDOW_DAYS,
  TRANSITIONS,
} from './db'
