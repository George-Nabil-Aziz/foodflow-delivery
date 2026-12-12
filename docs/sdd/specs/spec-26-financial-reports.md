# Spec 26 — Financial Reports

**Status:** Approved · **Owner:** Operations / Finance · **Covers:** FR-26.1 – FR-26.9

## Objective

FoodFlow moves money for three parties — customers, restaurants and drivers —
and until now nobody could say, for a month, what each restaurant was owed,
what each driver earned, or how much the platform collected in commission and
tax. Admins now get a financial report for any period, restaurants their own
statement, both exportable to CSV, and every figure provably adds up to the
orders it came from.

## Scope

**In scope**
- `GET /api/admin/reports/finance` for a period grouped by day, week or month: platform totals, a series, a row per restaurant, a row per driver, refunds and wallet figures.
- `GET /api/admin/reports/finance/export?section=restaurants|drivers|series|orders` (CSV).
- `GET /api/restaurant/statement` and `/statement/export` (CSV): the restaurant's own totals, series and order lines.
- Configurable commission rate and driver pay rule.
- Admin "Finance" page; restaurant "Statement" page.

**Out of scope** — paying anyone (payouts, bank transfers, invoices), VAT
filings, multi-currency, adjustments to past periods, and caching or
materialised report tables.

## Actors

| Actor | Can |
|-------|-----|
| **ADMIN** | Read the platform report for any period; export each section as CSV |
| **RESTAURANT** | Read and export its own statement |
| **CUSTOMER**, **DRIVER** | None |

## Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-26.1 | A period is `from`–`to` (calendar days, platform time zone, at most 366 days) grouped by `day`, `week` or `month` |
| FR-26.2 | An order counts in the period in which it was DELIVERED; cancelled orders are counted separately and add no sales |
| FR-26.3 | Per restaurant: orders, gross food sales, restaurant-funded promotions, platform-funded discount codes, commission base, commission and net payable |
| FR-26.4 | Per driver: deliveries, delivery fees and earnings |
| FR-26.5 | Platform totals: orders, GMV, gross food sales, both kinds of discount, commission, net payable, delivery fees, driver earnings, tax collected, wallet used, cancelled orders, card refunds, complaint refunds and goodwill credits to wallets in the period, and wallet credit outstanding today. The page shows wallet used ("Paid from wallets"), and the series and order-line CSVs carry it as a column (owner's decision, December 2026) |
| FR-26.6 | A series row per day, week or month with the same columns, named `YYYY-MM-DD`, `YYYY-Www` (ISO week, Monday start) or `YYYY-MM` so a week or month is not read as one day |
| FR-26.7 | The admin exports restaurants, drivers, series or every order line as CSV; each order line names its restaurant and when it was delivered (`YYYY-MM-DD HH:mm` in the platform time zone, as in the statement CSV). Every CSV export takes `lang=en|ar` (default `en`) and names its columns in that language; the page sends the reader's language, and figures and names are unchanged |
| FR-26.8 | A restaurant reads its own statement — totals, series and each order's gross, promotion, commission and net payable — and exports the order lines as CSV |
| FR-26.9 | Every report states the settings it used (commission rate, driver pay rule, time zone, currency) |

## Business Rules

| ID | Rule | Enforcement |
|----|------|-------------|
| BR-FR1 | **Snapshots only.** Every figure comes from the order's stored columns (`subtotal`, `discount_amount`, `delivery_fee`, `tax_amount`, `total_amount`, `wallet_amount`) and its `order_promotions` / `order_discounts` rows — never from live menu prices | `reports.repository.deliveredOrders` |
| BR-FR2 | **Per order, then summed.** Commission is rounded half-up per order and every total is the sum of order lines, so a restaurant's statement, its row in the report and the platform totals reconcile exactly | `orderLine`, `sumLines`, `buildReport` |
| BR-FR3 | An order belongs to the calendar day (platform time zone) on which it was delivered | the period window on `delivered_at` |
| BR-FR4 | **Who funds a discount.** A restaurant's promotion is the restaurant's: it comes off before commission. A discount code is the platform's: the restaurant is paid as if there were none | `orderLine` |
| BR-FR5 | `commission = round(commissionBase × PLATFORM_COMMISSION_RATE)` with `commissionBase = subtotal − restaurant promotion`; `netPayable = commissionBase − commission` | `orderLine` |
| BR-FR6 | CSV is RFC 4180 (quoted fields, CRLF), UTF-8 with a byte-order mark for Arabic names, and any text a spreadsheet would run as a formula is prefixed with `'` | `toCsv`, `sendCsv` |
| BR-FR7 | A restaurant sees only its own orders; the restaurant comes from the token | routes, `restaurantStatement` |

### Assumption A-FR1 — driver earnings are the delivery fee

`DRIVER_PAY_MODE=DELIVERY_FEE` (the default) pays a driver each delivered
order's stored delivery fee; `PER_DELIVERY` pays `DRIVER_PER_DELIVERY_RATE`
(15.00) a delivery instead. The fee is what the customer paid for delivery,
which keeps the platform neutral on delivery; the flat rate is there for a
business that decides otherwise.

### Assumption A-FR2 — GMV

GMV is what customers paid for delivered orders: `total_amount` (food after
discounts, plus delivery fee and tax), including the part paid from a wallet.

### Assumption A-FR3 — refunds are reported by when they happened

Card refunds count in the period of `refunded_at`, wallet refunds in the
period of the ledger entry, independent of when the order was delivered. Net
payable is not reduced by a later complaint refund: complaint refunds are
platform goodwill (spec-25 A-CP3).

### Assumption A-FR4 — tax is collected, not earned

Tax is reported as collected on delivered orders, on the food after discounts
(A-03); it is not part of commission or net payable.

### Assumption A-FR5 — reading across modules

Like the admin statistics, the report reads orders, payments and the wallet
ledger with aggregation SQL; it is a read model and writes nothing.

## Data Requirements

No migration. Reads `orders`, `order_promotions`, `order_discounts`,
`payments`, `wallet_entries`, `wallets`, `users`. Configuration:
`PLATFORM_COMMISSION_RATE` (0.15), `DRIVER_PAY_MODE` (`DELIVERY_FEE`),
`DRIVER_PER_DELIVERY_RATE` (15.00).

## API Requirements

| Method | Route | Auth | Purpose |
|--------|-------|------|---------|
| GET | `/api/admin/reports/finance` | A | `?from&to&groupBy` → `{ period, settings, totals, series, restaurants, drivers }` |
| GET | `/api/admin/reports/finance/export` | A | `…&section=restaurants\|drivers\|series\|orders` → `text/csv` attachment |
| GET | `/api/restaurant/statement` | R +own | `?from&to&groupBy` → `{ period, settings, totals, series, orders }` |
| GET | `/api/restaurant/statement/export` | R +own | Order lines as `text/csv` |

## Frontend Requirements

- Admin `FinanceReportView` (route `admin-finance`, nav "Finance"): period picker, totals, restaurants, drivers, series, CSV buttons.
- Restaurant `StatementView` (route `restaurant-statement`, nav "Statement").
- `PeriodPicker`, `saveBlob`/`monthToDate` helpers; Arabic in `i18n/ar/finance.js`.

## Backend Requirements

- `modules/reports`: `financeRules.js` (pure: `orderLine`, `sumLines`, `buildReport`, `toCsv`), repository, service, schemas, controller, index; mounted by the admin and restaurant routers.
- `wallet.walletOutstanding`.

## Validation

`from`, `to` as `YYYY-MM-DD` real dates, `to ≥ from`, at most 366 days apart;
`groupBy` `day|week|month`; `section` from the list.

## Authorization

Admin routes are `ADMIN` only; statement routes are `RESTAURANT` with the
restaurant resolved from the token (approved restaurants).

## Testing Requirements

Unit (`financeRules.test.js`) — commission, promotions before commission,
codes outside the restaurant's figures, half-up rounding, the driver pay
rules, summing, reconciliation of restaurants/series/drivers with the totals,
CSV quoting and formula defusing.

Integration (`financeReports.test.js`) — three orders priced by the real
checkout (plain, promotion, code) plus a cancelled and an out-of-period order:
totals equal the database sums; discounts split by funder and adding up to
`discount_amount`; restaurants, series and drivers adding up to the totals;
exact restaurant figures and `net + commission + promotions = gross`; refunds
and wallet figures; an empty period; monthly grouping; CSV exports; the
statement matching the restaurant's row and its own orders only; access and
validation.

Frontend (`finance.test.js`) — the admin page, the CSV download, the
statement in Arabic, the default period.

## Edge Cases

| Case | Expected |
|------|----------|
| Order delivered at 23:30 Cairo on the last day of the period | In the period (Cairo days) |
| Restaurant deleted since | Still reported, by its snapshot name |
| Order with no driver recorded | Counted for the restaurant; no driver earning |
| Period with nothing delivered | Zero totals, empty tables |

## Related Stories

[Story 26 — Financial Reports](../stories/story-26-financial-reports.md).

## Dependencies

**Depends on:** [spec-07](spec-07-order-placement-lifecycle.md), [spec-11](spec-11-card-payments.md), [spec-12](spec-12-discount-codes.md), [spec-22](spec-22-restaurant-promotions.md), [spec-24](spec-24-wallet-loyalty.md), [spec-25](spec-25-complaints.md).
**Depended on by:** none.
