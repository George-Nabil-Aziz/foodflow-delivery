# Story 21 — Reorder

**Phase:** 9 · **Depends on:** story-05, story-06, story-15, story-18 · **Blocks:** nothing

## Goal

Let a customer repeat a past order in one tap, at today's prices, and tell them
exactly what could not be repeated.

## User Story

> As a **customer**
> I want to order the same thing again
> So that I do not rebuild my usual order item by item.

## Scope

**In:** `POST /api/orders/:id/reorder`; matching options by id or name;
reporting lines not re-added, price changes, a closed restaurant and the zone;
the switch-restaurant flow; `order_item_options.option_id`; the button and the
cart-page report; Arabic.

**Out:** active orders; substitutes; discount codes; scheduled repeats.

## Actors

**CUSTOMER** only.

## Preconditions

Story-05/06 (cart, orders), story-15 (options), story-18 (zones).

## Functional Requirements

Implements spec-21: FR-21.1 – FR-21.8.

## Business Rules

BR-RO1 – BR-RO7 and assumptions A-RO1 – A-RO3 from
[spec-21](../specs/spec-21-reorder.md#business-rules).

## Acceptance Criteria

```gherkin
Given a delivered order of 2 x Mixed Grill (Large, Cheese, "no onions") and 1 x Lentil Soup
When I order again
Then my cart holds the same lines, options and note at today's prices

Given the grill's price changed since
Then the cart uses the new price and the response lists the change

Given the "Large" option was renamed "Big"
Then it is still chosen (by id); for an order from before ids were stored, it is matched by name

Given the soup is unavailable, or deleted
Then the grill is added and the soup is reported with its reason

Given "Cheese" is switched off, or deleted, or the grill gained a required group
Then the grill is reported (OPTION_UNAVAILABLE / OPTION_REMOVED / OPTIONS_CHANGED), not added without it

Given nothing in the order can be added
Then I receive 422 NOTHING_TO_REORDER and my cart is unchanged

Given the restaurant is closed or my address is outside its zone
Then the cart is rebuilt and the response says so

Given my cart holds another restaurant's items
Then I receive 409 CART_RESTAURANT_MISMATCH and my cart is unchanged
When I confirm with replace=true
Then the other items are gone and the order is in the cart

Given the order is still being prepared
Then I receive 409 ORDER_NOT_REORDERABLE

Given another customer's order
Then I receive 404
```

## API Impact

New `POST /api/orders/:id/reorder`; errors `ORDER_NOT_REORDERABLE`,
`NOTHING_TO_REORDER`.

## Database Impact

Migration `018_order_item_option_ids`: `order_item_options.option_id` (nullable
FK, `ON DELETE SET NULL`).

## Frontend Impact

`OrderAgainButton`, `ReorderReport`, `cart.store.reorder`; `MyOrdersView`,
`OrderDetailView`, `CartView`; `i18n/ar/reorder.js`.

## Backend Impact

`cart/reorderPlan.js`, `cart.reorderInto`, `orders.reorder`; `insertOrder`
writes option ids.

## Validation

`:id` a UUID; `replace` `true|false`.

## Error Cases

`404`, `409 ORDER_NOT_REORDERABLE`, `409 CART_RESTAURANT_MISMATCH`,
`422 NOTHING_TO_REORDER`, `422 RESTAURANT_UNAVAILABLE`.

## Security Considerations

Ownership in the query; prices from the live menu only; the cart is resolved
from the token.

## Related Specs

- [spec-21](../specs/spec-21-reorder.md) (primary), [spec-06](../specs/spec-06-cart-management.md), [spec-15](../specs/spec-15-item-options.md).

## Dependencies

**Depends on:** story-05, story-06, story-15, story-18.

## Testing Requirements

- Unit: `backend/tests/unit/reorderPlan.test.js`.
- Integration: `backend/tests/integration/reorder.test.js`.
- Frontend: `frontend/tests/component/reorder.test.js`; i18n 0 missing.
