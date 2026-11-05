# Story 24 — Wallet & Loyalty Points

**Phase:** 10 · **Depends on:** story-06, story-07, story-10, story-11 · **Blocks:** story-25, story-26

## Goal

Give every customer a wallet support can credit and checkout can spend, and
reward delivered orders with points that turn into wallet credit — with a
ledger that cannot be quietly changed.

## User Story

> As a **customer**
> I want credit I was given to pay for my next order, and points for ordering often
> So that a bad experience is made good and loyalty pays.
>
> As **support**
> I want to credit a customer's wallet with a recorded reason
> So that goodwill is quick and accountable.

## Scope

**In:** wallets, the two append-only ledgers; wallet payment at checkout;
return on cancellation; points on delivery and redemption; admin view and
credit; the Wallet page and checkout UI; driver's amount due; Arabic.

**Out:** withdrawals, top-ups, transfers, expiry, tiers.

## Actors

**CUSTOMER**, **ADMIN**, **SYSTEM**; **DRIVER** sees the amount due.

## Preconditions

Story-06/07 (orders), story-10 (admin, audit), story-11 (card payments).

## Functional Requirements

Implements spec-24: FR-24.1 – FR-24.12.

## Business Rules

BR-WL1 – BR-WL7, BR-LP1 – BR-LP4 and assumptions A-WL1 – A-WL4 from
[spec-24](../specs/spec-24-wallet-loyalty.md#business-rules).

## Acceptance Criteria

```gherkin
Given I am an admin
When I credit a customer 50.00 with a reason
Then their balance is 50.00, the ledger has the entry, and the audit log has WALLET_CREDITED

When I credit 0, a negative amount, more than 5000 or without a reason
Then I receive 422 and nothing is written

Given a balance of 50.00 and an order of 144.24
When I pay 40.00 from the wallet
Then the order shows walletAmount 40.00 and amountDue 104.24, and my balance is 10.00

When I pay by card with 50.00 from the wallet
Then the card is charged 94.24

When the wallet covers the whole total
Then a cash order has nothing to collect and a card order is refused

When I ask for more than my balance or more than the total
Then I receive 422 and nothing is written

When the order is cancelled
Then the wallet part comes back once

When an order of 116.00 food is delivered
Then I earn 11 points

Given 250 points
When I redeem 200
Then I have 50 points and 20.00 more in my wallet
When I redeem 150 or 300
Then I receive 422

Then nobody can edit or delete a ledger entry, and no balance goes below zero
```

## API Impact

`/api/wallet…`; `/api/admin/users/:id/wallet…`; `walletAmount` on checkout;
`walletAmount`/`amountDue` on orders; `amountDue` for drivers; two 422 codes.

## Database Impact

Migrations `023_wallets`, `024_loyalty_points`, `025_order_wallet_amount`.

## Frontend Impact

`WalletView`, checkout wallet section, order page lines, driver collect line,
`CustomerWalletDialog`, `i18n/ar/wallet.js`.

## Backend Impact

`modules/wallet`; orders checkout, insert, transition; delivery detail; admin
service and routes.

## Validation

`walletAmount` money ≥ 0; `points` positive integer; admin `amount` 0.01–5000,
`reason` 5–300.

## Error Cases

`422 WALLET_INSUFFICIENT_BALANCE`, `422 WALLET_EXCEEDS_TOTAL`,
`422 UNPROCESSABLE` (card with nothing to pay), `422 VALIDATION_ERROR`,
`404`, `403`.

## Security Considerations

Own wallet only; the ledger is append-only in the database itself; balances
cannot go negative; admin credits are audited with a reason.

## Related Specs

- [spec-24](../specs/spec-24-wallet-loyalty.md) (primary), [spec-11](../specs/spec-11-card-payments.md), [spec-25](../specs/spec-25-complaints.md).

## Dependencies

**Depends on:** story-06, story-07, story-10, story-11. **Must happen before:** story-25, story-26.

## Testing Requirements

- Unit: `backend/tests/unit/walletRules.test.js`.
- Integration: `backend/tests/integration/wallet.test.js`.
- Frontend: `frontend/tests/component/wallet.test.js`; i18n 0 missing.
- The router audit stays green.
