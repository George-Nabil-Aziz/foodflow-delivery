/**
 * complaints, complaint_items (spec-25): a customer's complaint about one of
 * their orders, the lines it concerns, and how support answered it.
 *
 * One complaint per order (uq_complaints_order): a second problem with the
 * same order belongs in the same conversation. `refund_amount` is what was
 * credited to the customer's wallet on resolution (spec-24), never more than
 * the order's total (checked in the service against the order).
 */
export async function up(knex) {
  await knex.raw(`
    CREATE TABLE complaints (
      id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id          uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      customer_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id     uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      category          text NOT NULL,
      description       text NOT NULL,
      status            text NOT NULL DEFAULT 'OPEN',
      admin_reply       text NULL,
      refund_amount     numeric(10,2) NOT NULL DEFAULT 0,
      handled_by        uuid NULL REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at       timestamptz NULL,
      answered_at       timestamptz NULL,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_complaints_category CHECK (category IN ('MISSING_ITEM','WRONG_ITEM','QUALITY','LATE','OTHER')),
      CONSTRAINT chk_complaints_status CHECK (status IN ('OPEN','IN_REVIEW','RESOLVED','REJECTED')),
      CONSTRAINT chk_complaints_refund CHECK (refund_amount >= 0 AND (refund_amount = 0 OR status = 'RESOLVED')),
      CONSTRAINT chk_complaints_answer CHECK (status NOT IN ('RESOLVED','REJECTED') OR admin_reply IS NOT NULL)
    );
  `);
  await knex.raw('CREATE UNIQUE INDEX uq_complaints_order ON complaints (order_id)');
  await knex.raw('CREATE INDEX idx_complaints_queue ON complaints (status, created_at)');
  await knex.raw('CREATE INDEX idx_complaints_customer ON complaints (customer_user_id, created_at DESC)');
  await knex.raw('CREATE INDEX idx_complaints_restaurant ON complaints (restaurant_id, created_at DESC)');
  await knex.raw('CREATE TRIGGER trg_complaints_updated BEFORE UPDATE ON complaints FOR EACH ROW EXECUTE FUNCTION set_updated_at()');

  await knex.raw(`
    CREATE TABLE complaint_items (
      complaint_id  uuid NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      order_item_id uuid NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
      PRIMARY KEY (complaint_id, order_item_id)
    );
  `);
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS complaint_items');
  await knex.raw('DROP TABLE IF EXISTS complaints');
}
