import '../config'
import { Sequelize } from 'sequelize'

/**
 * One connection pool for the server. Connection settings come from .env (see config.ts);
 * PGSSLMODE (e.g. no-verify for a self-signed certificate) is applied by the pg driver itself.
 */
export const sequelize = new Sequelize(process.env.PGDATABASE!, process.env.PGUSER!, process.env.PGPASSWORD, {
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT),
  dialect: 'postgres',
  logging: process.env.HB_SQL_LOG === '1' ? console.log : false,
  pool: { max: Number(process.env.HB_DB_POOL ?? 10), min: 1, idle: 30_000, acquire: 30_000 },
  define: { underscored: true, timestamps: false, freezeTableName: true },
})
