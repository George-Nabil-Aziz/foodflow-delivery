/**
 * Paying with the wallet (spec-24): how much of an order's total came from
 * the customer's wallet. `total_amount` stays what the order costs, so
 * chk_orders_totals is unchanged; what the card or the driver collects is
 * total_amount - wallet_amount.
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE orders
      ADD COLUMN wallet_amount numeric(10,2) NOT NULL DEFAULT 0,
      ADD CONSTRAINT chk_orders_wallet CHECK (wallet_amount >= 0 AND wallet_amount <= total_amount)
  `);
}

export async function down(knex) {
  await knex.raw('ALTER TABLE orders DROP CONSTRAINT chk_orders_wallet, DROP COLUMN wallet_amount');
}
