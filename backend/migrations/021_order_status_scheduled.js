/**
 * Scheduled orders (spec-23): the SCHEDULED order status, for an order placed
 * now and released to the restaurant later.
 *
 * On its own because a new enum value cannot be used in the transaction that
 * adds it; migration 022 indexes on it. It goes first in the type's order, as
 * it is the earliest status an order can have.
 */
/**
 * Outside a transaction: otherwise knex runs this and 022 in one batch
 * transaction, and PostgreSQL refuses 022's use of the value as "unsafe".
 */
export const config = { transaction: false };

export async function up(knex) {
  await knex.raw(`ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'SCHEDULED' BEFORE 'PENDING'`);
}

/** PostgreSQL cannot drop an enum value; the value is left in place, unused. */
export async function down() {}
