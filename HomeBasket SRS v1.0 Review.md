# HomeBasket SRS v1.0 Review

Dec 10, 2026 · @PremierCement

## Verdict

The SRS sets a sound technical direction but is not ready for sign-off. It reads as a solution proposal rather than a testable specification, and several sections contradict each other in ways that would produce real defects if built as written.

Keep these decisions unchanged:

- Modular monolith on NestJS, with PostgreSQL as the transactional store
- NUMERIC for all money columns
- Name, SKU and price snapshots on order lines
- Server-side payment verification with bKash, never trusting the success URL
- Refund and restock treated as separate decisions
- A payment-provider abstraction so new gateways need no order redesign

## Contradictions to resolve first

Eight conflicts need a decision before design or build continues.

1. **Five interfaces, but only three are designed.** The Operations Portal and Delivery App have no technology, are missing from the architecture diagram, and the repo has `delivery/` but no `operations/`. The Admin sidebar already covers inventory, packing and delivery.
   - Recommendation: make Operations a role-scoped section of the admin app, not a separate application.
2. **Stock is reserved at three different points.**
   - §4.6 reserves when the order is confirmed.
   - §6.3 reserves when the order is submitted.
   - The §6.1 diagram reserves after payment.
   - `stock_reservations.expires_at` implies a temporary hold.
   - Risk: a customer can pay by bKash for stock that is already gone.
   - Fix: create the order as *Awaiting Payment*, hold stock for about 15 minutes, then confirm or release. Use one conditional update (`UPDATE … SET reserved = reserved + :q WHERE on_hand - reserved - damaged >= :q`) or `SELECT … FOR UPDATE`; MikroORM pessimistic locks support this.
3. **The bKash flow creates the order after payment**, yet `payments.order_id` is a foreign key to orders, so the payment cannot exist first. No *Awaiting Payment* or *Payment Failed* status exists. *Pending/Failed* has no exit: no retry, no switch to COD, no automatic cancel.
4. **Partial fulfilment is a listed feature the design cannot support.**
   - No status for it
   - No fulfilled, cancelled or returned quantities on `order_items`
   - One shipment per order, with no `shipment_items`
   - Reservations held per order, not per order line
5. **§6.5 defines a return workflow with no return tables.** The transition *Delivery Failed → Returned* also conflates an undelivered parcel coming back (return to origin) with a customer returning goods.
6. **Price and cost each have more than one source of truth.** `variants.selling_price`, `price_lists` and `promotions` all set price. `variants.cost_price` and `stock_movements.unit_cost` both hold cost. No valuation method (weighted average or FIFO) is chosen, so COGS and the gross-profit report are undefined.
7. **Bangla and English are required, but the schema has no columns for them.** Products, categories, brands and notification templates need `_bn`/`_en` fields or translation tables.
8. **Finance scope does not match the design.** The SRS promises profit, operating expenses, supplier payments and revenue recognition, but defines no general ledger, payables or receivables.
   - Decide: post vouchers to an existing accounting system, or scope a GL module.
   - Define revenue timing: COD revenue on delivery; a bKash prepayment stays a liability until delivery.

## Database gaps

About 30 tables named in §5.2 or implied by the requirements are undefined, and the defined tables need column-level fixes.

### Missing tables

| Area | Tables to define |
| --- | --- |
| Pricing | price\_lists, promotions, coupons, coupon\_redemptions |
| Procurement | suppliers, purchase\_requisitions, purchase\_order\_items, goods\_receipt\_items, supplier\_invoices, supplier\_payments, purchase\_returns |
| Inventory | stock\_transfers, stock\_adjustments (headers for movements), inventory\_batches (lot, expiry, FEFO) |
| Delivery | courier\_providers, shipment\_items, cod\_settlements, settlement\_lines |
| Returns | return\_requests, return\_items (with inspection result) |
| Location | divisions, districts, upazilas, areas, delivery\_zone\_areas |
| Customer and app | wishlists, otp\_codes, refresh\_tokens, device\_tokens, notification\_templates, banners, cms\_pages, audit\_logs, settings |

### Column-level fixes

| Table | Fix |
| --- | --- |
| inventory\_balances | Add `UNIQUE(warehouse_id, product_variant_id)` and CHECK constraints. State whether damaged stock is included in on-hand. |
| customer\_addresses, delivery\_zones | Replace free-text division, district and area with foreign keys to the location master. |
| orders | Add `warehouse_id`, `delivery_zone_id`, `coupon_id`, a unique `idempotency_key`, `updated_at`, `cancel_reason` and a customer-mobile snapshot. Handle guest orders. |
| order\_items | Add a `unit_cost` snapshot for margin, plus fulfilled, cancelled and returned quantities. |
| payments, payment\_transactions, refunds | Add `UNIQUE(provider, provider_transaction_id)`. Store raw request and response as JSONB with secrets removed. Add `refund_method` to refunds. |
| All tables | Add `created_by` and `updated_by`. Constrain status columns with CHECK or lookup tables. Use partial unique indexes on slug and SKU under soft delete. Use UUIDv7 keys (PostgreSQL 18 has built-in `uuidv7()`). |

### API

- The example response sends money as JSON numbers (`2500.00`), which JavaScript parses as floats. Send money as strings or as whole paisa.
- Add webhook endpoints: `/webhooks/bkash` and `/webhooks/couriers/:provider`.
- Specify idempotency: an `Idempotency-Key` header plus the stored response for replays.

## Bangladesh-specific requirements

The SRS names Bangladesh as the market but omits the local rules and conditions that shape delivery, refunds, privacy and fraud.

- **Digital Commerce Operation Guidelines 2021** ([TBS](https://www.tbsnews.net/node/268159), [VDB Loi](https://vdb-loi.com/bd_publications/bangladesh-new-rules-for-e-commerce-marketplaces-need-to-register-deliver-within-5-or-10-days/), [TBS](https://www.tbsnews.net/node/283261)). These become functional requirements with deadline tracking and breach reports:
  - Delivery after payment within 5 days in the same city and 10 days to a different city.
  - Prepaid orders handed to the delivery service within 48 hours, with the customer notified by SMS, email or phone.
  - Any refund charge is borne by the company, not the customer.
  - Terms for sales, refund, exchange/return and delivery method and time published in Bengali.
- **Personal Data Protection Ordinance 2025** (Ordinance No. 61, in force 6 November 2025, amended in 2026; [Digital Policy Alert](https://digitalpolicyalert.org/event/38600-president-implemented-personal-data-protection-ordinance-2025-ordinance-no-61-of-2025), [CCIA](https://ccianet.org/wp-content/uploads/2026/04/CCIA-Views-on-Bangladeshs-Personal-Data-Protection-Ordinance.pdf)). The one-line Privacy NFR is not enough. Add consent records, data-subject request handling and retention periods, and reconsider collecting date of birth and gender. Counsel should confirm details.
- **VAT.** `tax_amount` exists but no VAT rules do. Decide whether prices are VAT-inclusive and whether a Mushak-6.3 invoice is required; confirm with the tax advisor.
- **COD fraud.** Add a verification call or OTP before *Confirmed*, a blacklist for customers who refuse deliveries, COD order limits, and an optional advance for the delivery charge.
- **Bangla search.** PostgreSQL full-text search has no Bangla dictionary. Use `pg_trgm` plus a synonym table so চাল, chal and rice all match.
- **Delivery app.** It must work offline on weak connections and capture proof of delivery by OTP or photo.

## Flow diagrams

All three flows stop at their failure branches; none shows how a failed payment, refused COD or failed delivery is resolved.

| Diagram | Gaps |
| --- | --- |
| Order placement (§6.1) | COD skips any verification step. The bKash failure path has no exit. Stock is reserved after payment, too late. |
| Payment (§6.2) | COD has no refused or failed-collection branch. bKash has no path for a callback that never arrives; the backend should query bKash after a timeout. No refund path. |
| Delivery (§6.4) | Skips *Dispatched* (courier pickup). *Reschedule/Return* has no exit: it needs a loop back to *Out for Delivery* with an attempt counter, and a return path of receive at warehouse, inspect, then restock or mark damaged. Courier COD is confirmed from the settlement file, not at the door. Partial acceptance at the door is not handled. |

## Document hygiene and SRS structure

The document still carries chat and export leftovers, and it lacks the sections that make an SRS testable and signable.

### Remove

- The ChatGPT preamble (the first five lines) and first-person "I recommend" wording
- Image-source captions (dribbble.com, thexyra.ai) and stray numbers ("15", "14")
- Raw LaTeX `\[ \]` around the available-stock formula
- Mermaid CSS dumped as text in §5.4, 6.1, 6.2 and 6.4; those diagrams are lost and need their Mermaid source or images embedded

### Add

- Purpose, scope and out-of-scope sections
- Glossary, stakeholders, assumptions and constraints
- Document control: revision history and sign-off
- Requirement IDs, MoSCoW priority and acceptance criteria for every module; only CUS-001 to CUS-010 have IDs today
- MVP phasing
- An order state machine listing each allowed transition and the role permitted to make it
- p95 latency targets in place of a flat 500 ms, plus RPO and RTO, environments and hosting
- Maker-checker approval for refunds, stock adjustments and price overrides, and warehouse-scoped access

## Next steps

- [ ] Decide the Operations Portal and Delivery App approach
- [ ] Fix one reservation point and add *Awaiting Payment* and *Payment Failed* statuses
- [ ] Choose the stock valuation method and the single source of price
- [ ] Decide accounting integration versus a GL module
- [ ] Define the missing tables and apply the column fixes
- [ ] Add Bangladesh compliance requirements and confirm with counsel and the tax advisor
- [ ] Redraw the three flows with their failure paths resolved
- [ ] Issue SRS v1.1 with IDs, priorities and acceptance criteria

## Sources

- [e-commerce companies must deliver products within 5 days — The Business Standard](https://www.tbsnews.net/node/268159)
- [Bangladesh: New Rules for E-Commerce Marketplaces — VDB Loi](https://vdb-loi.com/bd_publications/bangladesh-new-rules-for-e-commerce-marketplaces-need-to-register-deliver-within-5-or-10-days/)
- [Digital commerce: Disciplining the sector — The Business Standard](https://www.tbsnews.net/node/283261)
- [Personal Data Protection Ordinance 2025, No. 61 — Digital Policy Alert](https://digitalpolicyalert.org/event/38600-president-implemented-personal-data-protection-ordinance-2025-ordinance-no-61-of-2025)
- [CCIA Views on Bangladesh's Personal Data Protection Ordinance (April 2026)](https://ccianet.org/wp-content/uploads/2026/04/CCIA-Views-on-Bangladeshs-Personal-Data-Protection-Ordinance.pdf)
