# Spec 20 — Live Driver Tracking

**Status:** Approved · **Owner:** Delivery / Live updates · **Covers:** FR-20.1 – FR-20.10

## Objective

Once an order leaves the restaurant, the customer saw only "Out for delivery"
and a phone number. They now see the driver move on a map, with the
restaurant and their own address, while the order is in the car — and not a
moment before or after. Admins can see the same map for active orders.

## Scope

**In scope**
- `POST /api/driver/deliveries/:orderId/location`: the driver's app sends its position about every 10 s while the order is OUT_FOR_DELIVERY.
- Storing only the latest position, on the existing `driver_profiles.current_latitude/longitude/location_updated_at`.
- A `driver.location` live event to that order's customer only, carrying the refreshed delivery estimate (spec-19).
- `GET /api/orders/:id/tracking` (customer) and `GET /api/admin/orders/:id/tracking` (admin): restaurant, destination and driver position, for the polling fallback and first paint.
- A Leaflet + OpenStreetMap map (`DeliveryMap.vue`) on the customer order page and in the admin order details; location sharing on the driver's delivery page.

**Out of scope** — a stored route or breadcrumb trail, the restaurant seeing
the driver, turn-by-turn directions, background location when the driver's
browser tab is closed, and geocoding addresses without coordinates.

## Actors

| Actor | Can |
|-------|-----|
| **DRIVER** | Send their position for the order they carry, while it is OUT_FOR_DELIVERY |
| **CUSTOMER** | See the driver on a map for their own order while it is OUT_FOR_DELIVERY |
| **ADMIN** | See the driver's position for any active order |
| **RESTAURANT** | Nothing new |

## Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-20.1 | While an order is OUT_FOR_DELIVERY, the driver's delivery page watches the browser Geolocation API and sends the latest fix every 10 s (the first at once) to `POST /api/driver/deliveries/:orderId/location` |
| FR-20.2 | The endpoint accepts `{ latitude, longitude }` as numbers only (−90…90, −180…180) and refuses anything else with `422` |
| FR-20.3 | Only the driver assigned to the order, with an ACTIVE profile, may send; another driver or an unknown order gets `404`; any other status gets `409 TRACKING_NOT_ACTIVE` |
| FR-20.4 | A driver may send at most once every 5 s; faster gets `429 RATE_LIMIT_EXCEEDED` |
| FR-20.5 | The position overwrites `driver_profiles.current_latitude`, `current_longitude`, `location_updated_at`; the out-for-delivery estimate is refreshed from it |
| FR-20.6 | A `driver.location` event `{ orderId, latitude, longitude, updatedAt, estimatedDeliveryAt }` goes to the order's customer only; without the stream, the page polls `GET /api/orders/:id/tracking` |
| FR-20.7 | `GET /api/orders/:id/tracking` returns `{ orderId, status, eta, restaurant: { name, position }, destination, driver }`, with `driver` only while OUT_FOR_DELIVERY |
| FR-20.8 | `GET /api/admin/orders/:id/tracking` returns the same with `driver` for any non-terminal order with a driver |
| FR-20.9 | The customer page shows a map with the driver, the restaurant and their address, and when the position was last updated; the admin order details show the same map once a driver with a position is on the order (FR-20.8); an order with no driver shows no map (owner's decision, December 2026) |
| FR-20.10 | The driver page says whether the location is being shared, blocked or unsupported, in English and Arabic |

## Business Rules

| ID | Rule | Enforcement |
|----|------|-------------|
| BR-LT1 | **Only the order's customer** receives the live position: the event's audience is that one user, never the restaurant | `shareDeliveryLocation` audience |
| BR-LT2 | **Nobody sees it after delivery.** The customer's tracking read includes the driver only while OUT_FOR_DELIVERY; the driver's endpoint refuses once the order is delivered or cancelled | `getCustomerTracking`, `TRACKING_NOT_ACTIVE` |
| BR-LT3 | Admins may see the position for active orders only (PENDING to OUT_FOR_DELIVERY); a delivered or cancelled order shows no driver | `adminGetTracking` |
| BR-LT4 | One accepted position per driver per 5 s, checked under a lock on the driver's profile so concurrent requests cannot both pass | `LOCATION_MIN_INTERVAL_MS`, `findProfileForUpdate` |
| BR-LT5 | **No history is stored.** The latest position overwrites the profile's; the one coordinate dispatch already needs is the only one kept. A trail would be location data about a person with no feature that needs it | `updateProfile` |
| BR-LT6 | The stored delivery estimate is rewritten only when it moves by a minute or more, so a ping every 10 s does not rewrite the order every 10 s | `refreshDeliveryEta` |
| BR-LT7 | Coordinates are numbers; no coercion, so an empty field cannot become 0,0 | `trackingLocationSchema` |
| BR-LT8 | **No stale position.** Once the order is picked up, a position older than `picked_up_at` (where the previous delivery ended) is not shown; `driver` is `null` until this delivery's first ping | `toTrackingDto` |

### Assumption A-LT1 — the existing `PATCH /api/driver/location` stays

The availability-time location update (used by dispatch) is unchanged. The new
endpoint is per-order so its authorization and rate rules are explicit.

### Assumption A-LT2 — foreground only

A browser cannot send positions with the tab closed. The driver is told the
location is shared while the page is open; a native app is out of scope.

### Assumption A-LT3 — OpenStreetMap tiles

Tiles load from `tile.openstreetmap.org` with attribution, which suits a
development and test deployment. Production traffic should move to a tile
provider with a usage agreement; only the URL in `DeliveryMap.vue` changes.

### Assumption A-LT4 — the "online" condition

The roadmap said the driver sends "while online". A driver carrying an order
is ON_DELIVERY and cannot go offline (BR-D9), so OUT_FOR_DELIVERY is the
condition checked.

## Data Requirements

No migration. Uses `driver_profiles.current_latitude`, `current_longitude`,
`location_updated_at` (migration 003) and `orders.estimated_delivery_at`
(spec-19).

## API Requirements

| Method | Route | Auth | Purpose |
|--------|-------|------|---------|
| POST | `/api/driver/deliveries/:orderId/location` | D +assigned | `{ latitude, longitude }` → `{ orderId, latitude, longitude, updatedAt }` |
| GET | `/api/orders/:id/tracking` | C +own | Map data |
| GET | `/api/admin/orders/:id/tracking` | A | Map data, driver for active orders |
| SSE | `driver.location` | customer of the order | `{ orderId, latitude, longitude, updatedAt, estimatedDeliveryAt }` |

Errors: `404`, `409 TRACKING_NOT_ACTIVE`, `422 VALIDATION_ERROR`, `429 RATE_LIMIT_EXCEEDED`, `403` (suspended driver, other roles).

## Frontend Requirements

- Dependency: `leaflet` **1.9.4**, pinned exactly; imported only when a map mounts.
- `components/shared/DeliveryMap.vue`; `components/customer/DriverTrackingCard.vue`; `composables/useDriverTracking.js`, `composables/useLocationSharing.js`.
- `liveStream` listens for `driver.location`.
- Arabic in `i18n/ar/tracking.js`.

## Backend Requirements

- `delivery.service.shareDeliveryLocation`, `trackingLocationSchema`, the route and controller.
- `orders.service.refreshDeliveryEta`, `getCustomerTracking`, `adminGetTracking`; `orders.mapper.toTrackingDto`.
- `EVENT_TYPES.DRIVER_LOCATION`; `TRACKING_NOT_ACTIVE` in `codes.js`.

## Authorization

The driver route is behind `authorize('DRIVER')` and `requireActive`; ownership
is checked in the service (`order.driver_user_id`). The customer route is
behind `authorize('CUSTOMER')` with the ownership predicate in the query. The
admin route is behind `authorize('ADMIN')`.

## Testing Requirements

Integration (`driverTracking.test.js`) — storing without a trail, the refreshed
estimate, the event's audience and fields, the rate limit, refusing other
statuses, other drivers and bad coordinates, suspended drivers and other roles;
the customer's map data and its hiding outside OUT_FOR_DELIVERY; another
customer's 404; admin visibility for active orders only.

Frontend (`driverTracking.test.js`) — sending the first fix at once and then
the latest per interval, stopping on 409, a denied permission, cleanup on
unmount; the customer card loading data, waiting state and Arabic.

## Edge Cases

| Case | Expected |
|------|----------|
| Driver denies location permission | Driver told; customer sees "Waiting for the driver's location" |
| Address without coordinates | Map shows the driver and the restaurant only |
| Order cancelled while the driver is sending | `409`; the driver page stops sending |
| Stream down | Tracking endpoint polled every 10 s |

## Related Stories

[Story 20 — Live Driver Tracking](../stories/story-20-live-driver-tracking.md).

## Dependencies

**Depends on:** [spec-08](spec-08-delivery-assignment-driver-operations.md), [spec-14](spec-14-live-updates.md), [spec-19](spec-19-delivery-eta.md).
**Depended on by:** none.
