import { config } from '../../config/index.js';
import { money } from '../../shared/money.js';
import { withTransaction } from '../../shared/db/transaction.js';
import { ValidationError } from '../../shared/errors/AppError.js';
import { toLimitOffset, paginationMeta } from '../../shared/http/pagination.js';
import * as repo from './wallet.repository.js';
import { creditForPoints, pointsForOrder, redemptionProblem, walletPortionProblem } from './walletRules.js';

/* ------------------------------------------------------------------ ledger */

/**
 * The one way money enters or leaves a wallet: lock the wallet, write the
 * entry with the balance it leaves, update the wallet - one transaction, so
 * the ledger and the balance cannot disagree (BR-WL1). A debit larger than
 * the balance is refused; the database would refuse it too.
 */
async function post(userId, { kind, amount, orderId = null, reason = null, createdBy = null }, trx) {
  const wallet = await repo.lockWallet(userId, trx);
  const balance = money.add(wallet.balance, amount);
  if (money.compare(balance, money.ZERO) < 0) {
    throw new ValidationError('WALLET_INSUFFICIENT_BALANCE', {
      details: [{ field: 'walletAmount', issue: `Your wallet holds ${wallet.balance}.`, balance: wallet.balance }],
    });
  }
  await repo.setBalance(userId, { balance }, trx);
  return repo.insertEntry({
    user_id: userId, kind, amount, balance_after: balance, order_id: orderId, reason, created_by: createdBy,
  }, trx);
}

/** Goodwill credit from an admin (audited by the caller in the same transaction). */
export const creditFromAdmin = (adminUserId, userId, { amount, reason }, trx) =>
  post(userId, { kind: 'ADMIN_CREDIT', amount: money.format(amount), reason, createdBy: adminUserId }, trx);

/** A complaint resolved with a refund to the wallet (spec-25). */
export const creditComplaintRefund = (userId, { amount, orderId, reason, createdBy }, trx) =>
  post(userId, { kind: 'COMPLAINT_REFUND', amount: money.format(amount), orderId, reason, createdBy }, trx);

/**
 * Takes the wallet part of an order at checkout (BR-WL4): checked against the
 * balance and the order total, inside the checkout transaction.
 */
export async function payForOrder(userId, { orderId, amount, total }, trx) {
  if (money.isZero(amount)) return null;
  const wallet = await repo.lockWallet(userId, trx);
  const problem = walletPortionProblem(amount, { balance: wallet.balance, total });
  if (problem) {
    throw new ValidationError(problem, {
      details: [{ field: 'walletAmount', issue: problem === 'WALLET_EXCEEDS_TOTAL'
        ? `The order total is ${total}.` : `Your wallet holds ${wallet.balance}.`, balance: wallet.balance, total }],
    });
  }
  return post(userId, { kind: 'ORDER_PAYMENT', amount: money.subtract(money.ZERO, amount), orderId }, trx);
}

/** What the wallet already gave back for a cancelled order, or 0.00. */
export async function returnedForOrder(orderId, trx) {
  const entry = await repo.findOrderEntry(orderId, 'ORDER_RETURN', trx);
  return entry ? money.format(entry.amount) : money.ZERO;
}

/**
 * Gives the wallet part of a cancelled order back (BR-WL5). Called inside the
 * cancellation transaction; at most once per order (unique index).
 */
export async function returnForOrder(userId, { orderId, amount }, trx) {
  if (money.isZero(amount ?? money.ZERO)) return null;
  if (await repo.findOrderEntry(orderId, 'ORDER_RETURN', trx)) return null;
  return post(userId, { kind: 'ORDER_RETURN', amount: money.format(amount), orderId }, trx);
}

/* ------------------------------------------------------------------ points */

/** Points for a delivered order, once (BR-LP1, BR-LP2). Inside the delivery transaction. */
export async function earnForOrder(order, trx) {
  const points = pointsForOrder(
    { subtotal: order.subtotal, discountAmount: order.discount_amount }, config.loyalty.egpPerPoint,
  );
  if (points === 0 || await repo.findEarned(order.id, trx)) return null;
  const wallet = await repo.lockWallet(order.customer_user_id, trx);
  const balance = wallet.points + points;
  await repo.setBalance(order.customer_user_id, { points: balance }, trx);
  return repo.insertPointsEntry(
    { user_id: order.customer_user_id, kind: 'EARNED', points, balance_after: balance, order_id: order.id }, trx,
  );
}

/** Turns points into wallet credit, both ledgers in one transaction (BR-LP3). */
export async function redeemPoints(userId, points) {
  const { redeemPoints: step, redeemValue } = config.loyalty;
  return withTransaction(async (trx) => {
    const wallet = await repo.lockWallet(userId, trx);
    const problem = redemptionProblem(points, wallet.points, step);
    if (problem) {
      throw new ValidationError('VALIDATION_ERROR', {
        details: [{ field: 'points', issue: problem, available: wallet.points, step }],
      });
    }
    const balance = wallet.points - points;
    await repo.setBalance(userId, { points: balance }, trx);
    await repo.insertPointsEntry({ user_id: userId, kind: 'REDEEMED', points: -points, balance_after: balance }, trx);
    await post(userId, { kind: 'POINTS_REDEMPTION', amount: creditForPoints(points, step, redeemValue),
      reason: `${points} points` }, trx);
    return getSummary(userId, trx);
  });
}

/* ------------------------------------------------------------------- reads */

const toEntryDto = (row) => ({
  id: row.id,
  kind: row.kind,
  amount: row.amount,
  balanceAfter: row.balance_after,
  orderId: row.order_id,
  reason: row.reason,
  createdAt: row.created_at,
});

const toPointsDto = (row) => ({
  id: row.id,
  kind: row.kind,
  points: row.points,
  balanceAfter: row.balance_after,
  orderId: row.order_id,
  createdAt: row.created_at,
});

/** Balance, points and the rates in force; an account without a wallet has zero of both. */
export async function getSummary(userId, trx) {
  const wallet = await repo.findWallet(userId, trx);
  const { egpPerPoint, redeemPoints: step, redeemValue } = config.loyalty;
  return {
    balance: money.format(wallet?.balance ?? money.ZERO),
    points: wallet?.points ?? 0,
    rates: { egpPerPoint, redeemPoints: step, redeemValue },
    // What the customer could redeem right now, in whole steps.
    redeemablePoints: Math.floor((wallet?.points ?? 0) / step) * step,
  };
}

export const getBalance = async (userId, trx) => (await getSummary(userId, trx)).balance;

export async function listEntries(userId, query) {
  const { limit, offset, page } = toLimitOffset(query);
  const rows = await repo.listEntries(userId, { limit, offset });
  return { data: rows.map(toEntryDto), meta: paginationMeta({ page, limit, total: rows[0]?.total_count ?? 0 }) };
}

export async function listPointsEntries(userId, query) {
  const { limit, offset, page } = toLimitOffset(query);
  const rows = await repo.listPointsEntries(userId, { limit, offset });
  return { data: rows.map(toPointsDto), meta: paginationMeta({ page, limit, total: rows[0]?.total_count ?? 0 }) };
}

/** An admin's view of one customer's wallet: the summary and the latest of both ledgers. */
export async function adminView(userId, trx) {
  const [summary, entries, points] = await Promise.all([
    getSummary(userId, trx),
    repo.listEntries(userId, { limit: 50, offset: 0 }, trx),
    repo.listPointsEntries(userId, { limit: 50, offset: 0 }, trx),
  ]);
  return { ...summary, entries: entries.map(toEntryDto), pointsEntries: points.map(toPointsDto) };
}

export const totalOutstanding = repo.totalOutstanding;
