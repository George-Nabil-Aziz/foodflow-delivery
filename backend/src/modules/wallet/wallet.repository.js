import { knex } from '../../shared/db/knex.js';

const db = (trx) => trx ?? knex;

/** The wallet row, created empty on first use, locked for the transaction. */
export async function lockWallet(userId, trx) {
  await trx.raw('INSERT INTO wallets (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING', [userId]);
  return trx('wallets').where({ user_id: userId }).forUpdate().first();
}

export function findWallet(userId, trx) {
  return db(trx)('wallets').where({ user_id: userId }).first();
}

export async function setBalance(userId, patch, trx) {
  const [row] = await trx('wallets').where({ user_id: userId }).update(patch).returning('*');
  return row;
}

export async function insertEntry(data, trx) {
  const [row] = await trx('wallet_entries').insert(data).returning('*');
  return row;
}

export async function insertPointsEntry(data, trx) {
  const [row] = await trx('loyalty_entries').insert(data).returning('*');
  return row;
}

export function findEarned(orderId, trx) {
  return db(trx)('loyalty_entries').where({ order_id: orderId, kind: 'EARNED' }).first();
}

export function findOrderEntry(orderId, kind, trx) {
  return db(trx)('wallet_entries').where({ order_id: orderId, kind }).first();
}

const page = (table, userId, { limit, offset }, trx) => db(trx)(table)
  .where({ user_id: userId })
  .select('*', db(trx).raw('count(*) OVER() AS total_count'))
  .orderBy('created_at', 'desc')
  .limit(limit)
  .offset(offset);

export const listEntries = (userId, opts, trx) => page('wallet_entries', userId, opts, trx);
export const listPointsEntries = (userId, opts, trx) => page('loyalty_entries', userId, opts, trx);

/** Credit customers hold but have not spent: a liability of the platform. */
export async function totalOutstanding(trx) {
  const row = await db(trx)('wallets').sum({ total: 'balance' }).first();
  return row?.total ?? '0.00';
}
