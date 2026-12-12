# Spec 22 — Restaurant Promotions

**Status:** Approved · **Owner:** Restaurants / Pricing · **Covers:** FR-22.1 – FR-22.11

## Objective

Discount codes (spec-12) are the platform's: an admin creates them and the
customer must type one. Restaurants had no way to run an offer of their own.
Owners now create promotions on their own menu — a percentage or amount off,
optionally on chosen items or categories, or "buy X get Y free" on one item —
and the platform applies them automatically, through the same pricing path as
codes, never stacking with a code.

## Scope

**In scope**
- `promotions` (migration 019) and `order_promotions` (migration 020).
- Owner CRUD at `/api/restaurant/promotions` with an active switch; admin list and permanent deactivation at `/api/admin/promotions`, audited.
- Automatic pricing in the cart and in `insertOrder` (checkout and admin placement), choosing the better of the best promotion and the entered code.
- The promotion on the order (snapshot), in the cart/checkout/order views, on the public restaurant page, and in restaurant analytics.

**Out of scope** — stacking several promotions, promotions funded by the
platform, free delivery, per-customer limits on promotions, happy-hour
(time-of-day) windows, and a code that only unlocks a promotion.

## Actors

| Actor | Can |
|-------|-----|
| **RESTAURANT** | Create, edit, switch on/off and read its own promotions (approved restaurants) |
| **CUSTOMER** | Sees live promotions on the restaurant page; gets them applied automatically |
| **ADMIN** | Lists every promotion; switches any off for good with a reason (audited) |
| **DRIVER** | None |

## Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-22.1 | An owner creates a promotion: `name`, optional `description`, `kind` (`PERCENT`, `FIXED`, `BUY_X_GET_Y`), `value`, optional `maxDiscountAmount` (percent only), `minSubtotal`, optional `foodItemIds`/`categoryIds`, or `buyItemId`/`buyQuantity`/`freeQuantity` for buy X get Y, optional `startsAt`/`endsAt`, and `isActive` |
| FR-22.2 | An owner lists, reads, edits and switches their own promotions on and off; each shows its state and how often it was used and what it gave away |
| FR-22.3 | Targets must be the owner's own live items and categories |
| FR-22.4 | The cart applies the best live promotion of its restaurant automatically and returns it as `promotion: { id, name, kind, amount }` |
| FR-22.5 | `insertOrder` applies the same rule authoritatively, for checkout and admin placement |
| FR-22.6 | Promotion and code: the order gets whichever takes more off, never both; on a tie the promotion. A code that loses stays on the cart (`discount.outranked: true`, `amount: "0.00"`) and is not redeemed |
| FR-22.7 | The order keeps an `order_promotions` snapshot (name, kind, amount, `funded_by = RESTAURANT`); its amount is `orders.discount_amount` |
| FR-22.8 | Customer, restaurant and admin order views show `promotion: { name, amount }`; the cart, checkout and order pages label the line "Promotion: {name}" |
| FR-22.9 | `GET /api/restaurants/:id` lists live promotions (`promotions[]`) |
| FR-22.10 | Restaurant analytics report `promotionDiscount` and `promotionOrders` for delivered orders in the period; `revenue` stays after every discount |
| FR-22.11 | An admin lists promotions (filter by state, restaurant, search) and switches one off with a reason; the owner cannot switch it back on (`409 PROMOTION_DISABLED_BY_ADMIN`) |

## Business Rules

| ID | Rule | Enforcement |
|----|------|-------------|
| BR-PR1 | Amounts: PERCENT = half-up percentage of the eligible subtotal, capped; FIXED = min(value, eligible); BUY_X_GET_Y = of the item's units, floor(n/(X+Y))·Y free, cheapest first | `promotionAmount` |
| BR-PR2 | A promotion is live when active, not disabled by an admin, and `starts_at ≤ now < ends_at` | `isLive` |
| BR-PR3 | Among live promotions the largest amount wins; ties go to the older one. Every amount is clamped to the subtotal | `bestPromotion` |
| BR-PR4 | **Never both.** The customer gets the better of the best promotion and the code; on a tie the promotion, and the code stays unused for another order | `chooseDiscount` in the cart and `insertOrder` |
| BR-PR5 | The restaurant minimum is judged on the pre-discount subtotal, as with codes (BR-DC5) | `insertOrder` |
| BR-PR6 | Tax is on the discounted subtotal (A-03): a promotion is priced through `computeTotals` as a fixed discount | `computeTotals` |
| BR-PR7 | The order keeps its own snapshot; editing or switching off a promotion never changes a placed order | `order_promotions` |
| BR-PR8 | Targets are checked against the owner's own menu; another restaurant's id is refused like an unknown one | `assertTargets` |
| BR-PR9 | An admin's deactivation is final for the owner; it is audited (`PROMOTION_DEACTIVATED`), and its reason is kept on the promotion (`disabled_reason`, migration 027) and shown to the owner on the list and the edit form (owner's decision, December 2026) | `disabled_by_admin`, `adminDeactivate` |
| BR-PR10 | Usage counts only orders that were not cancelled | `USAGE_JOIN` |

### Assumption A-PR1 — who funds a discount

A restaurant's promotion is funded by the restaurant (`funded_by = RESTAURANT`).
Discount codes are created by admins and are taken as **platform-funded**,
including codes limited to one restaurant. The financial reports (spec-26) use
this split.

### Assumption A-PR2 — tie goes to the promotion

On equal amounts the customer is no worse off either way; using the promotion
keeps the code (which may be single-use) for another order.

### Assumption A-PR3 — no delete

A promotion is switched off, not deleted, so its history and its link from
past orders stay readable.

## Data Requirements

Migration `019_promotions.js`: `promotions` (`kind`, `value`,
`max_discount_amount`, `min_subtotal`, `food_item_ids uuid[]`,
`category_ids uuid[]`, `buy_item_id`, `buy_quantity`, `free_quantity`,
`starts_at`, `ends_at`, `is_active`, `disabled_by_admin`) with checks per kind
and `idx_promotions_restaurant (restaurant_id, is_active)`.

Migration `020_order_promotions.js`: `order_promotions` (`order_id` unique,
`promotion_id` `ON DELETE SET NULL`, `name_snapshot`, `kind`, `amount > 0`,
`funded_by`). `chk_orders_totals` is unchanged: the amount is in
`discount_amount`.

## API Requirements

| Method | Route | Auth | Purpose |
|--------|-------|------|---------|
| GET | `/api/restaurant/promotions` | R +own | Paginated list with state and stats |
| POST | `/api/restaurant/promotions` | R +own | Create |
| GET | `/api/restaurant/promotions/:id` | R +own | Read |
| PUT | `/api/restaurant/promotions/:id` | R +own | Replace |
| PATCH | `/api/restaurant/promotions/:id/active` | R +own | `{ isActive }`; 409 `PROMOTION_DISABLED_BY_ADMIN` |
| GET | `/api/admin/promotions` | A | `?state&restaurantId&q` |
| POST | `/api/admin/promotions/:id/deactivate` | A | `{ reason }`, audited |

Changed: `GET /api/cart` (`promotion`, `discount.outranked`), order payloads
(`promotion`), `GET /api/restaurants/:id` (`promotions`), `GET
/api/restaurant/analytics` (`promotionDiscount`, `promotionOrders`).

## Frontend Requirements

- Owner `PromotionsView` and `PromotionFormView` (routes `restaurant-promotions`, `-new`, `-edit`; nav "Promotions").
- Admin `PromotionsView` with a reasoned switch-off (nav "Promotions").
- `discountLineLabel` for cart, checkout and order views; a note when the code is outranked; promotions listed on `RestaurantDetailView`.
- Arabic in `i18n/ar/promotions.js`.

## Backend Requirements

- `modules/promotions`: `promotionPricing.js` (pure), repository, service, schemas, controller, index.
- `orders.bestPromotionFor` (looks up categories) used by `insertOrder` and the cart.
- `admin.service.listPromotions`, `deactivatePromotion`; `analytics` promotion figures; `restaurants.getPublicRestaurant` lists live promotions.
- `PROMOTION_DISABLED_BY_ADMIN` (409).

## Validation

`name` 3–80; `value` > 0 (≤ 100 for PERCENT), required except for buy X get Y,
where it is refused; `maxDiscountAmount` percent only; `buyItemId`,
`buyQuantity` (1–20), `freeQuantity` (1–20) required for buy X get Y and
refused otherwise; at most 50 item and 50 category ids; `endsAt` after
`startsAt`. The database repeats the kind rules.

## Authorization

Owner routes resolve the restaurant from the token (`attachRestaurant`) and
require an approved restaurant; another restaurant's promotion is `404`.
Admin routes are `ADMIN` only. Pricing runs on the server; the client sends no
amount.

## Testing Requirements

Unit (`promotionPricing.test.js`) — liveness, each kind, targets, caps, the
minimum, cheapest-first buy X get Y, best-of with ties, promotion-or-code.

Integration (`promotions.test.js`) — owner CRUD and switch; validation per
kind; foreign targets refused; another restaurant 404, other roles 403; cart
and checkout pricing with exact totals and snapshot; buy X get Y; targets;
scheduled/expired/off ignored; another restaurant's promotion ignored; snapshot
survives an edit; promotion beats code (code not redeemed), code beats
promotion, tie; admin list, audited switch-off, owner cannot undo, reason
required, 404; analytics figures; public page.

Frontend (`promotions.test.js`) — wording, line label, Arabic, the owner list
and switch, the admin reasoned switch-off.

## Edge Cases

| Case | Expected |
|------|----------|
| Promoted item deleted | `buy_item_id` set null; the promotion matches nothing |
| Code invalid while a promotion applies | Checkout refuses the code as before; the customer removes it |
| Promotion worth more than the targeted items | Clamped to their subtotal |
| Admin switches off a promotion in a customer's cart | The next cart view and checkout no longer apply it |

## Related Stories

[Story 22 — Restaurant Promotions](../stories/story-22-restaurant-promotions.md).

## Dependencies

**Depends on:** [spec-06](spec-06-cart-management.md), [spec-07](spec-07-order-placement-lifecycle.md), [spec-12](spec-12-discount-codes.md), [spec-17](spec-17-restaurant-analytics.md).
**Depended on by:** [spec-26](spec-26-financial-reports.md) (who funded each discount).
