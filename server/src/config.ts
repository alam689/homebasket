// Loads ../.env (git-ignored) before anything connects to Postgres. Imported first by index.ts.
import { existsSync } from 'node:fs'

const envFile = new URL('../../.env', import.meta.url)
if (existsSync(envFile)) process.loadEnvFile(envFile)

process.env.PGHOST ??= 'localhost'
process.env.PGPORT ??= '5432'
process.env.PGUSER ??= 'postgres'
process.env.PGDATABASE ??= 'homebasket'

export const PORT = Number(process.env.HB_API_PORT ?? 4000)
/** Listen on this machine only by default; in production a reverse proxy (nginx) sits in front. */
export const HOST = process.env.HB_API_HOST ?? '127.0.0.1'
