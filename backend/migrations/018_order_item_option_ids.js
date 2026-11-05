/**
 * Reorder (spec-21). An order line's options were snapshotted by name only,
 * which is right for history but cannot say WHICH live option was chosen once
 * an option is renamed. Each chosen option now also records its id.
 *
 * Nullable with ON DELETE SET NULL: options are soft-deleted, so the id
 * normally survives; older orders have none and are matched by name. The
 * snapshot columns stay the record of what was bought (BR-O1).
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE order_item_options
      ADD COLUMN option_id uuid NULL REFERENCES item_options(id) ON DELETE SET NULL
  `);
}

export async function down(knex) {
  await knex.raw('ALTER TABLE order_item_options DROP COLUMN option_id');
}
