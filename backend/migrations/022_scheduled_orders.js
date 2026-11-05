/**
 * Scheduled orders (spec-23).
 *
 *  - scheduled_for  the delivery slot the customer chose (15-minute steps);
 *  - release_at     when the release job hands it to the restaurant: the slot
 *                   minus the lead time (preparation, pickup and travel);
 *  - released_at    when it actually was. The accept timeout of a released
 *                   order counts from here, not from placed_at.
 *
 * The partial index is the release job's query: only SCHEDULED rows, by time.
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE orders
      ADD COLUMN scheduled_for timestamptz NULL,
      ADD COLUMN release_at    timestamptz NULL,
      ADD COLUMN released_at   timestamptz NULL,
      ADD CONSTRAINT chk_orders_schedule CHECK (
        (scheduled_for IS NULL AND release_at IS NULL)
        OR (scheduled_for IS NOT NULL AND release_at IS NOT NULL AND release_at <= scheduled_for)
      ),
      ADD CONSTRAINT chk_orders_scheduled_status CHECK (status <> 'SCHEDULED' OR scheduled_for IS NOT NULL)
  `);
  await knex.raw(`CREATE INDEX idx_orders_release ON orders (release_at) WHERE status = 'SCHEDULED'`);
}

export async function down(knex) {
  await knex.raw('DROP INDEX IF EXISTS idx_orders_release');
  await knex.raw(`
    ALTER TABLE orders
      DROP CONSTRAINT chk_orders_scheduled_status,
      DROP CONSTRAINT chk_orders_schedule,
      DROP COLUMN released_at,
      DROP COLUMN release_at,
      DROP COLUMN scheduled_for
  `);
}
