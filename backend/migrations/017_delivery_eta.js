/**
 * Delivery ETA (spec-19). Each active order carries the time it is expected
 * at the customer's door, recomputed at every status change, and whether that
 * estimate is rough (a coordinate was missing, so travel time is a default).
 *
 * Nullable: orders placed before this migration have no estimate, and a
 * client shows nothing rather than a made-up time.
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE orders
      ADD COLUMN estimated_delivery_at timestamptz NULL,
      ADD COLUMN eta_is_rough boolean NOT NULL DEFAULT false
  `);
}

export async function down(knex) {
  await knex.raw(`
    ALTER TABLE orders
      DROP COLUMN eta_is_rough,
      DROP COLUMN estimated_delivery_at
  `);
}
