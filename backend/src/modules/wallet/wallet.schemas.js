import { z } from 'zod';
import { moneyAmount, paginationQuery } from '../../shared/validation/common.js';

export const walletEntriesQuery = paginationQuery;

export const redeemSchema = z.object({
  points: z.number().int('must be a whole number').positive('must be positive'),
});

/** An admin's goodwill credit (spec-24): an amount and a reason that is audited. */
export const adminCreditSchema = z.object({
  amount: moneyAmount({ min: 0, exclusiveMin: true, max: 5000 }),
  reason: z.string().trim().min(5, 'must be at least 5 characters').max(300, 'must be at most 300 characters'),
});
