# Story 22 — Restaurant Promotions

**Phase:** 10 · **Depends on:** story-05, story-06, story-12, story-17 · **Blocks:** story-26

## Goal

Let restaurant owners run their own offers, applied automatically and priced
exactly like discount codes, without ever giving a customer both.

## User Story

> As a **restaurant owner**
> I want to offer 10% off, or a free item with another
> So that I can bring customers in on a quiet day without asking FoodFlow.
>
> As a **customer**
> I want offers to apply by themselves
> So that I do not need to find or type a code.
>
> As an **admin**
> I want to switch off a promotion that is wrong
> So that a mistake does not run all weekend.

## Scope

**In:** promotions and order snapshots; owner CRUD and switch; admin list and
audited switch-off; automatic pricing in the cart and `insertOrder`; the
better of promotion and code; the order, cart, restaurant page and analytics;
Arabic.

**Out:** stacking; platform-funded promotions; free delivery; per-customer
limits; time-of-day windows.

## Actors

**RESTAURANT** manages; **CUSTOMER** benefits; **ADMIN** oversees.

## Preconditions

Story-05/06 (cart, checkout), story-12 (codes), story-17 (analytics).

## Functional Requirements

Implements spec-22: FR-22.1 – FR-22.11.

## Business Rules

BR-PR1 – BR-PR10 and assumptions A-PR1 – A-PR3 from
[spec-22](../specs/spec-22-restaurant-promotions.md#business-rules).

## Acceptance Criteria

```gherkin
Given I own a restaurant
When I create "Ten off" at 10% with no targets
Then my customers' carts of 134.00 show "Promotion: Ten off" -13.40
And checkout totals 120.60 + 16.88 tax + 12.00 fee = 149.48, with the promotion snapshotted

Given "2 for 1 grill" (buy 1 get 1) and two grills in the cart
Then one grill is free

Given a promotion only on the soup
Then only the soup's line counts

Given a promotion that has not started, has ended, or is switched off
Then it is not applied

Given the customer applied SAVE10 (13.40) and my promotion gives 20.00
Then the order gets 20.00 off, SAVE10 is not redeemed, and the cart says the code was not used

Given my promotion gives 5.00 and SAVE10 gives 13.40
Then the order gets SAVE10

Given both give 13.40
Then the promotion is used

Given I edit the promotion after an order
Then the order still shows the old name and amount

Given another restaurant's owner
Then my promotion is 404 to them

Given an admin switches my promotion off with a reason
Then it is audited, no cart gets it, and I receive 409 PROMOTION_DISABLED_BY_ADMIN when I try to switch it on

Given delivered orders with promotions
Then my analytics show promotionDiscount and promotionOrders
```

## API Impact

New `/api/restaurant/promotions…` and `/api/admin/promotions…`; cart
`promotion` and `discount.outranked`; order `promotion`; restaurant page
`promotions`; analytics fields; `409 PROMOTION_DISABLED_BY_ADMIN`.

## Database Impact

Migrations `019_promotions`, `020_order_promotions`.

## Frontend Impact

Owner promotions list and form; admin promotions list; discount line labels;
outranked-code note; restaurant page banner; `i18n/ar/promotions.js`.

## Backend Impact

`modules/promotions`; `orders.bestPromotionFor`; cart view; `insertOrder`;
admin service; analytics; public restaurant page.

## Validation

Per kind (see the spec); targets on the owner's own menu.

## Error Cases

`422 VALIDATION_ERROR`, `404`, `403`, `409 PROMOTION_DISABLED_BY_ADMIN`.

## Security Considerations

The server prices everything; the restaurant comes from the token; targets are
checked against the owner's menu; admin actions are audited.

## Related Specs

- [spec-22](../specs/spec-22-restaurant-promotions.md) (primary), [spec-12](../specs/spec-12-discount-codes.md), [spec-17](../specs/spec-17-restaurant-analytics.md).

## Dependencies

**Depends on:** story-05, story-06, story-12, story-17. **Must happen before:** story-26.

## Testing Requirements

- Unit: `backend/tests/unit/promotionPricing.test.js`.
- Integration: `backend/tests/integration/promotions.test.js`.
- Frontend: `frontend/tests/component/promotions.test.js`; i18n 0 missing.
- The router audit stays green.
