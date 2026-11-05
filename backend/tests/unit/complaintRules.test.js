import { describe, it, expect } from 'vitest';
import { canMoveComplaint, complaintProblem, COMPLAINT_STATUSES } from '../../src/modules/complaints/complaintRules.js';

const NOW = new Date('2026-11-05T12:00:00Z');
const hoursAgo = (h) => new Date(NOW.getTime() - h * 3_600_000);

describe('complaintProblem', () => {
  it('allows a delivered or cancelled order for 72 hours', () => {
    expect(complaintProblem({ status: 'DELIVERED', delivered_at: hoursAgo(1) }, NOW)).toBeNull();
    expect(complaintProblem({ status: 'DELIVERED', delivered_at: hoursAgo(72) }, NOW)).toBeNull();
    expect(complaintProblem({ status: 'CANCELLED', cancelled_at: hoursAgo(10) }, NOW)).toBeNull();
  });

  it('closes after 72 hours', () => {
    expect(complaintProblem({ status: 'DELIVERED', delivered_at: hoursAgo(72.01) }, NOW)).toBe('WINDOW_CLOSED');
    expect(complaintProblem({ status: 'CANCELLED', cancelled_at: hoursAgo(100) }, NOW)).toBe('WINDOW_CLOSED');
  });

  it.each(['SCHEDULED', 'PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'])(
    'refuses an order still %s',
    (status) => expect(complaintProblem({ status }, NOW)).toBe('NOT_FINISHED'),
  );
});

describe('the complaint workflow', () => {
  it('goes OPEN -> IN_REVIEW -> RESOLVED or REJECTED, and no other way', () => {
    const allowed = [];
    for (const from of COMPLAINT_STATUSES) {
      for (const to of COMPLAINT_STATUSES) if (canMoveComplaint(from, to)) allowed.push(`${from}->${to}`);
    }
    expect(allowed.sort()).toEqual(['IN_REVIEW->REJECTED', 'IN_REVIEW->RESOLVED', 'OPEN->IN_REVIEW']);
  });
});
