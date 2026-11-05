/**
 * Wallet (spec-24): a customer's EGP balance and the append-only ledger it is
 * made of.
 *
 * `wallets.balance` is kept consistent with the ledger in the same
 * transaction, under a row lock on the wallet: every entry stores the balance
 * it left (`balance_after`), so the last entry always equals the wallet. The
 * ledger cannot be edited or deleted - a correction is a new entry - and a
 * trigger refuses anything else, whoever asks (BR-WL1).
 */
export async function up(knex) {
  await knex.raw(`
    CREATE TABLE wallets (
      user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      balance    numeric(10,2) NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_wallets_balance CHECK (balance >= 0)
    );
  `);
  await knex.raw('CREATE TRIGGER trg_wallets_updated BEFORE UPDATE ON wallets FOR EACH ROW EXECUTE FUNCTION set_updated_at()');

  await knex.raw(`
    CREATE TABLE wallet_entries (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id       uuid NOT NULL REFERENCES wallets(user_id) ON DELETE CASCADE,
      kind          text NOT NULL,
      amount        numeric(10,2) NOT NULL,
      balance_after numeric(10,2) NOT NULL,
      order_id      uuid NULL REFERENCES orders(id) ON DELETE SET NULL,
      reason        text NULL,
      created_by    uuid NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at    timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_wallet_entries_kind CHECK (kind IN (
        'ADMIN_CREDIT','COMPLAINT_REFUND','ORDER_PAYMENT','ORDER_RETURN','POINTS_REDEMPTION'
      )),
      CONSTRAINT chk_wallet_entries_amount CHECK (amount <> 0),
      CONSTRAINT chk_wallet_entries_balance CHECK (balance_after >= 0)
    );
  `);
  await knex.raw('CREATE INDEX idx_wallet_entries_user ON wallet_entries (user_id, created_at DESC)');
  await knex.raw('CREATE INDEX idx_wallet_entries_order ON wallet_entries (order_id) WHERE order_id IS NOT NULL');
  // One payment from and one return to the wallet per order, at most.
  await knex.raw(`CREATE UNIQUE INDEX uq_wallet_entries_order_kind ON wallet_entries (order_id, kind)
    WHERE kind IN ('ORDER_PAYMENT','ORDER_RETURN')`);

  await knex.raw(`
    CREATE OR REPLACE FUNCTION wallet_entries_append_only() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'wallet_entries is append-only';
    END;
    $$ LANGUAGE plpgsql;
  `);
  await knex.raw(`CREATE TRIGGER trg_wallet_entries_append_only BEFORE UPDATE OR DELETE ON wallet_entries
    FOR EACH ROW EXECUTE FUNCTION wallet_entries_append_only()`);
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS wallet_entries CASCADE');
  await knex.raw('DROP FUNCTION IF EXISTS wallet_entries_append_only()');
  await knex.raw('DROP TABLE IF EXISTS wallets CASCADE');
}
