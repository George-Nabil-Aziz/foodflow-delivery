# Spec 25 — Complaints

**Status:** Approved · **Owner:** Operations / Support · **Covers:** FR-25.1 – FR-25.10

## Objective

When an order went wrong the customer could only write a review. Support had no
queue, no record of what was promised, and no way to make it good short of a
card refund for a cancelled order. Customers now open a complaint on their own
order; support works a queue, replies, and may refund to the customer's wallet
(spec-24); the restaurant sees complaints about its orders.

## Scope

**In scope**
- `complaints` and `complaint_items` (migration 026); one complaint per order.
- Customer: open on a delivered or cancelled order within 72 hours, with a category, a description and optionally the affected lines; list and read their own.
- Admin: a queue with filters; `OPEN → IN_REVIEW → RESOLVED | REJECTED`; a reply is required to answer; resolution may refund to the wallet up to the order total; every step audited.
- Restaurant: read-only list and detail of complaints about its orders.
- The customer is notified in their language when the complaint is answered (`COMPLAINT_ANSWERED`).

**Out of scope** — attachments and photos, a back-and-forth conversation,
refunds to the card, the restaurant replying, reopening an answered
complaint, and complaints about a driver separately from the order.

## Actors

| Actor | Can |
|-------|-----|
| **CUSTOMER** | Open a complaint on their own finished order; read their complaints and the replies |
| **ADMIN** | Work the queue: start review, resolve (with an optional wallet refund) or reject, with a reply |
| **RESTAURANT** | Read complaints about its own orders (customer first name only) |
| **DRIVER** | None |

## Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-25.1 | `POST /api/complaints { orderId, category, description, orderItemIds? }` opens a complaint; category is `MISSING_ITEM`, `WRONG_ITEM`, `QUALITY`, `LATE` or `OTHER`; the description is 10–2000 characters |
| FR-25.2 | Only on the customer's own order, only when it is DELIVERED or CANCELLED (`409 COMPLAINT_NOT_ALLOWED`), within 72 hours of `delivered_at` / `cancelled_at` (`409 COMPLAINT_WINDOW_CLOSED`), once per order (`409 COMPLAINT_ALREADY_EXISTS`) |
| FR-25.3 | Named lines must be lines of that order (`422`) |
| FR-25.4 | `GET /api/complaints` and `/:id` list and read the customer's own complaints with status, reply and refund |
| FR-25.5 | `GET /api/admin/complaints` filters by status, category, restaurant and search; `GET /:id` reads one |
| FR-25.6 | `POST /api/admin/complaints/:id/review` moves `OPEN → IN_REVIEW`; `/resolve { reply, refundAmount? }` and `/reject { reply }` answer an `IN_REVIEW` complaint; anything else is `409 INVALID_COMPLAINT_TRANSITION` |
| FR-25.7 | A refund is credited to the customer's wallet (`COMPLAINT_REFUND`) in the same transaction, at most what the customer paid and has not had back (`422` otherwise, with `max`); the admin queue carries it as `order.refundable` |
| FR-25.8 | Every admin step writes an audit row (`COMPLAINT_IN_REVIEW`, `COMPLAINT_RESOLVED`, `COMPLAINT_REJECTED`) in the same transaction |
| FR-25.9 | After an answer commits, the customer receives `COMPLAINT_ANSWERED` by email in their language, with the reply and any refund |
| FR-25.10 | `GET /api/restaurant/complaints` and `/:id` show the restaurant its own complaints, read-only, with the customer's first name |

## Business Rules

| ID | Rule | Enforcement |
|----|------|-------------|
| BR-CP1 | The window is 72 hours from delivery or cancellation, inclusive | `complaintProblem` |
| BR-CP2 | One complaint per order | `uq_complaints_order`, service check |
| BR-CP3 | Another customer's order or complaint is `404`, never `403` (ADR-010) | service predicates |
| BR-CP4 | The workflow is `OPEN → IN_REVIEW → RESOLVED | REJECTED`; the last two are final; the change is made under a row lock | `COMPLAINT_TRANSITIONS`, `findForUpdate` |
| BR-CP5 | A refund goes to the wallet only, never above what the customer paid (wallet part, card payment, or cash collected on delivery) minus what a cancellation already returned to the card or the wallet; a card refund in flight or failed counts as returned. The database refuses a refund on anything but a resolved complaint | `resolve`, `refundable`, `chk_complaints_refund` |
| BR-CP6 | An answer needs a reply (the database refuses an answered complaint without one); every step is audited | schemas, `chk_complaints_answer`, `complaintStep` |
| BR-CP7 | The restaurant reads, never acts, and sees no customer contact details; it does see support's reply and any refund amount (owner's decision, December 2026) | `toRestaurantDto`, routes |

### Assumption A-CP1 — one complaint per order

A second problem with the same order belongs in the same complaint. A customer
who needs to add something contacts support, who can see the order.

### Decision D-CP2 — no second refund of money already returned (owner, December 2026)

Replaces assumption A-CP2 (the ceiling was the order total). A customer whose
cancelled card order was refunded to the card could also be refunded the same
amount to the wallet. The ceiling is now what was paid and not given back, so
a cancelled order whose money all went back can be answered but not refunded.

### Assumption A-CP3 — who funds a complaint refund

The platform: the wallet credit is FoodFlow's goodwill. The financial reports
(spec-26) count it as a platform refund, not a deduction from the restaurant.

## Data Requirements

Migration `026_complaints.js`: `complaints` (`order_id` unique, `customer_user_id`,
`restaurant_id`, `category`, `description`, `status`, `admin_reply`,
`refund_amount ≥ 0`, `handled_by`, `reviewed_at`, `answered_at`; checks for
category, status, refund-only-when-resolved and reply-when-answered; indexes for
the queue, the customer and the restaurant) and `complaint_items`
(`complaint_id`, `order_item_id`).

## API Requirements

| Method | Route | Auth | Purpose |
|--------|-------|------|---------|
| POST | `/api/complaints` | C +own order | Open |
| GET | `/api/complaints` | C +own | List (`?status`) |
| GET | `/api/complaints/:id` | C +own | Read |
| GET | `/api/restaurant/complaints` | R +own | Read-only list |
| GET | `/api/restaurant/complaints/:id` | R +own | Read-only detail |
| GET | `/api/admin/complaints` | A | Queue (`?status&category&restaurantId&q`) |
| GET | `/api/admin/complaints/:id` | A | Read |
| POST | `/api/admin/complaints/:id/review` | A | `OPEN → IN_REVIEW` |
| POST | `/api/admin/complaints/:id/resolve` | A | `{ reply, refundAmount? }` |
| POST | `/api/admin/complaints/:id/reject` | A | `{ reply }` |

## Frontend Requirements

- Customer: "Report a problem" on the order page while the window is open (`ComplaintDialog`); once a complaint exists (`hasComplaint` on the order payload) the page shows "Problem reported", linking to `ComplaintsView` (route `complaints`, nav "Complaints").
- Restaurant: `ComplaintsView` (route `restaurant-complaints`), read-only.
- Admin: `ComplaintsView` (route `admin-complaints`) with filters, review, resolve with refund, reject.
- Shared `ComplaintCard`; Arabic in `i18n/ar/complaints.js`.

## Backend Requirements

- `modules/complaints`: `complaintRules.js` (pure), repository, service, schemas, controller, routes, index.
- `admin.service` complaint steps with audit and notification; restaurant router read-only routes.
- `COMPLAINT_ANSWERED` template (English and Arabic); four new 409 codes.

## Authorization

Customer routes resolve ownership in the service; the restaurant is taken from
the token; admin routes are `ADMIN` only.

## Testing Requirements

Unit (`complaintRules.test.js`) — the window, unfinished orders, the workflow
table. Integration (`complaints.test.js`) — opening on delivered and cancelled
orders, the window, unfinished orders, one per order, foreign lines,
validation, isolation (404/403); the restaurant's read-only view; review then
resolve with a wallet refund, audit and notification; reject; the refund
ceiling; the workflow and the required reply; filters and 404. Frontend
(`complaints.test.js`) — the report dialog, the duplicate message, the card in
Arabic, the admin resolve and review actions.

## Edge Cases

| Case | Expected |
|------|----------|
| Two admins resolve at once | The row lock serialises them; the second gets `409` |
| Refund of 0 | Resolved with no wallet entry |
| Complaint about a scheduled order cancelled before release | Allowed for 72 hours after the cancellation |

## Related Stories

[Story 25 — Complaints](../stories/story-25-complaints.md).

## Dependencies

**Depends on:** [spec-07](spec-07-order-placement-lifecycle.md), [spec-10](spec-10-platform-administration-reporting.md), [spec-13](spec-13-notifications.md), [spec-24](spec-24-wallet-loyalty.md).
**Depended on by:** [spec-26](spec-26-financial-reports.md) (wallet refunds in the totals).
