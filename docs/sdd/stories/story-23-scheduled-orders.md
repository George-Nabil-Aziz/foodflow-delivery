# Story 23 — Scheduled Orders

**Phase:** 10 · **Depends on:** story-03, story-06, story-07, story-11, story-19 · **Blocks:** nothing

## Goal

Let a customer order now for a delivery time later, and have the order reach
the restaurant in time for that slot — never earlier, never into the accept
timeout.

## User Story

> As a **customer**
> I want to order tomorrow's lunch tonight
> So that I do not have to remember to order tomorrow.

## Scope

**In:** the `SCHEDULED` status and its two transitions; slot rules; the slots
endpoint; release job; timeouts from release; cancellation and refunds; the
checkout picker and order pages; Arabic.

**Out:** admin scheduling; changing a slot; recurring orders; an upcoming view
for restaurants; slot capacity.

## Actors

**CUSTOMER**, **SYSTEM**, **ADMIN**; **RESTAURANT** sees it once released.

## Preconditions

Story-03 (hours), story-06/07 (checkout, transitions), story-11 (card),
story-19 (lead time).

## Functional Requirements

Implements spec-23: FR-23.1 – FR-23.11, and updates spec-07 (FR-6.6, FR-6.11,
FR-6.12) and master-sdd §7.3 (T11, T12).

## Business Rules

BR-SO1 – BR-SO8 and assumptions A-SO1 – A-SO4 from
[spec-23](../specs/spec-23-scheduled-orders.md#business-rules).

## Acceptance Criteria

```gherkin
Given my cart is ready
When I choose "Deliver later" for a slot two hours ahead and place the order
Then it is SCHEDULED, its estimate is the slot, and it is released 40 minutes before the slot

Then the restaurant does not see it, cannot accept it, and gets no message yet

When I choose a slot at 13:07, 30 minutes ahead, or 8 days ahead, or on a closed day
Then I receive 422 SLOT_UNAVAILABLE and nothing is written

Given the restaurant is closed today but open tomorrow
Then I can schedule for tomorrow but not order now

When the release time comes
Then the order becomes PENDING by SYSTEM, the restaurant gets order.created and NEW_ORDER
And its accept timeout counts from the release

Given the restaurant stopped accepting orders before the release
Then the order is cancelled RESTAURANT_CLOSED

Given a card order not yet paid
Then it is not released, and the payment timeout cancels it

Given my scheduled order
When I cancel it
Then it is cancelled; a paid card is refunded

Given an admin
Then they can cancel it with a reason
```

## API Impact

`scheduledFor` on checkout; `GET /api/cart/slots`; `canSchedule`;
`scheduledFor`/`releasedAt` on orders; `422 SLOT_UNAVAILABLE`.

## Database Impact

Migrations `021_order_status_scheduled` (enum value) and `022_scheduled_orders`
(columns, checks, `idx_orders_release`).

## Frontend Impact

`DeliveryTimePicker` on checkout; `SCHEDULED` status; banners and labels;
`i18n/ar/scheduling.js`.

## Backend Impact

`orders/scheduling.js`, checkout, `insertOrder`, `releaseScheduled`, state
machine, repository visibility; `restaurants.assertSchedulable`; cart slots;
`scheduledReleaseJob`; timeout jobs.

## Validation

`scheduledFor` an ISO time; the slot rules in the spec.

## Error Cases

`422 SLOT_UNAVAILABLE`, `422 RESTAURANT_UNAVAILABLE`, `404` for others' orders.

## Security Considerations

Only SYSTEM releases; a restaurant cannot probe a scheduled order's existence;
the slot is re-checked on the server.

## Related Specs

- [spec-23](../specs/spec-23-scheduled-orders.md) (primary), [spec-07](../specs/spec-07-order-placement-lifecycle.md), [spec-19](../specs/spec-19-delivery-eta.md).

## Dependencies

**Depends on:** story-03, story-06, story-07, story-11, story-19.

## Testing Requirements

- Unit: `scheduling.test.js`, `orderStateMachine.test.js`.
- Integration: `scheduledOrders.test.js`.
- Frontend: `scheduledOrders.test.js`; i18n 0 missing.
