# Story 26 — Financial Reports

**Phase:** 11 · **Depends on:** story-11, story-12, story-22, story-24, story-25 · **Blocks:** nothing

## Goal

Tell admins and restaurants, for any period, exactly where the money went —
food sales, discounts and who paid for them, commission, what each restaurant
is owed and each driver earned — from the orders' own figures, and prove that
the numbers add up.

## User Story

> As an **admin**
> I want a monthly report of sales, commission, payables and driver earnings
> So that I can pay restaurants and drivers the right amounts.
>
> As a **restaurant owner**
> I want my own statement, order by order
> So that I can check what FoodFlow owes me.

## Scope

**In:** the platform report (totals, series, restaurants, drivers, refunds,
wallet), CSV exports, the restaurant statement and its CSV, configurable
commission and driver pay; the two pages; Arabic.

**Out:** payouts, invoices, VAT filings, multi-currency, caching.

## Actors

**ADMIN**, **RESTAURANT** (own statement).

## Preconditions

Story-11 (payments, refunds), story-12 (codes), story-22 (promotions),
story-24 (wallet), story-25 (complaint refunds).

## Functional Requirements

Implements spec-26: FR-26.1 – FR-26.9.

## Business Rules

BR-FR1 – BR-FR7 and assumptions A-FR1 – A-FR5 from
[spec-26](../specs/spec-26-financial-reports.md#business-rules).

## Acceptance Criteria

```gherkin
Given three orders delivered today: 116.00 plain, 76.00 with the restaurant's 10% promotion,
  and 116.00 at another restaurant with FoodFlow's 10% code
And one cancelled order and one delivered three months ago
When I read today's report
Then it counts 3 orders and 1 cancelled
And GMV, food sales, delivery fees and tax equal the sums of those three orders
And promotions are 7.60 (restaurant-funded) and codes 11.60 (platform-funded)
And the first restaurant has 192.00 gross, 184.40 commission base, 27.66 commission and 156.74 payable
And the second has 116.00 gross, 17.40 commission and 98.60 payable
And restaurants, series and drivers each add up to the totals

Given a card refund and a goodwill credit today
Then they appear in the totals, with the wallet credit outstanding

When I export the restaurants
Then I get a CSV with a header and one row per restaurant

Given I own the first restaurant
When I read my statement
Then it shows my two orders and matches my row in FoodFlow's report

When I ask for a backwards period, more than a year, a bad date or an unknown grouping
Then I receive 422
```

## API Impact

New `/api/admin/reports/finance`, `/export`, `/api/restaurant/statement`,
`/export`.

## Database Impact

None.

## Frontend Impact

`FinanceReportView`, `StatementView`, `PeriodPicker`, download helpers,
`i18n/ar/finance.js`.

## Backend Impact

`modules/reports`; admin and restaurant routes; finance configuration.

## Validation

Dates, period length, grouping and section (see the spec).

## Error Cases

`422 VALIDATION_ERROR`; `403` for the wrong role.

## Security Considerations

Read-only; restaurant from the token; CSV formula injection defused.

## Related Specs

- [spec-26](../specs/spec-26-financial-reports.md) (primary), [spec-22](../specs/spec-22-restaurant-promotions.md), [spec-24](../specs/spec-24-wallet-loyalty.md).

## Dependencies

**Depends on:** story-11, story-12, story-22, story-24, story-25.

## Testing Requirements

- Unit: `backend/tests/unit/financeRules.test.js`.
- Integration: `backend/tests/integration/financeReports.test.js` (reconciliation).
- Frontend: `frontend/tests/component/finance.test.js`; i18n 0 missing.
- The router audit stays green.
