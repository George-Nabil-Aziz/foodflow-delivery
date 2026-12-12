# Spec 19 — Delivery ETA

**Status:** Approved · **Owner:** Ordering / Delivery · **Covers:** FR-19.1 – FR-19.9

## Objective

Customers asked "when will it arrive?" and the only answer was the status
badge. Restaurants and support had no better view. Every active order now
carries an estimated delivery time, shown to the customer, the restaurant and
the admin as a short window ("arrives around 21:05–21:20"), recomputed as the
order moves, and pushed with the existing live order events.

The estimate is deliberately simple and explainable: preparation, a pickup
buffer and straight-line travel at an assumed city speed. No routing service,
no traffic, no machine learning.

## Scope

**In scope**
- `orders.estimated_delivery_at` and `orders.eta_is_rough`, set when the order is placed and recomputed on CONFIRMED, READY_FOR_PICKUP and OUT_FOR_DELIVERY.
- Preparation time from the restaurant's measured average (analytics) when there is enough history, else its declared `avg_preparation_minutes`.
- Travel time from the spec-18 distance helper at a configurable speed, plus a handover margin; the driver's live position (spec-20) when out for delivery.
- A rough estimate from a default travel time when a coordinate is missing.
- `eta` on every order payload and `estimatedDeliveryAt` on order live events.
- A `DeliveryEta` component on the customer and restaurant order pages and in the admin order details.

**Out of scope** — road or traffic-aware routing, per-driver speed, the time a
restaurant takes to accept, notifying the customer when the estimate slips, and
recording how accurate past estimates were.

## Actors

| Actor | Can |
|-------|-----|
| **CUSTOMER** | See the window on their own active order (detail, status poll, order list) |
| **RESTAURANT** | See the window on its own orders (detail, incoming list) |
| **ADMIN** | See the window in the order details |
| **DRIVER** | Nothing new; their position feeds the estimate (spec-20) |
| **SYSTEM** | Recomputes the estimate inside the status transition |

## Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-19.1 | When an order is placed (checkout or admin placement) `insertOrder` stores `estimated_delivery_at = now + preparation + pickup buffer + travel` |
| FR-19.2 | On CONFIRMED the estimate is recomputed from now with the same formula |
| FR-19.3 | On READY_FOR_PICKUP it is recomputed as now + pickup buffer + travel |
| FR-19.4 | On OUT_FOR_DELIVERY it is recomputed as now + travel from the driver's position when it is fresh, else from the restaurant |
| FR-19.5 | Preparation is the restaurant's measured average when at least `ETA_MEASURED_MIN_ORDERS` (10) orders were measured in the last `ETA_MEASURED_WINDOW_DAYS` (30) days, else its declared `avg_preparation_minutes` |
| FR-19.6 | Every order payload carries `eta: { estimatedAt, earliest, latest, rough }` while the order is active, `null` otherwise |
| FR-19.7 | Order live events (`order.created`, `order.status`) carry `estimatedDeliveryAt`; the customer's page updates through the existing refetch |
| FR-19.8 | With a coordinate missing on the restaurant or the address, travel is `ETA_DEFAULT_TRAVEL_MINUTES` and the estimate is marked rough |
| FR-19.9 | The customer and restaurant order pages and the admin order details show the window, "(rough estimate)" when rough, and "Running late" once the window has passed, in English and Arabic |

## Business Rules

| ID | Rule | Enforcement |
|----|------|-------------|
| BR-ETA1 | The estimate is computed on the server only, inside the transaction that places or moves the order, so it can never disagree with the status it belongs to | `orders.service` `etaPatch` in `insertOrder` and `transitionInTransaction` |
| BR-ETA2 | PREPARING does not change the estimate: preparation was already counted from acceptance. DELIVERED and CANCELLED do not change it either; the payload simply stops showing it | `ETA_RECOMPUTE_STATUSES`, `toEtaDto` |
| BR-ETA3 | Out for delivery, the driver's position is used only if reported in the last 5 minutes; an older one is not trusted and the restaurant's distance is used instead | `DRIVER_POSITION_FRESH_MS` |
| BR-ETA4 | **Threshold for the measured preparation time: 10 orders in 30 days.** Fewer measurements are too noisy (one slow Friday would swing the estimate); the declared time is the owner's own promise. The measured average is rounded up to whole minutes | `choosePreparationMinutes`, `analytics.measuredPreparation` |
| BR-ETA5 | People see a window, not a minute: the estimate ±5 minutes, widened outwards to five-minute marks (21:13 shows as 21:05–21:20); ±10 when rough | `etaWindow` |
| BR-ETA6 | A missing coordinate never blocks an estimate: travel becomes the default (20 min) plus handover and `eta_is_rough` is true | `travelMinutes`, `estimateDelivery` |
| BR-ETA7 | Travel = ceil(distance_km / speed × 60) + handover, with speed 20 km/h and handover 3 min by default | `travelMinutes`, config `ETA_*` |

### Assumption A-ETA1 — the pickup buffer stays at READY_FOR_PICKUP

The roadmap described READY_FOR_PICKUP as "travel only". A driver still has to
reach the counter and collect the bag, so the 5-minute pickup buffer is kept at
that stage; only preparation drops out.

### Assumption A-ETA2 — an estimate at placement

PENDING is an active order, so it shows an estimate too, computed as if the
restaurant accepted at once. The time the restaurant takes to accept is not
modelled; acceptance recomputes the estimate (FR-19.2).

### Assumption A-ETA3 — straight-line travel

Travel uses the same great-circle distance as delivery zones (spec-18 A-DZ1).
The 20 km/h city speed absorbs the difference between road and straight-line
distance for Cairo traffic; it is configuration, not code.

### Assumption A-ETA4 — the estimate is not refreshed between status changes

Between two status changes the stored estimate stands. Spec-20 refreshes the
out-for-delivery estimate from the driver's position while it moves.

### Assumption A-ETA5 — the time zone of the window

The window is sent as UTC instants and formatted by the browser, like every
other time in the app; for the Egyptian audience that is Cairo time. Kept
(owner's decision, December 2026): every time in the app, scheduled slots (spec-23) included, shows on
the viewer's device clock, in its 12- or 24-hour style.

## Data Requirements

```sql
ALTER TABLE orders
  ADD COLUMN estimated_delivery_at timestamptz NULL,
  ADD COLUMN eta_is_rough boolean NOT NULL DEFAULT false;
```

Migration `017_delivery_eta.js`. Existing orders keep a null estimate and show
none. No index: the estimate is read only with its order.

Configuration (`backend/.env`): `ETA_CITY_SPEED_KMH` (20),
`ETA_PICKUP_BUFFER_MINUTES` (5), `ETA_HANDOVER_MINUTES` (3),
`ETA_DEFAULT_TRAVEL_MINUTES` (20), `ETA_MEASURED_MIN_ORDERS` (10),
`ETA_MEASURED_WINDOW_DAYS` (30).

## API Requirements

| Method | Route | Change |
|--------|-------|--------|
| GET | `/api/orders`, `/api/orders/:id`, `/api/orders/:id/status` | `eta` |
| POST | `/api/orders`, `/api/orders/:id/cancel` | `eta` on the returned order |
| GET | `/api/restaurant/orders`, `/api/restaurant/orders/:id` | `eta` |
| POST | `/api/restaurant/orders/:id/{accept,start-preparing,ready,…}` | `eta` on the returned order |
| GET | `/api/admin/orders/:id` | `eta` |
| SSE | `order.created`, `order.status` | `estimatedDeliveryAt` |

```jsonc
"eta": {
  "estimatedAt": "2026-11-05T19:13:00.000Z",
  "earliest":    "2026-11-05T19:05:00.000Z",
  "latest":      "2026-11-05T19:20:00.000Z",
  "rough": false
}
```

No new route and no new error code.

## Frontend Requirements

- `components/shared/DeliveryEta.vue`: "Arrives around {from}–{to}", "(rough estimate)", "Running late, expected soon"; renders nothing for `eta: null`.
- Customer `OrderDetailView`: under **Progress**, kept live from the status poll / stream.
- Restaurant `OrderDetailView`: under the order number.
- Admin `OrderDetailsDialog`: an **Estimated delivery** row.
- Arabic strings in `i18n/ar/eta.js`.

## Backend Requirements

- `orders/deliveryEta.js` (pure): `travelMinutes`, `choosePreparationMinutes`, `estimateDelivery`, `etaWindow`, `ETA_RECOMPUTE_STATUSES`.
- `analytics.measuredPreparation(restaurantId, days, trx)`, exported through `analytics/index.js`.
- `orders.service`: `etaPatch` used by `insertOrder` and `transitionInTransaction`; `publishOrderEvent` adds `estimatedDeliveryAt`.
- `orders.mapper`: `toEtaDto` on every order shape.

## Authorization

No new route. The estimate rides on payloads whose ownership rules already hold:
another customer or another restaurant still gets `404` (ADR-010).

## Error Handling

No new errors. A soft-deleted restaurant leaves the stored estimate unchanged
rather than failing the transition.

## Testing Requirements

Unit (`tests/unit/deliveryEta.test.js`) — travel rounding and default,
preparation threshold and rounding, each stage's formula, rough marking, the
window on and off five-minute marks, `toEtaDto` for active and finished orders.

Integration (`tests/integration/deliveryEta.test.js`) — placement (exact
minutes, window, stored columns), missing coordinates on either side, admin
placement; accept (declared, measured at/below the threshold, outside the
window), start-preparing unchanged, ready, out for delivery from a fresh and a
stale driver position; the live event carries the estimate; every payload shows
it; cancelled and pre-feature orders show none; other customers and restaurants
get 404.

Frontend (`tests/component/deliveryEta.test.js`) — window, rough, late, none,
Arabic.

## Edge Cases

| Case | Expected |
|------|----------|
| Address or restaurant without coordinates | Rough estimate, default travel |
| Restaurant with 9 measured orders | Declared preparation time |
| Driver never reported a position | Restaurant-to-address travel |
| Window already passed | "Running late, expected soon" |
| Order cancelled | `eta: null` |
| Card order awaiting payment | Has an estimate from placement; acceptance recomputes it |

## Related Stories

[Story 19 — Delivery ETA](../stories/story-19-delivery-eta.md) implements this spec.

## Dependencies

**Depends on:** [spec-07](spec-07-order-placement-lifecycle.md) (transitions), [spec-14](spec-14-live-updates.md) (events), [spec-17](spec-17-restaurant-analytics.md) (measured preparation), [spec-18](spec-18-delivery-zones.md) (distance).
**Depended on by:** [spec-20](spec-20-live-driver-tracking.md) (refreshes the out-for-delivery estimate).
