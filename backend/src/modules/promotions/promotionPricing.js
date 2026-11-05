import { money } from '../../shared/money.js';

/**
 * Promotion pricing (spec-22). Pure, so every amount is checkable by hand.
 *
 * `lines` are priced order or cart lines:
 *   { foodItemId, categoryId, unitPrice, quantity }
 * `subtotal` is the pre-discount subtotal of all of them.
 *
 *   PERCENT      round_half_up(eligible x value%), capped by max_discount_amount
 *   FIXED        min(value, eligible)
 *   BUY_X_GET_Y  of the promoted item's units, floor(n / (X + Y)) x Y are free,
 *                the cheapest units first (options can make units differ)
 *
 * "Eligible" is the subtotal of the lines the promotion targets: every line
 * when it lists no items and no categories, else lines whose item or whose
 * category is listed. Every amount is clamped to the subtotal (BR-PR3).
 */

/** Live at `now`: active, not disabled by an admin, inside its dates (BR-PR2). */
export function isLive(promotion, now = new Date()) {
  if (!promotion.is_active || promotion.disabled_by_admin) return false;
  if (promotion.starts_at && new Date(promotion.starts_at) > now) return false;
  if (promotion.ends_at && new Date(promotion.ends_at) <= now) return false;
  return true;
}

const targets = (promotion, line) => {
  const items = promotion.food_item_ids ?? [];
  const categories = promotion.category_ids ?? [];
  if (!items.length && !categories.length) return true;
  return items.includes(line.foodItemId) || (line.categoryId != null && categories.includes(line.categoryId));
};

const lineTotal = (l) => money.multiply(l.unitPrice, l.quantity);

/** The amount one promotion takes off these lines, as a 2-decimal string. */
export function promotionAmount(promotion, lines, subtotal) {
  if (!lines.length || money.compare(subtotal, promotion.min_subtotal ?? money.ZERO) < 0) return money.ZERO;

  let amount;
  if (promotion.kind === 'BUY_X_GET_Y') {
    if (!promotion.buy_item_id) return money.ZERO;
    const units = lines
      .filter((l) => l.foodItemId === promotion.buy_item_id)
      .flatMap((l) => Array.from({ length: l.quantity }, () => l.unitPrice))
      .sort((a, b) => money.compare(a, b));
    const bundle = promotion.buy_quantity + promotion.free_quantity;
    const free = Math.floor(units.length / bundle) * promotion.free_quantity;
    amount = free ? money.sum(units.slice(0, free)) : money.ZERO;
  } else {
    const eligibleLines = lines.filter((l) => targets(promotion, l));
    if (!eligibleLines.length) return money.ZERO;
    const eligible = money.sum(eligibleLines.map(lineTotal));
    if (promotion.kind === 'PERCENT') {
      amount = money.percentOf(eligible, promotion.value);
      if (promotion.max_discount_amount != null) amount = money.min(amount, promotion.max_discount_amount);
    } else {
      amount = money.min(money.format(promotion.value), eligible);
    }
  }
  return money.min(amount, subtotal);
}

/**
 * The best live promotion for these lines, or null when none takes anything
 * off. Ties go to the older promotion, so the choice is stable (BR-PR3).
 */
export function bestPromotion(promotions, lines, subtotal, now = new Date()) {
  let best = null;
  for (const promotion of promotions) {
    if (!isLive(promotion, now)) continue;
    const amount = promotionAmount(promotion, lines, subtotal);
    if (money.isZero(amount)) continue;
    if (!best || money.compare(amount, best.amount) > 0
      || (money.compare(amount, best.amount) === 0 && new Date(promotion.created_at) < new Date(best.promotion.created_at))) {
      best = { promotion, amount };
    }
  }
  return best;
}

/**
 * Promotion or code (BR-PR4): the customer gets whichever takes more off,
 * never both. On a tie the promotion is used and the code is kept for another
 * order. Returns 'PROMOTION', 'CODE' or null.
 */
export function chooseDiscount(promotionAmountValue, codeAmountValue) {
  const promo = promotionAmountValue ?? money.ZERO;
  const code = codeAmountValue ?? money.ZERO;
  if (money.isZero(promo) && money.isZero(code)) return null;
  return money.compare(promo, code) >= 0 ? 'PROMOTION' : 'CODE';
}
