/**
 * Complaint rules (spec-25). Pure, so the window and the workflow are
 * checkable without a database.
 */
export const COMPLAINT_CATEGORIES = Object.freeze(['MISSING_ITEM', 'WRONG_ITEM', 'QUALITY', 'LATE', 'OTHER']);
export const COMPLAINT_STATUSES = Object.freeze(['OPEN', 'IN_REVIEW', 'RESOLVED', 'REJECTED']);

/** Hours after delivery or cancellation in which a complaint may be opened (BR-CP1). */
export const COMPLAINT_WINDOW_HOURS = 72;

/** OPEN -> IN_REVIEW -> RESOLVED | REJECTED; the last two are final (BR-CP4). */
export const COMPLAINT_TRANSITIONS = Object.freeze({
  OPEN: ['IN_REVIEW'],
  IN_REVIEW: ['RESOLVED', 'REJECTED'],
  RESOLVED: [],
  REJECTED: [],
});

export const canMoveComplaint = (from, to) => (COMPLAINT_TRANSITIONS[from] ?? []).includes(to);

/**
 * Why an order cannot be complained about now, or null when it can:
 * NOT_FINISHED while it is still in progress, WINDOW_CLOSED 72 hours after it
 * was delivered or cancelled.
 */
export function complaintProblem(order, now = new Date()) {
  const finishedAt = order.status === 'DELIVERED' ? order.delivered_at
    : order.status === 'CANCELLED' ? order.cancelled_at : null;
  if (!finishedAt) return 'NOT_FINISHED';
  const closesAt = new Date(finishedAt).getTime() + COMPLAINT_WINDOW_HOURS * 3_600_000;
  return now.getTime() > closesAt ? 'WINDOW_CLOSED' : null;
}
