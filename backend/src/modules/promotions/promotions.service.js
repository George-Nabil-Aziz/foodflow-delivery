import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors/AppError.js';
import { money } from '../../shared/money.js';
import { toLimitOffset, paginationMeta } from '../../shared/http/pagination.js';
import * as repo from './promotions.repository.js';
import { bestPromotion, isLive } from './promotionPricing.js';

/* ----------------------------------------------------------------- pricing */

/**
 * The best live promotion of a restaurant for these lines (spec-22), or null.
 * Read by the cart (to show it) and by insertOrder (to price the order).
 */
export async function bestForLines(restaurantId, lines, subtotal, trx, now = new Date()) {
  if (!restaurantId || !lines.length) return null;
  const candidates = await repo.listCandidates(restaurantId, trx);
  return bestPromotion(candidates, lines, subtotal, now);
}

/** The snapshot that outlives the promotion itself (BR-PR7). */
export function recordOnOrder({ orderId, promotion, amount }, trx) {
  return repo.insertOrderPromotion({
    order_id: orderId,
    promotion_id: promotion.id,
    name_snapshot: promotion.name,
    kind: promotion.kind,
    amount,
    funded_by: 'RESTAURANT',
  }, trx);
}

/** The promotion stored on an order, for its detail views. */
export async function getOrderPromotion(orderId, trx) {
  const row = await repo.findOrderPromotion(orderId, trx);
  return row ? { name: row.name_snapshot, kind: row.kind, amount: row.amount, fundedBy: row.funded_by } : null;
}

/** What a promotion is, in a short public form (cart and restaurant page). */
export const toPublicDto = (row) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  kind: row.kind,
  value: row.value,
  buyQuantity: row.buy_quantity,
  freeQuantity: row.free_quantity,
  endsAt: row.ends_at,
});

/** Live promotions of a restaurant, for its public page. */
export async function listLive(restaurantId, trx, now = new Date()) {
  return (await repo.listCandidates(restaurantId, trx)).filter((p) => isLive(p, now)).map(toPublicDto);
}

/* -------------------------------------------------------------------- dto */

const toDto = (row) => ({
  id: row.id,
  restaurant: { id: row.restaurant_id, name: row.restaurant_name ?? null },
  name: row.name,
  description: row.description,
  kind: row.kind,
  value: row.value,
  maxDiscountAmount: row.max_discount_amount,
  minSubtotal: row.min_subtotal,
  foodItemIds: row.food_item_ids ?? [],
  categoryIds: row.category_ids ?? [],
  buyItemId: row.buy_item_id,
  buyQuantity: row.buy_quantity,
  freeQuantity: row.free_quantity,
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  isActive: row.is_active,
  disabledByAdmin: row.disabled_by_admin,
  // The admin's reason, shown to the owner (BR-PR9).
  disabledReason: row.disabled_reason ?? null,
  state: row.state,
  stats: {
    usageCount: Number(row.usage_count ?? 0),
    totalDiscount: money.format(row.total_discount ?? money.ZERO),
  },
  createdAt: row.created_at,
});

/* ------------------------------------------------------------------ owner */

/**
 * Targets must be the owner's own live items and categories. An id from
 * another restaurant is refused with the same message as an unknown one, so
 * the form cannot be used to probe other menus (BR-PR8).
 */
async function assertTargets(restaurantId, input, trx) {
  const itemIds = [...new Set([...(input.foodItemIds ?? []), ...(input.buyItemId ? [input.buyItemId] : [])])];
  const categoryIds = [...new Set(input.categoryIds ?? [])];
  const owned = await repo.ownedTargets(restaurantId, { itemIds, categoryIds }, trx);
  const details = [];
  if (owned.items.length !== itemIds.length) details.push({ field: 'foodItemIds', issue: 'contains an item that is not on your menu' });
  if (owned.categories.length !== categoryIds.length) details.push({ field: 'categoryIds', issue: 'contains a category that is not on your menu' });
  if (details.length) throw new ValidationError('VALIDATION_ERROR', { details });
}

const toColumns = (input) => {
  const bxgy = input.kind === 'BUY_X_GET_Y';
  return {
    name: input.name,
    description: input.description ?? null,
    kind: input.kind,
    value: bxgy ? null : input.value,
    max_discount_amount: input.kind === 'PERCENT' ? (input.maxDiscountAmount ?? null) : null,
    min_subtotal: input.minSubtotal ?? money.ZERO,
    food_item_ids: bxgy ? [] : (input.foodItemIds ?? []),
    category_ids: bxgy ? [] : (input.categoryIds ?? []),
    buy_item_id: bxgy ? input.buyItemId : null,
    buy_quantity: bxgy ? input.buyQuantity : null,
    free_quantity: bxgy ? input.freeQuantity : null,
    starts_at: input.startsAt ?? null,
    ends_at: input.endsAt ?? null,
  };
};

/** One of the owner's promotions; another restaurant's is as unknown as a missing one. */
async function ownedOr404(restaurantId, id, trx) {
  const row = await repo.findById(id, trx);
  if (!row || row.restaurant_id !== restaurantId) throw new NotFoundError('RESOURCE_NOT_FOUND');
  return row;
}

export async function getForOwner(restaurantId, id, trx) {
  await ownedOr404(restaurantId, id, trx);
  return toDto(await repo.findWithStats(id, trx));
}

export async function listForOwner(restaurantId, query) {
  const { limit, offset, page } = toLimitOffset(query);
  const rows = await repo.listForRestaurant(restaurantId, { limit, offset });
  return { data: rows.map(toDto), meta: paginationMeta({ page, limit, total: rows[0]?.total_count ?? 0 }) };
}

export async function createForOwner(restaurantId, input, trx) {
  await assertTargets(restaurantId, input, trx);
  const row = await repo.insert(
    { restaurant_id: restaurantId, ...toColumns(input), is_active: input.isActive ?? true }, trx,
  );
  return getForOwner(restaurantId, row.id, trx);
}

/** Editing never changes an order already placed: orders keep their snapshot (BR-PR7). */
export async function updateForOwner(restaurantId, id, input, trx) {
  await ownedOr404(restaurantId, id, trx);
  await assertTargets(restaurantId, input, trx);
  await repo.update(id, toColumns(input), trx);
  return getForOwner(restaurantId, id, trx);
}

/** The owner's on/off switch. An admin's deactivation is not the owner's to undo (BR-PR9). */
export async function setActiveForOwner(restaurantId, id, isActive, trx) {
  const row = await ownedOr404(restaurantId, id, trx);
  if (isActive && row.disabled_by_admin) {
    throw new ConflictError('PROMOTION_DISABLED_BY_ADMIN', {
      details: [{ field: 'isActive', issue: 'FoodFlow switched this promotion off. Contact support to turn it back on.' }],
    });
  }
  await repo.update(id, { is_active: isActive }, trx);
  return getForOwner(restaurantId, id, trx);
}

/* ------------------------------------------------------------------ admin */

export async function adminList(query) {
  const { limit, offset, page } = toLimitOffset(query);
  const rows = await repo.adminList({ restaurantId: query.restaurantId, state: query.state, q: query.q, limit, offset });
  return { data: rows.map(toDto), meta: paginationMeta({ page, limit, total: rows[0]?.total_count ?? 0 }) };
}

/** Runs in the caller's transaction, so the admin's audit row commits with it. */
export async function adminDeactivate(id, reason, trx) {
  const row = await repo.findById(id, trx);
  if (!row) throw new NotFoundError('RESOURCE_NOT_FOUND');
  await repo.update(id, { is_active: false, disabled_by_admin: true, disabled_reason: reason }, trx);
  return toDto(await repo.findWithStats(id, trx));
}
