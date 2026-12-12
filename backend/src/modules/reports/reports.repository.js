import { knex } from '../../shared/db/knex.js';

/**
 * Read-only queries over order snapshots for the financial reports (spec-26),
 * in the style of the admin statistics: aggregation SQL, uncached.
 *
 * A period is a range of calendar days in the platform time zone: from the
 * start of `from` to the end of `to`. An order belongs to the period in which
 * it was DELIVERED (BR-FR3).
 */
const rows = (sql, bindings) => knex.raw(sql, bindings).then((r) => r.rows);

const window = (column) => `${column} >= (?::date)::timestamp AT TIME ZONE ?
  AND ${column} < ((?::date + 1)::timestamp AT TIME ZONE ?)`;
const windowArgs = ({ from, to, zone }) => [from, zone, to, zone];

/**
 * How a series row is named: a day, an ISO week (Monday start) or a month, so
 * a week or month row cannot be read as one day (FR-26.6). Each sorts as text.
 */
const BUCKET_LABEL = { day: 'YYYY-MM-DD', week: 'IYYY-"W"IW', month: 'YYYY-MM' };

/** Delivered orders with the snapshot figures every report line is built from. */
export function deliveredOrders({ from, to, zone, groupBy, restaurantId = null }) {
  return rows(
    `
    SELECT o.id, o.order_number, o.restaurant_id, o.restaurant_name_snapshot AS restaurant_name, o.driver_user_id,
           o.subtotal, o.discount_amount, o.delivery_fee, o.tax_amount, o.total_amount, o.wallet_amount,
           op.amount AS promotion_amount, od.amount AS code_amount, o.delivered_at,
           to_char(date_trunc(?, o.delivered_at AT TIME ZONE ?), ?) AS bucket
    FROM orders o
    LEFT JOIN order_promotions op ON op.order_id = o.id
    LEFT JOIN order_discounts od ON od.order_id = o.id
    WHERE o.status = 'DELIVERED' AND ${window('o.delivered_at')}
      AND (?::uuid IS NULL OR o.restaurant_id = ?::uuid)
    ORDER BY o.delivered_at, o.id
    `,
    [groupBy, zone, BUCKET_LABEL[groupBy], ...windowArgs({ from, to, zone }), restaurantId, restaurantId],
  );
}

/** Money that went back to customers in the period, by where it went. */
export async function refunds({ from, to, zone }) {
  const [card] = await rows(
    `SELECT COALESCE(sum(refunded_amount), 0.00) AS amount FROM payments
     WHERE status = 'REFUNDED' AND ${window('refunded_at')}`,
    windowArgs({ from, to, zone }),
  );
  const [wallet] = await rows(
    `SELECT COALESCE(sum(amount) FILTER (WHERE kind = 'COMPLAINT_REFUND'), 0.00) AS complaint_refunds,
            COALESCE(sum(amount) FILTER (WHERE kind = 'ADMIN_CREDIT'), 0.00) AS goodwill_credits
     FROM wallet_entries WHERE ${window('created_at')}`,
    windowArgs({ from, to, zone }),
  );
  return { card: card.amount, wallet: wallet.complaint_refunds, goodwill: wallet.goodwill_credits };
}

export async function cancelledCount({ from, to, zone }) {
  const [row] = await rows(
    `SELECT count(*) AS n FROM orders WHERE status = 'CANCELLED' AND ${window('cancelled_at')}`,
    windowArgs({ from, to, zone }),
  );
  return Number(row.n);
}

export async function driverNames(ids) {
  if (!ids.length) return new Map();
  const found = await knex('users').whereIn('id', ids).select('id', 'full_name');
  return new Map(found.map((u) => [u.id, u.full_name]));
}
