# Spec 21 — Reorder

**Status:** Approved · **Owner:** Cart / Ordering · **Covers:** FR-21.1 – FR-21.8

## Objective

Most food orders repeat. Rebuilding last Friday's order item by item — with
its size, extras and "no onions" — is tedious and error-prone. "Order again"
puts a past order back in the cart in one step, at today's prices, and says
plainly what could not come back and why.

## Scope

**In scope**
- `POST /api/orders/:id/reorder` (`?replace=true`) on the customer's own delivered or cancelled order.
- Rebuilding lines with the same items, quantities, options and notes, in one transaction, at live prices.
- A report of lines not re-added (with reasons), price changes, and a restaurant that is not orderable or does not reach the customer's address.
- The existing restaurant-switch conflict when the cart holds another restaurant's items.
- `order_item_options.option_id` (migration 018), so a renamed option is still found.
- "Order again" on the customer's order history and order page; the report on the cart page.

**Out of scope** — reordering an order still in progress, picking a
replacement for a missing option, scheduled repeats, and re-applying the
discount code the old order used.

## Actors

| Actor | Can |
|-------|-----|
| **CUSTOMER** | Order again from their own delivered or cancelled orders |
| **RESTAURANT**, **DRIVER**, **ADMIN** | Nothing (`403` on the route) |

## Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-21.1 | `POST /api/orders/:id/reorder` adds the order's lines to the customer's active cart, each with its quantity, chosen options and note, and returns `{ cart, notAdded, priceChanges, restaurant }` |
| FR-21.2 | Prices are the live menu's; a line whose unit price differs from what the order paid is listed in `priceChanges` (`before`, `now`) |
| FR-21.3 | Options are matched to live options by the id stored on the order line, else by group and option name (orders placed before migration 018) |
| FR-21.4 | A line is not added, and is listed in `notAdded` with a reason, when its item is deleted (`ITEM_REMOVED`) or unavailable (`ITEM_UNAVAILABLE`), an option no longer exists (`OPTION_REMOVED`) or is switched off (`OPTION_UNAVAILABLE`), or the item's option groups changed so the old choice no longer fits (`OPTIONS_CHANGED`) |
| FR-21.5 | If the cart holds another restaurant's items the request is refused with `409 CART_RESTAURANT_MISMATCH` (same details as add-to-cart); `?replace=true` clears that cart and its discount code first |
| FR-21.6 | `restaurant` reports `isOrderable`/`unavailableReason` and, for the order's address (else the default address), `deliversToAddress`, `distanceKm`, `radiusKm`; the cart is rebuilt regardless |
| FR-21.7 | When no line can be added: `422 NOTHING_TO_REORDER` with each line's reason, and the cart is left exactly as it was |
| FR-21.8 | "Order again" appears on delivered and cancelled orders in the history and on the order page; it opens the switch dialog on a conflict, then the cart page, which shows the report until dismissed |

## Business Rules

| ID | Rule | Enforcement |
|----|------|-------------|
| BR-RO1 | The rebuild is one transaction: the cart is either rebuilt with every addable line or not touched at all | `orders.reorder` → `cart.reorderInto` in one `withTransaction` |
| BR-RO2 | Live prices only; the old order's prices are never copied into the cart | `menu.unitPriceWith(item.price, chosen)` |
| BR-RO3 | **Report, never drop silently.** A line whose options cannot be matched exactly is reported, not added without them: "the pizza without the size you chose" is not the same order | `planLine` |
| BR-RO4 | A closed restaurant or an out-of-zone address is reported, not refused: the customer may wait for opening time or choose another address; checkout still enforces both (BR-R3, BR-DZ3) | `reorderInto` |
| BR-RO5 | Only DELIVERED or CANCELLED orders can be reordered | `409 ORDER_NOT_REORDERABLE` |
| BR-RO6 | Lines of the same restaurant already in the cart stay; identical lines merge (BR-IO6), capped at 20 per line (BR-C5) | `upsertLine` |
| BR-RO7 | A deleted restaurant has no menu: `422 RESTAURANT_UNAVAILABLE`, nothing written | `reorderInto` |

### Assumption A-RO1 — the discount code is not re-applied

A code was redeemed for the old order and may be single-use or expired. The
customer can enter it again on the cart.

### Assumption A-RO2 — merge rather than replace for the same restaurant

The roadmap said the cart is "rebuilt". When it already holds items from the
same restaurant, those are kept and the order's lines are added: wiping what
the customer just chose would be the silent loss BR-C3 forbids.

### Assumption A-RO3 — which address the zone is checked against

The order's own address if the customer still has it, else their default. The
cart holds no address (spec-18 A-DZ2), so this is information only.

## Data Requirements

```sql
ALTER TABLE order_item_options
  ADD COLUMN option_id uuid NULL REFERENCES item_options(id) ON DELETE SET NULL;
```

Migration `018_order_item_option_ids.js`. `insertOrder` writes it for every new
order. Options are soft-deleted, so the id normally survives; older rows are
null and matched by name.

## API Requirements

| Method | Route | Auth | Purpose |
|--------|-------|------|---------|
| POST | `/api/orders/:id/reorder` | C +own | `?replace=true` optional |

```jsonc
{ "cart": { /* GET /api/cart shape */ },
  "notAdded": [{ "name": "Mixed Grill", "quantity": 2, "reason": "OPTION_UNAVAILABLE",
                 "detail": "\"Cheese\" (Extras) is currently unavailable." }],
  "priceChanges": [{ "name": "Lentil Soup", "before": "18.00", "now": "20.00" }],
  "restaurant": { "id": "…", "name": "Olive Grill", "isOrderable": true, "unavailableReason": null,
                  "deliversToAddress": true, "distanceKm": 0.6, "radiusKm": 8 } }
```

Errors: `404` (not the customer's order), `409 ORDER_NOT_REORDERABLE`,
`409 CART_RESTAURANT_MISMATCH`, `422 NOTHING_TO_REORDER`,
`422 RESTAURANT_UNAVAILABLE`.

## Frontend Requirements

- `OrderAgainButton.vue` (with `SwitchRestaurantDialog`), on `MyOrdersView` (outside the card link) and `OrderDetailView`.
- `cart.store.reorder()` and `reorderReport`; `ReorderReport.vue` on `CartView`.
- Arabic in `i18n/ar/reorder.js`.

## Backend Requirements

- `cart/reorderPlan.js` (pure): `matchOptions`, `planLine`, `REORDER_REASONS`.
- `cart.reorderInto` (exported); `orders.reorder`, route, controller, `reorderQuery`.
- `insertOrder` writes `order_item_options.option_id`.
- Codes `ORDER_NOT_REORDERABLE` (409), `NOTHING_TO_REORDER` (422).

## Authorization

Customer-only router; the order is read with the ownership predicate, so another
customer's order is `404` and nothing is written to anyone's cart.

## Testing Requirements

Unit (`reorderPlan.test.js`) — id match after rename, name fallback, both names
required, each failure reason, a plain item.

Integration (`reorder.test.js`) — same items/quantities/options/notes; live
prices and the change report; rename by id; name fallback; cancelled orders;
option ids written on new orders; each `notAdded` reason; nothing addable (422,
cart unchanged); closed restaurant and out-of-zone reported; deleted
restaurant refused; mismatch then replace; merge with the same restaurant; an
active order refused; another customer 404; another role 403.

Frontend (`reorder.test.js`) — success to the cart, the conflict dialog then
replace, the report's contents, dismissal and Arabic.

## Edge Cases

| Case | Expected |
|------|----------|
| Item hard-deleted (`food_item_id` null) | `ITEM_REMOVED` |
| Quantity 15 reordered onto a line of 10 | Capped at 20 |
| Every item unavailable | `422 NOTHING_TO_REORDER`, cart untouched |
| Restaurant suspended | Rebuilt, `isOrderable: false`, `canCheckout: false` |

## Related Stories

[Story 21 — Reorder](../stories/story-21-reorder.md).

## Dependencies

**Depends on:** [spec-06](spec-06-cart-management.md), [spec-07](spec-07-order-placement-lifecycle.md), [spec-15](spec-15-item-options.md), [spec-18](spec-18-delivery-zones.md).
**Depended on by:** none.
