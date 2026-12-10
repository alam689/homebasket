import type { Ctx } from './context'

/**
 * Server handlers for an API object of the in-browser demo: same method names, arguments and
 * results, with the request context first. The compiler checks the two stay in step.
 */
export type Handlers<T> = {
  [K in keyof T]: T[K] extends (...a: infer A) => Promise<infer R> ? (ctx: Ctx, ...a: A) => Promise<R> : never
}

/** An error the HTTP layer answers with a specific status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}
