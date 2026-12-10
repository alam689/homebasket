# Homebusket frontends

| Folder | What it is | Dev URL |
| --- | --- | --- |
| `storefront/` | Customer web store (React, Bangla/English) | http://localhost:5173 |
| `admin/` | Admin panel, including the Operations section for packing, dispatch and delivery | http://localhost:5173/admin/ |
| `shared/` | Types, catalog and location seed data, money and search helpers, and the business logic (`customerApi`, `adminApi`) | — |
| `server/` | API server: runs the shared business logic against PostgreSQL | http://localhost:4000/api |

## Run

```bash
npm run install:all
cp .env.example .env    # then put your Postgres password in .env
npm run dev
```

With a `.env` file, `npm run dev` starts three servers:

- the API server on port 4000. On first start it creates the `homebasket` database and its tables, and loads the sample data.
- the storefront on port 5173. It forwards `/admin` to the admin app and `/api` to the API server.
- the admin app on port 5180.

The apps then keep all data in PostgreSQL. Every browser sees the same orders, stock and catalog.

Without a `.env` file, or with `npm run dev:mock`, there is no server: the data lives in each browser's `localStorage`, as on the GitHub Pages demo.

`.env` holds the database password and is git-ignored. Never commit it.

"Reset demo" in the storefront's top bar clears all data and reseeds a week of sample orders. With the API server this empties the Postgres tables too.

## Deploy (GitHub Pages)

Every push to `main` runs `.github/workflows/pages.yml`. It builds both apps with `BASE_PATH=/<repo>/` and publishes:

- storefront: `https://alam689.github.io/homebasket/`
- admin: `https://alam689.github.io/homebasket/admin/`

One-time setup: in the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.

GitHub Pages has no single-page-app fallback. `pages/404.html` stores the requested path and loads the right app, and each app's `index.html` restores the path, so deep links and refreshes work.

To build the Pages version locally, set `BASE_PATH` (in Git Bash, prefix with `MSYS_NO_PATHCONV=1` so the path is not rewritten), then run `npm run build`.

## The backend

`shared/src/db.ts`, `customerApi.ts` and `adminApi.ts` hold the business rules. The same code runs in two places:

- **On the API server (`server/`), with PostgreSQL.** Each API method is `POST /api/customer/<method>` or `POST /api/admin/<method>`, with the arguments as a JSON array. The server keeps a working copy in memory, handles one call at a time, and after each call writes only the changed rows to Postgres in one transaction. Each collection has its own table (`hb_orders`, `hb_products`, `hb_stock`, `hb_audit` ...): the record is in a `data` JSONB column, with generated columns such as `status`, `total_paisa` and `on_hand` for SQL queries. Sign-ins are random tokens stored in `hb_sessions`.
- **In the browser**, for the GitHub Pages demo, with `localStorage` (`shared/src/runtime.ts`).

The apps choose with `VITE_API_URL` (`shared/src/index.ts`): set it (`npm run dev` sets `/api`) to use the server.

The server listens on `127.0.0.1` only. Before exposing it to a network, put it behind HTTPS.

The rules, from *HomeBasket SRS v1.0 Review*:

- One stock reservation point, at order creation, with a 15-minute hold. Available = on hand − reserved; damaged units are held apart.
- An explicit order state machine (`TRANSITIONS` in `db.ts`).
- Operations is a role-scoped section of the admin app, not a separate application.
- Maker-checker approval for refunds, stock adjustments and price changes. The requester cannot approve.
- Weighted-average cost on goods receipt.
- Short picks at packing cancel the missing units, and partial acceptance at the door is supported.
- Return to origin is kept separate from customer returns. Refund and restock are separate decisions.
- Courier COD counts as collected only when the settlement file matches.
- Two refused COD deliveries block COD for that customer.
- Delivery deadlines (5 days same city, 10 days elsewhere) and the 48-hour prepaid handover are tracked and reported.
- Every staff action is written to an audit log.

Money is integer paisa everywhere, including on the wire.

## Staff sign-in

Staff sign in with email and password. Passwords are stored as salted PBKDF2-SHA256 hashes (600,000 iterations) and never leave the API.

- Five wrong passwords in a row lock the account for 15 minutes.
- Unknown emails and wrong passwords get the same answer.
- Changing a password signs that account out on its other devices.
- **Staff accounts** (super admin) creates accounts, edits name, email and role, and disables people who leave. Accounts are disabled, never deleted, so the audit log keeps their name. Disabling ends their sessions. Nobody can change their own role or disable themselves, and one active super admin always remains.
- New accounts, forgotten passwords and locked accounts get a temporary password from the same page. The person must choose their own password when they sign in.
- **With the API server:** the seed accounts have no passwords. On first start the server gives the super admin a one-time password and prints it to the console once. To set passwords from the terminal, stop the server and run `npm --prefix server run staff-password -- <email> [password]`, or `-- --all 'hb1234#'` for every active account. Accounts set this way must choose their own password at their next sign-in.
- **Browser-only demo (GitHub Pages):** every account uses the password `hb1234#`, shown on the sign-in page.

## Demo staff accounts (admin)

| Name | Role | Can |
| --- | --- | --- |
| Farhana Akter | Super admin | Everything |
| Rahim Uddin | Manager | Orders, catalog, returns, customers, approvals, reports, audit |
| Karim Hossain | Warehouse | Packing, returned goods, stock receipt and adjustment requests |
| Sumon Das | Dispatch | Courier handover, delivery outcomes, return to origin |
| Nusrat Jahan | Finance | Refunds, COD settlement, approvals |
| Tania Rahman | Support | COD verification, cancellations, returns, customers |

Sign-in is a staff picker for the demo. Production needs real authentication (SSO or password + 2FA) and warehouse-scoped access checks on the server.
