# Story 19 — Delivery ETA

**Phase:** 9 · **Depends on:** story-06, story-07, story-17, story-18 · **Blocks:** story-20

## Goal

Tell everyone involved in an active order when it should arrive, as an honest
window rather than a falsely precise minute, recomputed as the order moves.

## User Story

> As a **customer**
> I want to see roughly when my food will arrive
> So that I can plan around it instead of refreshing the page.
>
> As a **restaurant owner** and as **support**
> I want to see the same estimate the customer sees
> So that we answer "where is my order?" with the same facts.

## Scope

**In:** `orders.estimated_delivery_at` / `eta_is_rough`; computing it at
placement and on CONFIRMED, READY_FOR_PICKUP and OUT_FOR_DELIVERY; measured or
declared preparation time; straight-line travel at a configured speed; a rough
fallback; `eta` on every order payload and `estimatedDeliveryAt` on live events;
the `DeliveryEta` component; Arabic strings.

**Out:** routing and traffic; acceptance delay; slip notifications; accuracy
tracking.

## Actors

**CUSTOMER**, **RESTAURANT**, **ADMIN** see it; **DRIVER**'s position feeds it;
**SYSTEM** computes it.

## Preconditions

- Story-06/07 for placement and transitions; story-17 for the measured preparation time; story-18 for the distance helper.

## Functional Requirements

Implements spec-19: FR-19.1 – FR-19.9.

1. Placement stores now + preparation + pickup buffer + travel.
2. CONFIRMED recomputes it from now.
3. READY_FOR_PICKUP: now + pickup buffer + travel.
4. OUT_FOR_DELIVERY: now + travel from the driver's fresh position, else from the restaurant.
5. Measured preparation after 10 measured orders in 30 days, else declared.
6. `eta` on every order payload while active.
7. `estimatedDeliveryAt` on live order events.
8. A missing coordinate gives a rough estimate.
9. The window is shown to the customer, restaurant and admin, in English and Arabic.

## Business Rules

BR-ETA1 – BR-ETA7 from [spec-19](../specs/spec-19-delivery-eta.md#business-rules).
Assumptions A-ETA1 – A-ETA5 are recorded there.

## Acceptance Criteria

```gherkin
Given a restaurant 0.56 km from my address declaring 30 minutes of preparation
When I place an order
Then its estimate is 30 + 5 + 5 = 40 minutes from now, shown as a window on five-minute marks

Given my address has no coordinates
When I place an order
Then the estimate uses 23 minutes of travel and is marked rough

Given the restaurant declares 40 minutes but measured 12 minutes over 10 orders this month
When it accepts my order
Then the estimate is 12 + 5 + 5 minutes from now

Given only 9 measured orders, or 10 older than 30 days
When it accepts my order
Then the declared 40 minutes is used

Given my order is accepted
When the restaurant starts preparing
Then the estimate does not change

When the restaurant marks it ready
Then the estimate is 5 + 5 minutes from now

Given the driver reported a position 10 km from my address a moment ago
When they pick up my order
Then the estimate is 31 + 3 minutes from now

Given their last position is 10 minutes old
When they pick up my order
Then the estimate uses the restaurant's distance

When the order's status changes
Then the live event carries estimatedDeliveryAt

Given I am the customer, the restaurant or an admin
When I open the order
Then I see the same window; once it is delivered or cancelled I see none

Given another customer or another restaurant
When they request my order
Then they receive 404
```

## API Impact

`eta` on every order payload; `estimatedDeliveryAt` on `order.created` and
`order.status`. No new route or error code.

## Database Impact

Migration `017_delivery_eta`: `orders.estimated_delivery_at timestamptz NULL`,
`orders.eta_is_rough boolean NOT NULL DEFAULT false`.

## Frontend Impact

`DeliveryEta.vue` on the customer and restaurant order pages; an **Estimated
delivery** row in the admin order details; `i18n/ar/eta.js`.

## Backend Impact

`orders/deliveryEta.js`, `analytics.measuredPreparation`, `etaPatch` in
`orders.service`, `toEtaDto` in `orders.mapper`, `ETA_*` configuration.

## Validation

No new input. Configuration is validated at boot (`ETA_CITY_SPEED_KMH` positive
and at most 120, margins bounded).

## Error Cases

None new; a deleted restaurant keeps the stored estimate.

## Security Considerations

The estimate rides only on payloads the caller may already read; it reveals no
coordinates.

## Related Specs

- [spec-19 — Delivery ETA](../specs/spec-19-delivery-eta.md) (primary)
- [spec-17](../specs/spec-17-restaurant-analytics.md), [spec-18](../specs/spec-18-delivery-zones.md), [spec-14](../specs/spec-14-live-updates.md)

## Dependencies

**Depends on:** story-06, story-07, story-17, story-18.
**Must happen before:** story-20 (live tracking refreshes the estimate).

## Testing Requirements

- Unit: `backend/tests/unit/deliveryEta.test.js`.
- Integration: `backend/tests/integration/deliveryEta.test.js`.
- Frontend: `frontend/tests/component/deliveryEta.test.js`; `node scripts/i18n-check.mjs` reports 0 missing.
- The router audit (`authorization.test.js`) stays green.
