import { knex } from '../shared/db/knex.js';
import { logger } from '../shared/logger.js';
import * as orders from '../modules/orders/index.js';

/**
 * Releases scheduled orders to their restaurant when their time comes
 * (spec-23, SYSTEM actor). A card order goes only once it is paid; an unpaid
 * one is left for paymentTimeoutJob to cancel.
 */
export async function scheduledReleaseJob({ limit = 50 } = {}) {
  const { rows } = await knex.raw(
    `
    SELECT o.id FROM orders o
    LEFT JOIN payments p ON p.order_id = o.id
    WHERE o.status = 'SCHEDULED' AND o.release_at <= now()
      AND (o.payment_method <> 'CARD' OR p.status = 'PAID')
    ORDER BY o.release_at ASC LIMIT ?
    `,
    [limit],
  );

  let released = 0;
  for (const row of rows) {
    try {
      if (await orders.releaseScheduled(row.id)) released += 1;
    } catch (err) {
      // One bad order must not hold up the others.
      logger.error({ err, orderId: row.id }, 'scheduled release failed');
    }
  }
  if (rows.length) logger.info({ considered: rows.length, released }, 'scheduled release job');
  return { considered: rows.length, released };
}
