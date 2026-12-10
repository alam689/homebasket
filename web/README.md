# Homebusket web app

The Homebusket store and admin panel in one app, built with React 19, React Router, TypeScript, Vite and Tailwind CSS v4.

- `src/App.tsx` is the router: `/admin/*` is the admin panel (`src/admin/`), every other path is the store (`src/StoreApp.tsx`).
- The admin panel loads on demand, so shoppers do not download it.
- Both share `src/index.css`. Admin's root element has the `hb-admin` class, which makes buttons, inputs and cards more compact.

The NestJS API is not built yet. The app runs against the in-browser mock backend in `../shared/src/` (see the root README), persisted in `localStorage`. The mock enforces the rules agreed in *HomeBasket SRS v1.0 Review*, so the UI is built against the intended behaviour.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check and production build
```

From the repository root, `npm run dev` also starts the API server when `.env` exists. Use the "Reset demo" link in the top bar to clear all demo data.

## SRS review decisions applied

| Review item | Where |
| --- | --- |
| Money as integer paisa, never floats | `src/types.ts`, `src/lib/money.ts` |
| One reservation point: order created as *Awaiting Payment*, stock held 15 minutes, then confirmed or released | `createOrder`, `sweepExpiredHolds` (shared/src/db.ts) |
| *Payment Failed* with retry, switch to COD, or cancel | `OrderDetail.tsx`, `bkashCreate`, `switchToCod` |
| bKash success decided by a server-side query, not the callback URL | `bkashGatewaySubmit` and `bkashVerify` |
| `Idempotency-Key` replay on order creation | `placeOrder`, `Checkout.tsx` |
| Name, SKU and price snapshots on order lines | `OrderLine` |
| COD fraud controls: OTP before *Confirmed*, ৳10,000 COD limit, refusal blacklist | `verifyCod`, `codAllowed` |
| Legal deadlines: 5 days same city, 10 days other city; prepaid handover within 48 h | `confirm()` |
| Delivery reattempts, then return to origin; returns kept separate | admin `recordDelivery`, `returnToOrigin`; customer `createReturn` |
| Bangla and English throughout, with Bengali policy pages | `src/lib/i18n.tsx`, `Policy.tsx` |
| Location master: division, district, upazila, area, delivery zone | `src/data/locations.ts`, `AddressForm.tsx` |
| Bangla search: trigram similarity plus a synonym table (চাল, chal and rice all match) | `src/lib/search.ts` |
| Privacy: consent records, data export, deletion request | `Account.tsx` |

## Connecting the real API

All calls go through `src/api/index.ts`. Replace `customerApi` with an HTTP client that exposes the same methods. Keep money as integer paisa on the wire and send `Idempotency-Key` on order creation.

Order progress is driven from the admin panel at `/admin/`.

## Demo data

- Login: any valid Bangladeshi mobile number (`01[3-9]XXXXXXXX`). The OTP is shown on screen.
- `01700000000` is on the COD blacklist.
- Coupons: `WELCOME10` (10% off, up to ৳100, minimum ৳500) and `FREEDEL` (free delivery, minimum ৳1,000).
- Padma Hilsa has 3 units in stock and Himsagar Mango is out of stock, for testing stock limits.
