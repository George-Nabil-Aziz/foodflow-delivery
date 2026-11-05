/**
 * order_promotions (spec-22): the promotion an order was priced with. Like
 * order_discounts it copies what matters - the name and the amount - because
 * the promotion may later be edited or switched off (BR-PR7).
 *
 * The amount is already inside orders.discount_amount (an order gets the
 * better of a promotion and a code, never both: BR-PR4), so chk_orders_totals
 * is unchanged. `funded_by` records who pays for it, for the financial
 * reports: a restaurant's own promotion is always RESTAURANT.
 */
export async function up(knex) {
  await knex.raw(`
    CREATE TABLE order_promotions (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id       uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      promotion_id   uuid NULL REFERENCES promotions(id) ON DELETE SET NULL,
      name_snapshot  text NOT NULL,
      kind           text NOT NULL,
      amount         numeric(10,2) NOT NULL,
      funded_by      text NOT NULL DEFAULT 'RESTAURANT',
      created_at     timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_order_promotions_amount CHECK (amount > 0),
      CONSTRAINT chk_order_promotions_funded_by CHECK (funded_by IN ('RESTAURANT','PLATFORM'))
    );
  `);
  await knex.raw('CREATE UNIQUE INDEX uq_order_promotions_order ON order_promotions (order_id)');
  await knex.raw('CREATE INDEX idx_order_promotions_promotion ON order_promotions (promotion_id)');
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS order_promotions CASCADE');
}
