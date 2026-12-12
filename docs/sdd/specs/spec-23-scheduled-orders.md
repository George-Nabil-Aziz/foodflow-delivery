# Spec 23 — Scheduled Orders

**Status:** Approved · **Owner:** Ordering · **Covers:** FR-23.1 – FR-23.11

## Objective

Customers could only order for "now". Lunch for tomorrow, or dinner for a
restaurant that opens in two hours, meant remembering to come back. A customer
can now choose "deliver later" at checkout. The order waits, unseen by the
restaurant and outside the accept timeout, until a job releases it in time for
the chosen slot.

## Scope

**In scope**
- A new order status `SCHEDULED` with two transitions: `SCHEDULED → PENDING` (SYSTEM release) and `SCHEDULED → CANCELLED` (customer, admin, system). Spec-07 and master-sdd §7.3 updated (T11, T12).
- `orders.scheduled_for`, `release_at`, `released_at` (migrations 021, 022).
- Slot rules: 15-minute marks, 45 minutes to 7 days ahead, inside the restaurant's opening hours.
- `GET /api/cart/slots`, `scheduledFor` on `POST /api/orders`, `canSchedule` on the cart.
- `scheduledReleaseJob`; the accept timeout counted from the release; unpaid scheduled card orders time out like any card order.
- Checkout "As soon as possible / Deliver later" with a day and time picker; the scheduled state on the order pages.

**Out of scope** — scheduling from the admin "Make an order" form, changing a
slot after placement, recurring orders, a restaurant view of upcoming scheduled
orders, and capacity limits per slot.

## Actors

| Actor | Can |
|-------|-----|
| **CUSTOMER** | Choose a slot at checkout; cancel freely while `SCHEDULED` |
| **SYSTEM** | Release at `release_at`; cancel on payment timeout or when the restaurant cannot take it at release |
| **ADMIN** | Cancel a scheduled order with a reason (force-cancel) |
| **RESTAURANT** | Sees the order only once released (as a new `PENDING` order) |
| **DRIVER** | None until dispatch, as before |

## Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-23.1 | `POST /api/orders` accepts an optional `scheduledFor`; with it, the order is created `SCHEDULED` with `scheduled_for`, `release_at` and `estimated_delivery_at = scheduled_for` |
| FR-23.2 | A slot must be on a 15-minute mark, at least 45 minutes and at most 7 days ahead, and inside that day's opening hours (BR-SO2); otherwise `422 SLOT_UNAVAILABLE` with `details[0].codes` (`NOT_ON_STEP`, `TOO_SOON`, `TOO_FAR`, `OUTSIDE_HOURS`) and nothing is written |
| FR-23.3 | Scheduling needs an ACTIVE restaurant that accepts orders, but not one open right now; everything else checkout checks (cart issues, minimum, zone, codes, promotions) applies unchanged |
| FR-23.4 | `GET /api/cart/slots` returns `{ restaurantId, slots[], stepMinutes, minLeadMinutes, maxDaysAhead }` for the cart's restaurant; `GET /api/cart` adds `canSchedule` |
| FR-23.5 | A `SCHEDULED` order is invisible to the restaurant (lists, detail, counts, actions all `404`) |
| FR-23.6 | `scheduledReleaseJob` (every minute) moves due orders `SCHEDULED → PENDING` as SYSTEM, stamps `released_at`, publishes `order.created` to the restaurant and sends `NEW_ORDER`; card orders only once `PAID` |
| FR-23.7 | If the restaurant cannot take the order at release (suspended, not accepting, closed), the order is cancelled by SYSTEM with `RESTAURANT_CLOSED`, and a paid card order is refunded |
| FR-23.8 | The accept timeout of a released order counts from `released_at`; an unreleased order never times out |
| FR-23.9 | The customer cancels a `SCHEDULED` order freely; a paid card order is refunded through the existing refund path |
| FR-23.10 | At placement the customer gets `ORDER_PLACED`; the restaurant gets `NEW_ORDER` only at release |
| FR-23.11 | Checkout offers "As soon as possible" and "Deliver later" (day and time from the server's slots); order pages show "Scheduled for …"; the badge says "Scheduled"; English and Arabic |

## Business Rules

| ID | Rule | Enforcement |
|----|------|-------------|
| BR-SO1 | 15-minute marks (platform time zone), from now + 45 min to now + 7 days | `slotProblems` |
| BR-SO2 | Inside that day's hours: `opens ≤ slot − preparation` and `slot ≤ closes`, preparation being the restaurant's declared `avg_preparation_minutes` | `slotProblems`, `availableSlots` |
| BR-SO3 | The slot is checked in `insertOrder`, after the zone and pricing, in the checkout transaction | `insertOrder` |
| BR-SO4 | **Release time** = slot − lead time, the lead time being the spec-19 estimate from acceptance to the door (preparation + pickup buffer + travel), but never before that day's opening time | `releaseAt` |
| BR-SO5 | Until released the order does not exist for the restaurant | `restaurantVisible`, `transitionInTransaction` |
| BR-SO6 | Only the release job moves `SCHEDULED → PENDING`; the customer may cancel without a reason, an admin with one | state machine T11, T12 |
| BR-SO7 | The accept timeout counts from `COALESCE(released_at, placed_at)` (or the later of payment and release for card orders) | `orderTimeoutJob`, `listStuck` |
| BR-SO8 | A card order is paid at placement; unpaid, it is cancelled by `paymentTimeoutJob` and never released | `scheduledReleaseJob` filter, `paymentTimeoutJob` |

### Assumption A-SO1 — release at slot minus the whole lead time

The roadmap said "slot minus preparation time". Released then, the food would
still need the pickup and the ride, and would arrive after the slot. The
release uses the same estimate as spec-19 (preparation + pickup buffer +
travel), so the order is due at the door at the slot.

### Assumption A-SO2 — the restaurant does not see upcoming scheduled orders

It sees an order when it is released, exactly like a new one. An "upcoming"
view for kitchen planning is out of scope.

### Assumption A-SO3 — a released order is announced like a new one

The restaurant gets the same `order.created` event and `NEW_ORDER` message as
for an order placed now; the customer already got `ORDER_PLACED` at placement.

### Decision D-SO5 — slots show on the device clock (owner's decision, December 2026)

The server checks slots in the platform time zone (BR-SO1); the picker and
every place that shows a slot use the viewer's device clock, like every other
time in the app (spec-19 A-ETA5).

### Assumption A-SO4 — admin placement stays "now"

The admin "Make an order" form does not schedule.

## Data Requirements

```sql
-- 021_order_status_scheduled (alone: a new enum value cannot be used in the transaction that adds it)
ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'SCHEDULED' BEFORE 'PENDING';

-- 022_scheduled_orders
ALTER TABLE orders
  ADD COLUMN scheduled_for timestamptz NULL,
  ADD COLUMN release_at    timestamptz NULL,
  ADD COLUMN released_at   timestamptz NULL,
  ADD CONSTRAINT chk_orders_schedule CHECK (
    (scheduled_for IS NULL AND release_at IS NULL)
    OR (scheduled_for IS NOT NULL AND release_at IS NOT NULL AND release_at <= scheduled_for)),
  ADD CONSTRAINT chk_orders_scheduled_status CHECK (status <> 'SCHEDULED' OR scheduled_for IS NOT NULL);
CREATE INDEX idx_orders_release ON orders (release_at) WHERE status = 'SCHEDULED';
```

## API Requirements

| Method | Route | Change |
|--------|-------|--------|
| POST | `/api/orders` | Optional `scheduledFor` (ISO time); `422 SLOT_UNAVAILABLE` |
| GET | `/api/cart/slots` | New: the cart restaurant's slots |
| GET | `/api/cart` | `canSchedule` |
| GET | order payloads | `scheduledFor`, `releasedAt`; summaries `scheduledFor`; status `SCHEDULED` |

## Frontend Requirements

- `DeliveryTimePicker.vue` in `CheckoutView`; `canPlace` uses `canSchedule` for a later slot; a `SLOT_UNAVAILABLE` message.
- `orderStatus.js`: `SCHEDULED` label and colour; customers may cancel it.
- Customer order page banner, order list "for {time}", admin "Scheduled for".
- While `SCHEDULED`, the customer order page shows the banner (date and time) instead of the spec-19 arrival window, which has no date.
- Arabic in `i18n/ar/scheduling.js`.

## Backend Requirements

- `orders/scheduling.js` (pure): `slotProblems`, `availableSlots`, `releaseAt`.
- `orders.checkout` / `insertOrder` / `releaseScheduled` / `notifyScheduled`; state machine T11–T12; `ACTIVE_STATUSES` and `restaurantVisible`.
- `restaurants.assertSchedulable`, `getWeekHours`; `cart.getSlots`, `canSchedule`.
- `jobs/scheduledRelease.job.js`; `orderTimeout` and `paymentTimeout` updated.
- `SLOT_UNAVAILABLE` (422).

## Authorization

Customer-only checkout and cart routes; the restaurant cannot reach a scheduled
order (404). Only SYSTEM releases.

## Testing Requirements

Unit — `scheduling.test.js` (steps, window, hours with preparation, closed
days, slot list, release time and its opening-time floor);
`orderStateMachine.test.js` (320 combinations, 12 edges, 20 permitted, T11/T12
actors).

Integration (`scheduledOrders.test.js`) — placement (status, slot, release,
estimate, first event `SCHEDULED`); hidden from the restaurant and its actions;
notifications; customer's active list; every slot refusal with nothing written;
closed today but open tomorrow; not accepting refused; slots endpoint;
`canSchedule`; release with event and notification; timeout from release;
no timeout before release; cancellation at release; unpaid card not released
and timed out; paid card released; customer cancel; card refund; admin cancel;
another customer 404.

Frontend (`scheduledOrders.test.js`) — the picker, its server slots, no slots,
the closed-now note in Arabic; the status badge and cancel rule.

## Edge Cases

| Case | Expected |
|------|----------|
| Restaurant changes its hours after placement | The order keeps its slot; at release the restaurant must be orderable |
| Release time before opening | Released at opening (BR-SO4) |
| Customer cancels during the release job | Row lock serialises them; the job's transition gets 409 and skips |
| Restaurant suspended before release | Cancelled `RESTAURANT_CLOSED`, card refunded |

## Related Stories

[Story 23 — Scheduled Orders](../stories/story-23-scheduled-orders.md).

## Dependencies

**Depends on:** [spec-03](spec-03-restaurant-profile-operations.md) (hours), [spec-07](spec-07-order-placement-lifecycle.md) (state machine), [spec-11](spec-11-card-payments.md) (payments, refunds), [spec-19](spec-19-delivery-eta.md) (lead time).
**Depended on by:** none.
