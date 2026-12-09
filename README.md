# HomeBasket frontends

| Folder | What it is | Dev URL |
| --- | --- | --- |
| `storefront/` | Customer web store (React, Bangla/English) | http://localhost:5173 |
| `admin/` | Admin panel, including the Operations section for packing, dispatch and delivery | http://localhost:5173/admin/ |
| `shared/` | Types, catalog and location seed data, money and search helpers, and the in-browser mock API both apps use | — |

## Run

```bash
npm run install:all
npm run dev
```

The admin dev server listens on port 5180. The storefront dev server proxies `/admin` to it, so both apps share one origin and one mock database in `localStorage`. Orders placed in the store appear in admin, and admin actions show up in the customer's order page.

"Reset demo" in the storefront's top bar clears all data and reseeds a week of sample orders.

## Deploy (GitHub Pages)

Every push to `main` runs `.github/workflows/pages.yml`. It builds both apps with `BASE_PATH=/<repo>/` and publishes:

- storefront: `https://alam689.github.io/homebasket/`
- admin: `https://alam689.github.io/homebasket/admin/`

One-time setup: in the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.

GitHub Pages has no single-page-app fallback. `pages/404.html` stores the requested path and loads the right app, and each app's `index.html` restores the path, so deep links and refreshes work.

To build the Pages version locally, set `BASE_PATH` (in Git Bash, prefix with `MSYS_NO_PATHCONV=1` so the path is not rewritten), then run `npm run build`.

## The mock backend

The NestJS API does not exist yet. `shared/src/db.ts`, `customerApi.ts` and `adminApi.ts` stand in for it, and enforce the decisions from *HomeBasket SRS v1.0 Review*:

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

To connect the real API, replace `customerApi` and `adminApi` with HTTP clients exposing the same methods. Keep money as integer paisa on the wire.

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
