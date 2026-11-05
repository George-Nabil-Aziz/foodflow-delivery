import { knex } from '../../shared/db/knex.js';

const db = (trx) => trx ?? knex;

/** Derived, like a discount code's state, so it cannot drift from the dates. */
const STATE_SQL = `
  CASE
    WHEN p.disabled_by_admin THEN 'DISABLED'
    WHEN NOT p.is_active THEN 'INACTIVE'
    WHEN p.ends_at IS NOT NULL AND p.ends_at <= now() THEN 'EXPIRED'
    WHEN p.starts_at IS NOT NULL AND p.starts_at > now() THEN 'SCHEDULED'
    ELSE 'ACTIVE'
  END
`;

/** Uses and the total given away, from orders that were not cancelled. */
const USAGE_JOIN = `
  LEFT JOIN (
    SELECT op.promotion_id, count(*) AS usage_count, COALESCE(sum(op.amount), 0) AS total_discount
    FROM order_promotions op
    JOIN orders o ON o.id = op.order_id AND o.status <> 'CANCELLED'
    GROUP BY op.promotion_id
  ) u ON u.promotion_id = p.id
`;

const selectWithStats = (conn) => conn('promotions as p')
  .joinRaw(USAGE_JOIN)
  .leftJoin('restaurants as r', 'r.id', 'p.restaurant_id')
  .select(
    'p.*',
    'r.name as restaurant_name',
    conn.raw(`${STATE_SQL} AS state`),
    conn.raw('COALESCE(u.usage_count, 0) AS usage_count'),
    conn.raw('COALESCE(u.total_discount, 0) AS total_discount'),
    conn.raw('count(*) OVER() AS total_count'),
  );

export function findById(id, trx) {
  return db(trx)('promotions').where({ id }).first();
}

export function findWithStats(id, trx) {
  return selectWithStats(db(trx)).where('p.id', id).first();
}

/** Every promotion that could apply now: the caller decides with isLive. */
export function listCandidates(restaurantId, trx) {
  return db(trx)('promotions')
    .where({ restaurant_id: restaurantId, is_active: true, disabled_by_admin: false })
    .orderBy('created_at');
}

export function listForRestaurant(restaurantId, { limit, offset }, trx) {
  return selectWithStats(db(trx)).where('p.restaurant_id', restaurantId)
    .orderBy('p.created_at', 'desc').limit(limit).offset(offset);
}

export function adminList({ restaurantId, state, q, limit, offset }, trx) {
  const conn = db(trx);
  const query = selectWithStats(conn).orderBy('p.created_at', 'desc').limit(limit).offset(offset);
  if (restaurantId) query.where('p.restaurant_id', restaurantId);
  if (state) query.whereRaw(`${STATE_SQL} = ?`, [state]);
  if (q) query.where((b) => b.whereILike('p.name', `%${q}%`).orWhereILike('r.name', `%${q}%`));
  return query;
}

export async function insert(data, trx) {
  const [row] = await db(trx)('promotions').insert(data).returning('*');
  return row;
}

export async function update(id, patch, trx) {
  const [row] = await db(trx)('promotions').where({ id }).update(patch).returning('*');
  return row;
}

export async function insertOrderPromotion(data, trx) {
  const [row] = await db(trx)('order_promotions').insert(data).returning('*');
  return row;
}

export function findOrderPromotion(orderId, trx) {
  return db(trx)('order_promotions').where({ order_id: orderId }).first();
}

/** Items and categories that belong to the restaurant, among the given ids. */
export async function ownedTargets(restaurantId, { itemIds = [], categoryIds = [] }, trx) {
  const conn = db(trx);
  const [items, categories] = await Promise.all([
    itemIds.length
      ? conn('food_items').where({ restaurant_id: restaurantId }).whereIn('id', itemIds).whereNull('deleted_at').pluck('id')
      : [],
    categoryIds.length
      ? conn('menu_categories').where({ restaurant_id: restaurantId }).whereIn('id', categoryIds).whereNull('deleted_at').pluck('id')
      : [],
  ]);
  return { items, categories };
}
