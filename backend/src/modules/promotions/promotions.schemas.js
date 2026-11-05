import { z } from 'zod';
import { moneyAmount, paginationQuery, uuid } from '../../shared/validation/common.js';

export const PROMOTION_KINDS = ['PERCENT', 'FIXED', 'BUY_X_GET_Y'];
export const PROMOTION_STATES = ['ACTIVE', 'INACTIVE', 'EXPIRED', 'SCHEDULED', 'DISABLED'];

/**
 * A promotion as the owner writes it (spec-22). The kind decides which fields
 * matter; a field that does not belong to the kind is refused rather than
 * silently ignored, so the owner is never shown an offer that does not do
 * what the form said.
 */
export const promotionSchema = z.object({
  name: z.string().trim().min(3, 'must be at least 3 characters').max(80, 'must be at most 80 characters'),
  description: z.string().trim().max(300).optional().nullable(),
  kind: z.enum(PROMOTION_KINDS),
  value: moneyAmount({ min: 0, exclusiveMin: true, max: 99999.99 }).optional().nullable(),
  maxDiscountAmount: moneyAmount({ min: 0, exclusiveMin: true, max: 99999.99 }).optional().nullable(),
  minSubtotal: moneyAmount({ min: 0, max: 99999.99 }).default('0.00'),
  foodItemIds: z.array(uuid).max(50).default([]),
  categoryIds: z.array(uuid).max(50).default([]),
  buyItemId: uuid.optional().nullable(),
  buyQuantity: z.number().int().min(1).max(20).optional().nullable(),
  freeQuantity: z.number().int().min(1).max(20).optional().nullable(),
  startsAt: z.coerce.date().optional().nullable(),
  endsAt: z.coerce.date().optional().nullable(),
  isActive: z.boolean().default(true),
}).superRefine((v, ctx) => {
  const bad = (path, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  if (v.kind === 'BUY_X_GET_Y') {
    if (!v.buyItemId) bad('buyItemId', 'is required for buy X get Y');
    if (!v.buyQuantity) bad('buyQuantity', 'is required for buy X get Y');
    if (!v.freeQuantity) bad('freeQuantity', 'is required for buy X get Y');
    if (v.value != null) bad('value', 'is not used by buy X get Y');
    if (v.foodItemIds.length || v.categoryIds.length) bad('foodItemIds', 'buy X get Y applies to its one item only');
  } else {
    if (v.value == null) bad('value', 'is required');
    if (v.kind === 'PERCENT' && v.value != null && Number(v.value) > 100) bad('value', 'must be at most 100 for a percentage');
    if (v.buyItemId || v.buyQuantity || v.freeQuantity) bad('buyItemId', 'is only for buy X get Y');
  }
  if (v.kind !== 'PERCENT' && v.maxDiscountAmount != null) bad('maxDiscountAmount', 'is only for a percentage');
  if (v.startsAt && v.endsAt && v.startsAt >= v.endsAt) bad('endsAt', 'must be after the start');
});

export const promotionActiveSchema = z.object({ isActive: z.boolean() });

export const ownerPromotionsQuery = paginationQuery;

export const adminPromotionsQuery = paginationQuery.extend({
  restaurantId: uuid.optional(),
  state: z.enum(PROMOTION_STATES).optional(),
  q: z.string().trim().min(1).max(60).optional(),
});
