# Spec 24 — Wallet & Loyalty Points

**Status:** Approved · **Owner:** Payments / Customers · **Covers:** FR-24.1 – FR-24.12

## Objective

Goodwill was impossible to give: support could only refund a card, and only for
a whole cancelled order. Regular customers had no reason to come back. Each
customer now has an EGP wallet — credited by support and by complaint refunds,
spent at checkout for part or all of an order — and earns loyalty points on
delivered orders that turn into wallet credit.

## Scope

**In scope**
- `wallets` (balance, points), `wallet_entries` and `loyalty_entries`, both append-only ledgers (migrations 023, 024); `orders.wallet_amount` (migration 025).
- Paying part or all of an order from the wallet at checkout; the card or the driver takes the rest.
- Returning the wallet part when an order is cancelled.
- Earning points on DELIVERED; redeeming points for wallet credit.
- Admin view of a customer's wallet and an audited goodwill credit.
- The customer Wallet page; wallet use at checkout; amounts due on order pages and for the driver.
- A credit function for complaint refunds (used by spec-25).

**Out of scope** — withdrawing wallet money to a bank or card, top-ups by
card, transfers between customers, point expiry, tiers, and points on the
delivery fee or tax.

## Actors

| Actor | Can |
|-------|-----|
| **CUSTOMER** | See their balance, points and history; use the wallet at checkout; redeem points |
| **ADMIN** | View any customer's wallet; grant a credit with a reason (audited) |
| **SYSTEM** | Return the wallet part on cancellation; award points on delivery |
| **DRIVER** | Sees what is left to collect |
| **RESTAURANT** | None |

## Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-24.1 | Each customer has a wallet balance in EGP, created empty on first use |
| FR-24.2 | Every movement is a `wallet_entries` row (`ADMIN_CREDIT`, `COMPLAINT_REFUND`, `ORDER_PAYMENT`, `ORDER_RETURN`, `POINTS_REDEMPTION`) with the balance it left; the wallet's balance is updated in the same transaction |
| FR-24.3 | `POST /api/orders` accepts `walletAmount`; it is taken from the wallet in the checkout transaction and stored as `orders.wallet_amount` |
| FR-24.4 | More than the balance is `422 WALLET_INSUFFICIENT_BALANCE`; more than the order total is `422 WALLET_EXCEEDS_TOTAL`; nothing is written either way |
| FR-24.5 | A card is charged `total − wallet`; a card order fully covered by the wallet is refused (the zero-total rule); a cash order fully covered has nothing to collect |
| FR-24.6 | Cancelling an order returns its wallet part (`ORDER_RETURN`) in the cancellation transaction, once; a card part is refunded to the card as before |
| FR-24.7 | `GET /api/wallet` returns `{ balance, points, redeemablePoints, rates }`; `GET /api/wallet/entries` and `/points` page the two histories; customers only, their own |
| FR-24.8 | `GET /api/admin/users/:id/wallet` shows a customer's wallet and latest entries; `POST /api/admin/users/:id/wallet/credits` `{ amount, reason }` credits it, audited `WALLET_CREDITED` |
| FR-24.9 | A DELIVERED order earns `floor((subtotal − discount) / LOYALTY_EGP_PER_POINT)` points (default 1 per 10 EGP), once |
| FR-24.10 | `POST /api/wallet/redeem { points }` turns a multiple of `LOYALTY_REDEEM_POINTS` (100) into `LOYALTY_REDEEM_VALUE` (10.00 EGP) per step of credit |
| FR-24.11 | Order payloads carry `walletAmount` and `amountDue` (total − wallet, what the card or the driver takes); the driver's delivery carries `amountDue` as the cash to collect: `0.00` for a card order, which reaches a driver only once paid. The customer page shows "Left to pay" only while it is still owed |
| FR-24.12 | `creditComplaintRefund` is exported for spec-25 |

## Business Rules

| ID | Rule | Enforcement |
|----|------|-------------|
| BR-WL1 | **The ledger is the truth and cannot change.** Entries are append-only (a trigger refuses UPDATE and DELETE); the wallet balance and the ledger are written together under a row lock on the wallet | `post`, `trg_wallet_entries_append_only`, `lockWallet` |
| BR-WL2 | A balance never goes below zero | `chk_wallets_balance`, `chk_wallet_entries_balance`, `post` |
| BR-WL3 | Money is NUMERIC strings through the `money` helpers; amounts are signed (credit +, debit −) | `walletRules`, `money` |
| BR-WL4 | The wallet pays at most its balance and at most the order total; it is refused, not trimmed, when it asks for more | `walletPortionProblem`, `insertOrder` |
| BR-WL5 | Cancellation returns the wallet part, at most once per order (unique `(order_id, kind)` for `ORDER_PAYMENT` / `ORDER_RETURN`) | `returnForOrder` |
| BR-WL6 | The zero-total card rule holds on what is left to pay | `checkout` |
| BR-WL7 | Card refunds still go to the card; only admin credits, complaint refunds, cancellations and redemptions reach the wallet | design |
| BR-LP1 | Points are on the food the customer paid for: subtotal minus discounts and promotions, whole pounds only, not the fee or tax | `pointsForOrder` |
| BR-LP2 | An order earns once (partial unique index on `EARNED`), and only when DELIVERED | `earnForOrder`, `uq_loyalty_entries_earned` |
| BR-LP3 | Redemption is in whole steps, within the points held; both ledgers are written in one transaction | `redemptionProblem`, `redeemPoints` |
| BR-LP4 | Both rates are configuration (`LOYALTY_EGP_PER_POINT`, `LOYALTY_REDEEM_POINTS`, `LOYALTY_REDEEM_VALUE`) | config |

### Assumption A-WL1 — a fully wallet-paid order is "cash on delivery"

No new payment method was added: an order the wallet covers entirely is a
cash order with `amountDue = 0.00`, and the driver is told there is nothing to
collect. A card cannot be used for it (BR-WL6): checkout switches to cash on
delivery and locks the card option while the wallet covers the whole order.

### Assumption A-WL2 — points are not taken back

A cancelled order never earned points (they come at DELIVERED); a delivered
order whose complaint is refunded (spec-25) keeps its points. Confirmed (owner's decision, December 2026).

### Decision D-WL4 — the driver's lists show the order total (owner's decision, December 2026)

The driver's dashboard, offers and history show `totalAmount`; only the
active delivery shows `amountDue`, the cash to collect. Kept as is.

### Assumption A-WL3 — admin credits are capped at 5,000 EGP each

A guard against a typo; larger goodwill is several credits, each audited.

### Assumption A-WL4 — no points on admin placement differences

Admin-placed orders earn points like any other when delivered; they cannot use
the wallet (the admin form has no wallet field).

## Data Requirements

- Migration `023_wallets.js`: `wallets (user_id PK, balance ≥ 0)`, `wallet_entries` (kind check, `amount <> 0`, `balance_after ≥ 0`, indexes, unique `(order_id, kind)` for order payments and returns, append-only trigger).
- Migration `024_loyalty_points.js`: `wallets.points ≥ 0`; `loyalty_entries` (kind `EARNED`/`REDEEMED`, unique `order_id` for `EARNED`, append-only trigger).
- Migration `025_order_wallet_amount.js`: `orders.wallet_amount` with `chk_orders_wallet (0 ≤ wallet_amount ≤ total_amount)`; `chk_orders_totals` is unchanged.

## API Requirements

| Method | Route | Auth | Purpose |
|--------|-------|------|---------|
| GET | `/api/wallet` | C | Balance, points, redeemable points, rates |
| GET | `/api/wallet/entries` | C | Wallet history (paginated) |
| GET | `/api/wallet/points` | C | Points history (paginated) |
| POST | `/api/wallet/redeem` | C | `{ points }` |
| GET | `/api/admin/users/:id/wallet` | A | A customer's wallet |
| POST | `/api/admin/users/:id/wallet/credits` | A | `{ amount (0.01–5000), reason (5–300) }`, audited |
| POST | `/api/orders` | C | `walletAmount`; 422 `WALLET_INSUFFICIENT_BALANCE` / `WALLET_EXCEEDS_TOTAL` |

## Frontend Requirements

- `WalletView` (route `wallet`, nav "Wallet").
- Checkout: "Use my wallet" with an amount, what is left to pay, the full-cover note.
- Customer order page: "Paid from your wallet" and "Left to pay"; driver page: what to collect.
- Admin customers list: "Wallet" opens `CustomerWalletDialog` with an audited credit form.
- Arabic in `i18n/ar/wallet.js`.

## Backend Requirements

- `modules/wallet`: `walletRules.js` (pure), repository, service, schemas, controller, routes, index.
- `orders`: `walletAmount` in checkout and `insertOrder`; return on cancellation and points on delivery in `transitionInTransaction`; DTO fields.
- `delivery.getDelivery` `amountDue`; `admin.service` wallet view and credit.
- Codes `WALLET_INSUFFICIENT_BALANCE`, `WALLET_EXCEEDS_TOTAL` (422).

## Authorization

Customer routes read the caller's own wallet only (no user id in the route).
Admin routes are `ADMIN` only and refuse a non-customer user with `404`.

## Testing Requirements

Unit (`walletRules.test.js`) — points rounding and rates, redemption rules,
credit for points, the wallet portion rules.

Integration (`wallet.test.js`) — admin credit (balance, ledger, audit), invalid
credits, non-customers 404, non-admins 403; the wallet page and isolation;
partial and full wallet payment; card charged the rest; card refused at full
cover; over balance and over total refused with nothing written; return on
cancel exactly once; driver amount due; points on delivery and not on
cancellation; redemption and its refusals; the append-only ledger and the
non-negative balance.

Frontend (`wallet.test.js`) — the Wallet page, redemption, Arabic; the admin
dialog's reasoned credit.

## Edge Cases

| Case | Expected |
|------|----------|
| Two checkouts spend the same balance at once | The wallet row lock serialises them; the second sees the new balance and may be refused |
| Order cancelled after a card refund failed | The wallet part is still returned; the card refund is retried as before |
| A user without a wallet row | Read as zero; the row is created on first movement |

## Related Stories

[Story 24 — Wallet & Loyalty Points](../stories/story-24-wallet-loyalty.md).

## Dependencies

**Depends on:** [spec-07](spec-07-order-placement-lifecycle.md), [spec-10](spec-10-platform-administration-reporting.md), [spec-11](spec-11-card-payments.md).
**Depended on by:** [spec-25](spec-25-complaints.md) (refund to wallet), [spec-26](spec-26-financial-reports.md) (wallet totals).
