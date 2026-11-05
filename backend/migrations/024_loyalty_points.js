/**
 * Loyalty points (spec-24): earned when an order is delivered, redeemed for
 * wallet credit. Like the wallet, a balance on `wallets` plus an append-only
 * ledger that records the balance each entry left.
 *
 * An order earns once: the partial unique index makes a second EARNED row for
 * the same order impossible, however the delivery is retried (BR-LP2).
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE wallets
      ADD COLUMN points integer NOT NULL DEFAULT 0,
      ADD CONSTRAINT chk_wallets_points CHECK (points >= 0)
  `);
  await knex.raw(`
    CREATE TABLE loyalty_entries (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id       uuid NOT NULL REFERENCES wallets(user_id) ON DELETE CASCADE,
      kind          text NOT NULL,
      points        integer NOT NULL,
      balance_after integer NOT NULL,
      order_id      uuid NULL REFERENCES orders(id) ON DELETE SET NULL,
      created_at    timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_loyalty_entries_kind CHECK (kind IN ('EARNED','REDEEMED')),
      CONSTRAINT chk_loyalty_entries_points CHECK (points <> 0),
      CONSTRAINT chk_loyalty_entries_balance CHECK (balance_after >= 0)
    );
  `);
  await knex.raw('CREATE INDEX idx_loyalty_entries_user ON loyalty_entries (user_id, created_at DESC)');
  await knex.raw(`CREATE UNIQUE INDEX uq_loyalty_entries_earned ON loyalty_entries (order_id) WHERE kind = 'EARNED'`);
  await knex.raw(`CREATE TRIGGER trg_loyalty_entries_append_only BEFORE UPDATE OR DELETE ON loyalty_entries
    FOR EACH ROW EXECUTE FUNCTION wallet_entries_append_only()`);
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS loyalty_entries CASCADE');
  await knex.raw('ALTER TABLE wallets DROP CONSTRAINT chk_wallets_points, DROP COLUMN points');
}
