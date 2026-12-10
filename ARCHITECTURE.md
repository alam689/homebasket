# HomeBasket: development architecture

## Project layout

```
HomeBasket/
├─ web/       React app: storefront at /, admin panel at /admin (loaded lazily)
├─ shared/    Types, business rules, in-browser demo backend, API client
├─ server/    API server: Express + Sequelize on PostgreSQL
├─ pages/     404.html redirect for GitHub Pages
├─ scripts/   Product photo and placeholder generators
└─ dev.mjs    `npm run dev`: starts web and API together
```

## Frontend (`web/`)

- One React app with React Router. `App.tsx` routes `admin/*` to `AdminApp` and everything else to `StoreApp`.
- `AdminApp` is a separate chunk (about 135 kB), loaded only when someone opens `/admin`, so store visitors never download it.
- The admin panel's denser look comes from CSS variables overridden under the `.hb-admin` class (`web/src/index.css`).
- Shared code is imported as `@hb/shared`.

## Shared code (`shared/src`)

| File | Role |
|---|---|
| `types.ts` | Record shapes: Order, Product, Staff, ... |
| `rules.ts` | Pure business rules: order state machine, pricing, picking, delivery outcomes, staff checks, delivery deadlines |
| `db.ts`, `customerApi.ts`, `adminApi.ts` | In-browser demo backend, stored in `localStorage` |
| `remote.ts` | API client: each method call becomes `POST /api/<scope>/<method>` |
| `password.ts` | PBKDF2-SHA256 password hashing (600,000 iterations) |

The app chooses its backend with `VITE_API_URL`:

- **Set** (`npm run dev` sets `/api`): the app calls the API server.
- **Not set** (GitHub Pages, `npm run dev:mock`): the app runs the in-browser demo backend.

## Backend (`server/src`)

```
HTTP ─► app.ts (Express 5)
          POST /api/customer/:method   body: JSON array of arguments
          POST /api/admin/:method      answer: { result } or { error: { code, message } }
          GET  /api/health
        │
        ├─ api/context.ts   per-request context: sign-in tokens, transactions, new tokens
        ├─ api/customer.ts  store methods (30)
        ├─ api/admin.ts     back-office methods (about 50)
        ├─ api/handlers.ts  type that keeps server methods in step with the demo API
        ├─ domain/          orders: load, lock, save; stock holds; price quotes
        │                   catalog: in-memory cache, refreshed after changes
        │                   staff: sessions, 5-second cache
        └─ db/              models.ts: Sequelize tables
                            mappers.ts: table rows to API records and back
                            ids.ts: ids from the hb_seq sequence, audit log, stock movements
                            importer.ts: one-time copy from the old hb_* tables
                            setup.ts: create database and tables, first fill
              │
              ▼
        PostgreSQL (homebasket)
```

How the server works:

- **Reads** run outside transactions, with independent queries in parallel.
- **Writes** run in one transaction per call. They lock the order and stock rows they change (`FOR UPDATE`). Stock rows are locked in a fixed order, so two calls never deadlock. Concurrent orders cannot oversell.
- **Expired stock holds** are cancelled by a timer every 10 seconds, and also whenever an order is loaded for a change.
- **Sign-in** uses random tokens stored in the `sessions` table. Requests send them in the `X-Customer-Token` and `X-Admin-Token` headers.
- **Parity:** the compiler checks that every demo method has a server method with the same arguments and result. `test/parity.ts` runs a shop scenario through both and compares every answer.

## Database tables

| Area | Tables |
|---|---|
| Catalog | `categories`, `brands`, `slides`, `products`, `variants`, `stock`, `stock_movements` |
| Customers | `customers`, `addresses`, `consents`, `cod_blocks`, `deletion_requests` |
| Orders | `orders`, `order_lines`, `order_events`, `order_notes`, `payments`, `otps` |
| Returns and money | `returns`, `return_items`, `refunds`, `approvals`, `cod_settlements`, `audit_log` |
| Access | `staff`, `sessions` |
| Previous version | `hb_*` tables, kept unchanged after the one-time copy |

## Tools

### Frontend (`web/`)

| Tool | Version | Use |
|---|---|---|
| React + React DOM | 19.3 | UI |
| React Router (`react-router-dom`) | 7.18 | Routing, admin under `/admin` |
| Vite | 8.4 | Dev server and build |
| `@vitejs/plugin-react` | 6.3 | React support for Vite |
| Tailwind CSS (+ `@tailwindcss/vite`) | 4.3 | Styling |
| TypeScript | 7.0 | Type checking |
| oxlint | 1.94 | Linting |

### Backend (`server/`)

| Tool | Version | Use |
|---|---|---|
| Node.js | 24.22 | Runtime |
| Express | 5.3 | HTTP routes |
| Sequelize | 6.37 | Models and transactions |
| `pg` | 8.23 | PostgreSQL driver |
| PostgreSQL | — | Database |
| tsx | 4.23 | Runs TypeScript directly; reloads on change in `watch` mode |
| TypeScript | 5.9 | Type checking (`tsc --noEmit`) |
| WebCrypto (built into Node) | — | PBKDF2 password hashing |

### Other

| Tool | Version | Use |
|---|---|---|
| npm | 11.19 | Packages and scripts |
| GitHub Actions | — | Builds `web/` and deploys it to GitHub Pages |

The frontend uses TypeScript 7.0 and the server uses 5.9.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Web app on port 5173 (forwards `/api`) and API server on port 4000; both reload on change |
| `npm run dev:mock` | Web app only, with the in-browser demo backend |
| `npm run build` | Production build of `web/` |
| `npm --prefix server run test:parity` | Compares the demo backend and the server on a scratch database on localhost (`homebasket_test`) |
| `npm --prefix server run staff-password -- <email> [password]` | Gives a staff account a temporary password |
| `npm --prefix server run typecheck` | Type-checks the server |

## Configuration (`.env`, not committed)

| Setting | Meaning |
|---|---|
| `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` | PostgreSQL connection |
| `PGSSLMODE=no-verify` | Encrypted connection; the server's certificate is self-signed, so it is not verified |
| `HB_API_PORT` | API port (default 4000) |
| `HB_API_HOST` | API address (default `127.0.0.1`) |
| `HB_ALLOW_DEMO_RESET=1` | Allows "Reset demo" on the server, which empties all tables |
| `HB_SEED_DEMO_PASSWORDS=1` | A new database's sample staff get the demo password `hb1234#` |
| `HB_SQL_LOG=1` | Logs every SQL query |
| `HB_DB_POOL` | Maximum database connections (default 10) |

## Deployment

- Every push to `main` runs `.github/workflows/pages.yml`. It builds `web/` with `BASE_PATH=/homebasket/` and publishes it to GitHub Pages.
- GitHub Pages hosts only the in-browser demo. In the demo, every staff account uses the password `hb1234#`.
- The API server is not deployed yet: it runs locally and listens on `127.0.0.1`. To host it, put it behind HTTPS.
