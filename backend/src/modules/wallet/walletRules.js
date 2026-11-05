import { money } from '../../shared/money.js';

/**
 * Wallet and loyalty arithmetic (spec-24). Pure, so it is checkable by hand.
 *
 *   points earned  = floor((subtotal - discount_amount) / egpPerPoint)
 *   credit         = (points / redeemPoints) x redeemValue
 *
 * Points are earned on the food the customer paid for after discounts and
 * promotions - not on the delivery fee or tax (BR-LP1).
 */
export function pointsForOrder({ subtotal, discountAmount }, egpPerPoint) {
  const food = money.subtract(subtotal, discountAmount ?? money.ZERO);
  // Whole pounds only: a point is never earned on piastres.
  const pounds = Number(food.split('.')[0]);
  return pounds > 0 ? Math.floor(pounds / egpPerPoint) : 0;
}

/** Problems with a redemption, or null when it is allowed (BR-LP3). */
export function redemptionProblem(points, available, redeemPoints) {
  if (!Number.isInteger(points) || points <= 0) return 'must be a positive whole number';
  if (points % redeemPoints !== 0) return `must be a multiple of ${redeemPoints}`;
  if (points > available) return 'is more than you have';
  return null;
}

/** The wallet credit `points` buy. */
export const creditForPoints = (points, redeemPoints, redeemValue) =>
  money.multiply(redeemValue, points / redeemPoints);

/**
 * How much of an order's total the wallet pays: what was asked for, refused
 * rather than trimmed when it is more than the balance or the total (BR-WL4).
 */
export function walletPortionProblem(requested, { balance, total }) {
  if (money.compare(requested, balance) > 0) return 'WALLET_INSUFFICIENT_BALANCE';
  if (money.compare(requested, total) > 0) return 'WALLET_EXCEEDS_TOTAL';
  return null;
}
