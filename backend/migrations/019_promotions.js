/**
 * promotions (spec-22): offers a restaurant runs on its own menu, applied
 * automatically - no code to type.
 *
 *  - PERCENT / FIXED off the subtotal, or off only the listed items and
 *    categories when `food_item_ids` / `category_ids` are not empty;
 *  - BUY_X_GET_Y on one item: of every X + Y units, Y are free.
 *
 * Targets are id arrays rather than join tables: they are read only with their
 * promotion, never queried from the item side, and an id that no longer
 * matches a live item simply matches nothing. `disabled_by_admin` is an
 * admin's deactivation, which the owner cannot undo (BR-PR9).
 */
export async function up(knex) {
  await knex.raw(`
    CREATE TABLE promotions (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      restaurant_id       uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      name                text NOT NULL,
      description         text NULL,
      kind                text NOT NULL,
      value               numeric(10,2) NULL,
      max_discount_amount numeric(10,2) NULL,
      min_subtotal        numeric(10,2) NOT NULL DEFAULT 0,
      food_item_ids       uuid[] NOT NULL DEFAULT '{}',
      category_ids        uuid[] NOT NULL DEFAULT '{}',
      buy_item_id         uuid NULL REFERENCES food_items(id) ON DELETE SET NULL,
      buy_quantity        integer NULL,
      free_quantity       integer NULL,
      starts_at           timestamptz NULL,
      ends_at             timestamptz NULL,
      is_active           boolean NOT NULL DEFAULT true,
      disabled_by_admin   boolean NOT NULL DEFAULT false,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_promotions_kind CHECK (kind IN ('PERCENT','FIXED','BUY_X_GET_Y')),
      CONSTRAINT chk_promotions_value CHECK (
        (kind = 'BUY_X_GET_Y' AND value IS NULL)
        OR (kind = 'PERCENT' AND value > 0 AND value <= 100)
        OR (kind = 'FIXED' AND value > 0)
      ),
      CONSTRAINT chk_promotions_cap CHECK (
        max_discount_amount IS NULL OR (kind = 'PERCENT' AND max_discount_amount > 0)
      ),
      CONSTRAINT chk_promotions_bxgy CHECK (
        (kind = 'BUY_X_GET_Y' AND buy_quantity BETWEEN 1 AND 20 AND free_quantity BETWEEN 1 AND 20)
        OR (kind <> 'BUY_X_GET_Y' AND buy_item_id IS NULL AND buy_quantity IS NULL AND free_quantity IS NULL)
      ),
      CONSTRAINT chk_promotions_min_subtotal CHECK (min_subtotal >= 0),
      CONSTRAINT chk_promotions_window CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at < ends_at)
    );
  `);
  await knex.raw('CREATE INDEX idx_promotions_restaurant ON promotions (restaurant_id, is_active)');
  await knex.raw('CREATE TRIGGER trg_promotions_updated BEFORE UPDATE ON promotions FOR EACH ROW EXECUTE FUNCTION set_updated_at()');
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS promotions CASCADE');
}
