# Story 20 — Live Driver Tracking

**Phase:** 9 · **Depends on:** story-08, story-14, story-19 · **Blocks:** nothing

## Goal

Let the customer watch their driver approach on a map while the order is out
for delivery, without keeping a trail of anyone's movements and without
showing the position to anyone who should not see it.

## User Story

> As a **customer**
> I want to see where my driver is
> So that I know when to come to the door.
>
> As a **driver**
> I want my position shared automatically while I carry an order
> So that I am not phoned for directions.
>
> As **support**
> I want to see where an active order's driver is
> So that I can answer a worried customer.

## Scope

**In:** the driver's per-order location endpoint (rate-limited, validated);
the latest position on the driver's profile; a `driver.location` event to the
order's customer; tracking reads for the customer and the admin; a Leaflet map;
location sharing on the driver page; Arabic strings.

**Out:** location history; the restaurant seeing the driver; background
location; tile provider contracts.

## Actors

**DRIVER** sends; **CUSTOMER** sees their own order's driver; **ADMIN** sees
active orders' drivers.

## Preconditions

Story-08 (assignment, driver profile), story-14 (stream), story-19 (estimate).

## Functional Requirements

Implements spec-20: FR-20.1 – FR-20.10.

## Business Rules

BR-LT1 – BR-LT7 and assumptions A-LT1 – A-LT4 from
[spec-20](../specs/spec-20-live-driver-tracking.md#business-rules).

## Acceptance Criteria

```gherkin
Given I am the driver of an order out for delivery
When I send my position
Then it replaces the one on my profile, no trail is kept and the estimate is refreshed

Then only the order's customer receives a driver.location event with the position and estimate

When I send again within 5 seconds
Then I receive 429 RATE_LIMIT_EXCEEDED

Given the order is ready, delivered or cancelled
When I send my position
Then I receive 409 TRACKING_NOT_ACTIVE

Given another driver's order or an unknown order
Then I receive 404

When I send 91,0 or "", or strings, or only a latitude
Then I receive 422 VALIDATION_ERROR

Given I am the customer and the order is out for delivery
When I open it
Then I see a map with the driver, the restaurant and my address

Given the order is confirmed, ready, delivered or cancelled
Then the tracking data has no driver

Given another customer
Then the tracking route is 404

Given I am an admin
Then I see the driver for an active order and none after delivery
```

## API Impact

New: `POST /api/driver/deliveries/:orderId/location`, `GET /api/orders/:id/tracking`,
`GET /api/admin/orders/:id/tracking`; SSE `driver.location`; error
`409 TRACKING_NOT_ACTIVE`.

## Database Impact

None. Uses the existing driver profile coordinates.

## Frontend Impact

`leaflet@1.9.4`; `DeliveryMap`, `DriverTrackingCard`, `useDriverTracking`,
`useLocationSharing`; the driver's delivery page, the customer's order page and
the admin order details; `i18n/ar/tracking.js`.

## Backend Impact

`delivery.shareDeliveryLocation`; `orders.refreshDeliveryEta`,
`getCustomerTracking`, `adminGetTracking`, `toTrackingDto`;
`EVENT_TYPES.DRIVER_LOCATION`.

## Validation

Numbers only, within range; at most every 5 s.

## Error Cases

`404` (not the driver's order), `409 TRACKING_NOT_ACTIVE`, `422`, `429`, `403`.

## Security Considerations

- Position is personal data: only the latest is kept (BR-LT5), only the order's customer receives it, only while out for delivery (BR-LT1, BR-LT2).
- The stream audience is resolved on the server from the order, never from the request.

## Related Specs

- [spec-20](../specs/spec-20-live-driver-tracking.md) (primary), [spec-19](../specs/spec-19-delivery-eta.md), [spec-14](../specs/spec-14-live-updates.md).

## Dependencies

**Depends on:** story-08, story-14, story-19.

## Testing Requirements

- Integration: `backend/tests/integration/driverTracking.test.js`.
- Frontend: `frontend/tests/component/driverTracking.test.js`; i18n check 0 missing.
- The router audit stays green.
