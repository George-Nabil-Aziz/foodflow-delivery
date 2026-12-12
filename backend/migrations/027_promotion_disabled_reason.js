/**
 * Why FoodFlow switched a promotion off (spec-22 BR-PR9). The reason is
 * already audited; keeping it on the promotion lets the owner read it too.
 */
export async function up(knex) {
  await knex.raw('ALTER TABLE promotions ADD COLUMN disabled_reason text');
}

export async function down(knex) {
  await knex.raw('ALTER TABLE promotions DROP COLUMN disabled_reason');
}
