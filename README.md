# Homebusket frontends

| Folder | What it is | Dev URL |
| --- | --- | --- |
| `web/` | One React app: the customer store (Bangla/English) at `/`, and the admin panel, including the Operations section for packing, dispatch and delivery, at `/admin` (code in `web/src/admin/`) | http://localhost:5173 and http://localhost:5173/admin/ |
| `shared/` | Types, catalog and location seed data, money and search helpers, and the business logic (`customerApi`, `adminApi`) | — |
| `server/` | API server: Express and Sequelize on PostgreSQL | http://localhost:4000/api |

## Run

```bash
npm run install:all
cp .env.example .env    # then put your Postgres password in .env
npm run dev
```

With a `.env` file, `npm run dev` starts two servers:

- the API server on port 4000. On first start it creates the `homebasket` database and its tables, and loads the sample data.
- the web app on port 5173. It forwards `/api` to the API server.

The apps then keep all data in PostgreSQL. Every browser sees the same orders, stock and catalog.

Without a `.env` file, or with `npm run dev:mock`, there is no server: the data lives in each browser's `localStorage`, as on the GitHub Pages demo.

`.env` holds the database password and is git-ignored. Never commit it.

"Reset demo" in the storefront's top bar clears all data and reseeds a week of sample orders. With the API server this empties the Postgres tables too.

## Deploy (GitHub Pages)

Every push to `main` runs `.github/workflows/pages.yml`. It builds the web app with `BASE_PATH=/<repo>/` and publishes:

- store: `https://alam689.github.io/homebasket/`
- admin: `https://alam689.github.io/homebasket/admin/`

One-time setup: in the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.

GitHub Pages has no single-page-app fallback. `pages/404.html` stores the requested path and loads the app, and `index.html` restores the path, so deep links and refreshes work.

To build the Pages version locally, set `BASE_PATH` (in Git Bash, prefix with `MSYS_NO_PATHCONV=1` so the path is not rewritten), then run `npm run build`.

## The backend

The business rules live in `shared/src/rules.ts`, as pure functions on records (the order state machine, pricing, picks, deliveries, staff checks). Two backends use them:

- **The API server (`server/`): Express, Sequelize and PostgreSQL.** Each API method is `POST /api/customer/<method>` or `POST /api/admin/<method>`, with the arguments as a JSON array (`server/src/app.ts`). The methods are in `server/src/api/`; each change runs in one database transaction, and locks the order and stock rows it changes, so concurrent orders cannot oversell. Records have relational tables (`orders`, `order_lines`, `order_events`, `stock`, `products`, `variants`, `audit_log` ...; `server/src/db/models.ts`). The catalog is cached in memory and refreshed after each change to it. Sign-ins are random tokens in the `sessions` table.
- **The browser-only demo** (`shared/src/db.ts`, `customerApi.ts`, `adminApi.ts`), for GitHub Pages, keeps the whole store in `localStorage` (`shared/src/runtime.ts`).

The two must give the same answers. `server/src/api/handlers.ts` makes the compiler check that every demo method has a server method with the same arguments and result. `npm --prefix server run test:parity` runs a long shop scenario through both, against a scratch database on localhost (`homebasket_test`), and compares every answer.

**Upgrading from the previous server version.** It kept each record as JSON in `hb_*` tables. On first start, the new server copies that data into the new tables once (`server/src/db/importer.ts`). The `hb_*` tables are left as they were, and can be dropped once you no longer need them.

The apps choose with `VITE_API_URL` (`shared/src/index.ts`): set it (`npm run dev` sets `/api`) to use the server.

The server listens on `127.0.0.1` only. Before exposing it to a network, put it behind HTTPS.

The rules, from *HomeBasket SRS v1.0 Review*:

- One stock reservation point, at order creation, with a 15-minute hold. Available = on hand − reserved; damaged units are held apart.
- An explicit order state machine (`TRANSITIONS` in `rules.ts`).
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
- **With the API server:** the seed accounts have no passwords. On first start the server gives the super admin a one-time password and prints it to the console once. To set passwords from the terminal, run `npm --prefix server run staff-password -- <email> [password]`, or `-- --all 'hb1234#'` for every active account. Accounts set this way must choose their own password at their next sign-in.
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
