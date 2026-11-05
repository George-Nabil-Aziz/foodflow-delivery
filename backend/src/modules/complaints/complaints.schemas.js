import { z } from 'zod';
import { moneyAmount, paginationQuery, uuid } from '../../shared/validation/common.js';
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUSES } from './complaintRules.js';

export const openComplaintSchema = z.object({
  orderId: uuid,
  category: z.enum(COMPLAINT_CATEGORIES),
  description: z.string().trim().min(10, 'must be at least 10 characters').max(2000, 'must be at most 2000 characters'),
  orderItemIds: z.array(uuid).max(50).default([]),
});

export const complaintsQuery = paginationQuery.extend({
  status: z.enum(COMPLAINT_STATUSES).optional(),
});

export const adminComplaintsQuery = complaintsQuery.extend({
  category: z.enum(COMPLAINT_CATEGORIES).optional(),
  restaurantId: uuid.optional(),
  q: z.string().trim().min(1).max(60).optional(),
});

/** Support's answer is what the customer reads: required to close a complaint. */
const reply = z.string().trim().min(5, 'must be at least 5 characters').max(2000, 'must be at most 2000 characters');

export const resolveComplaintSchema = z.object({
  reply,
  refundAmount: moneyAmount({ min: 0, max: 99999.99 }).optional().nullable(),
});

export const rejectComplaintSchema = z.object({ reply });
