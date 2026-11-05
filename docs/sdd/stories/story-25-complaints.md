# Story 25 — Complaints

**Phase:** 11 · **Depends on:** story-06, story-10, story-13, story-24 · **Blocks:** story-26

## Goal

Give customers a proper way to complain about an order, give support a queue
to answer it — with a wallet refund when deserved — and let the restaurant see
what is said about its orders.

## User Story

> As a **customer**
> I want to report that my soup was missing
> So that someone answers and makes it right.
>
> As **support**
> I want a queue of complaints with a clear workflow
> So that none is forgotten and every refund is recorded.
>
> As a **restaurant owner**
> I want to see complaints about my orders
> So that I can fix what keeps going wrong.

## Scope

**In:** complaints and their lines; the 72-hour window; one per order; the
admin workflow with replies, wallet refunds and audit; the restaurant's
read-only view; the customer notification; Arabic.

**Out:** attachments, conversations, card refunds, restaurant replies,
reopening.

## Actors

**CUSTOMER**, **ADMIN**, **RESTAURANT** (read-only).

## Preconditions

Story-06 (orders), story-10 (admin, audit), story-13 (notifications),
story-24 (wallet).

## Functional Requirements

Implements spec-25: FR-25.1 – FR-25.10.

## Business Rules

BR-CP1 – BR-CP7 and assumptions A-CP1 – A-CP3 from
[spec-25](../specs/spec-25-complaints.md#business-rules).

## Acceptance Criteria

```gherkin
Given my order was delivered an hour ago
When I report "missing item" on the soup
Then a complaint is OPEN with the soup listed

Given it was delivered 73 hours ago, or it is still being prepared, or I already complained
Then I receive 409 (WINDOW_CLOSED, NOT_ALLOWED, ALREADY_EXISTS)

Given a line from another order
Then I receive 422 and nothing is written

Given another customer's order or complaint
Then I receive 404

Given I own the restaurant
Then I see the complaint with the customer's first name, and cannot act on it

Given I am support
When I start the review and resolve with a reply and an 18.00 refund
Then the complaint is RESOLVED, 18.00 is in the customer's wallet, both steps are audited
And the customer receives COMPLAINT_ANSWERED in their language

When I refund more than the order total
Then I receive 422 and nothing changes

When I resolve without review, review twice, answer without a reply, or change an answered complaint
Then I receive 409 or 422
```

## API Impact

New `/api/complaints…`, `/api/restaurant/complaints…`, `/api/admin/complaints…`;
four 409 codes.

## Database Impact

Migration `026_complaints`.

## Frontend Impact

`ComplaintDialog`, customer `ComplaintsView`, restaurant `ComplaintsView`, admin
`ComplaintsView`, `ComplaintCard`, `i18n/ar/complaints.js`.

## Backend Impact

`modules/complaints`; admin service steps; restaurant routes;
`COMPLAINT_ANSWERED` template.

## Validation

Category enum; description 10–2000; up to 50 line ids; reply 5–2000; refund
money ≥ 0.

## Error Cases

`409 COMPLAINT_NOT_ALLOWED`, `409 COMPLAINT_WINDOW_CLOSED`,
`409 COMPLAINT_ALREADY_EXISTS`, `409 INVALID_COMPLAINT_TRANSITION`, `422`,
`404`, `403`.

## Security Considerations

Ownership checks return 404; the restaurant never sees contact details; the
reply is escaped in the email; refunds are capped and audited.

## Related Specs

- [spec-25](../specs/spec-25-complaints.md) (primary), [spec-24](../specs/spec-24-wallet-loyalty.md), [spec-13](../specs/spec-13-notifications.md).

## Dependencies

**Depends on:** story-06, story-10, story-13, story-24. **Must happen before:** story-26.

## Testing Requirements

- Unit: `backend/tests/unit/complaintRules.test.js`.
- Integration: `backend/tests/integration/complaints.test.js`.
- Frontend: `frontend/tests/component/complaints.test.js`; i18n 0 missing.
- The router audit stays green.
