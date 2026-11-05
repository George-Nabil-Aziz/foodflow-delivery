import { knex } from '../../shared/db/knex.js';

const db = (trx) => trx ?? knex;

/** A complaint with what every view needs from its order and people. */
const withOrder = (conn) => conn('complaints as c')
  .join('orders as o', 'o.id', 'c.order_id')
  .leftJoin('users as cu', 'cu.id', 'c.customer_user_id')
  .select(
    'c.*',
    'o.order_number',
    'o.restaurant_name_snapshot as restaurant_name',
    'o.total_amount as order_total',
    'o.status as order_status',
    'cu.full_name as customer_full_name',
    'cu.email as customer_email',
    conn.raw('count(*) OVER() AS total_count'),
  );

export function findById(id, trx) {
  return withOrder(db(trx)).where('c.id', id).first();
}

export function findForUpdate(id, trx) {
  return trx('complaints').where({ id }).forUpdate().first();
}

export function findByOrder(orderId, trx) {
  return db(trx)('complaints').where({ order_id: orderId }).first();
}

export async function insert(data, itemIds, trx) {
  const [row] = await trx('complaints').insert(data).returning('*');
  if (itemIds.length) {
    await trx('complaint_items').insert(itemIds.map((id) => ({ complaint_id: row.id, order_item_id: id })));
  }
  return row;
}

export async function update(id, patch, trx) {
  const [row] = await trx('complaints').where({ id }).update(patch).returning('*');
  return row;
}

/** The order lines a complaint names, with their snapshot names. */
export function listItems(complaintIds, trx) {
  if (!complaintIds.length) return Promise.resolve([]);
  return db(trx)('complaint_items as ci')
    .join('order_items as oi', 'oi.id', 'ci.order_item_id')
    .whereIn('ci.complaint_id', complaintIds)
    .select('ci.complaint_id', 'oi.id', 'oi.item_name_snapshot as name', 'oi.quantity');
}

export function list({ customerUserId, restaurantId, status, category, q, limit, offset }, trx) {
  const query = withOrder(db(trx)).orderBy('c.created_at', 'desc').limit(limit).offset(offset);
  if (customerUserId) query.where('c.customer_user_id', customerUserId);
  if (restaurantId) query.where('c.restaurant_id', restaurantId);
  if (status) query.where('c.status', status);
  if (category) query.where('c.category', category);
  if (q) {
    query.where((b) => b.whereILike('o.order_number', `%${q}%`)
      .orWhereILike('o.restaurant_name_snapshot', `%${q}%`)
      .orWhereILike('cu.full_name', `%${q}%`));
  }
  return query;
}
