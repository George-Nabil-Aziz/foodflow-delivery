import { money } from '../../shared/money.js';

/**
 * Financial reports (spec-26), the pure part. Every figure is computed from
 * the order's own snapshot columns - never from live menu prices - per order,
 * then summed, so a restaurant's statement, the restaurant table and the
 * platform totals are the same numbers added up differently (BR-FR1, BR-FR2).
 *
 * Per delivered order:
 *   grossFood            = subtotal
 *   restaurantPromotions = order_promotions.amount   (funded by the restaurant)
 *   platformDiscounts    = order_discounts.amount    (codes, funded by FoodFlow)
 *   commissionBase       = grossFood - restaurantPromotions
 *   commission           = round_half_up(commissionBase x rate)
 *   netPayable           = commissionBase - commission
 *   driverEarning        = delivery_fee, or the flat rate per delivery
 *
 * A code is FoodFlow's discount, so the restaurant is paid as if there had been
 * none; a promotion is the restaurant's, so it comes off before commission.
 *
 * `order` fields are the database's NUMERIC strings:
 *   { id, restaurant_id, restaurant_name, driver_user_id, bucket, subtotal,
 *     discount_amount, delivery_fee, tax_amount, total_amount, wallet_amount,
 *     promotion_amount, code_amount }
 */
export function orderLine(order, { commissionRate, driverPayMode, driverPerDeliveryRate }) {
  const grossFood = money.format(order.subtotal);
  const restaurantPromotions = money.format(order.promotion_amount ?? money.ZERO);
  const platformDiscounts = money.format(order.code_amount ?? money.ZERO);
  const commissionBase = money.subtract(grossFood, restaurantPromotions);
  const commission = money.percentOf(commissionBase, (commissionRate * 100).toFixed(2));
  const driverEarning = !order.driver_user_id ? money.ZERO
    : driverPayMode === 'PER_DELIVERY' ? money.format(driverPerDeliveryRate) : money.format(order.delivery_fee);
  return {
    orderId: order.id,
    orderNumber: order.order_number,
    bucket: order.bucket,
    restaurantId: order.restaurant_id,
    driverUserId: order.driver_user_id ?? null,
    grossFood,
    restaurantPromotions,
    platformDiscounts,
    commissionBase,
    commission,
    netPayable: money.subtract(commissionBase, commission),
    deliveryFee: money.format(order.delivery_fee),
    tax: money.format(order.tax_amount),
    gmv: money.format(order.total_amount),
    walletUsed: money.format(order.wallet_amount ?? money.ZERO),
    driverEarning,
  };
}

const SUMMED = [
  'grossFood', 'restaurantPromotions', 'platformDiscounts', 'commissionBase', 'commission', 'netPayable',
  'deliveryFee', 'tax', 'gmv', 'walletUsed', 'driverEarning',
];

/** Adds up lines into one row: an order count and every money column. */
export function sumLines(lines) {
  const row = { orders: lines.length };
  for (const key of SUMMED) row[key] = lines.length ? money.sum(lines.map((l) => l[key])) : money.ZERO;
  return row;
}

const groupBy = (lines, key) => {
  const groups = new Map();
  for (const line of lines) {
    const k = line[key];
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(line);
  }
  return groups;
};

/**
 * The whole report from priced lines: totals, a series by period, one row per
 * restaurant and per driver. `names` maps restaurant and driver ids to names.
 */
export function buildReport(lines, { restaurantNames = new Map(), driverNames = new Map(), driverPayMode } = {}) {
  const totals = sumLines(lines);
  const series = [...groupBy(lines, 'bucket')].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([bucket, group]) => ({ period: bucket, ...sumLines(group) }));
  const restaurants = [...groupBy(lines, 'restaurantId')].map(([id, group]) => {
    const row = sumLines(group);
    return {
      restaurantId: id,
      name: restaurantNames.get(id) ?? null,
      orders: row.orders,
      grossFood: row.grossFood,
      restaurantPromotions: row.restaurantPromotions,
      platformDiscounts: row.platformDiscounts,
      commissionBase: row.commissionBase,
      commission: row.commission,
      netPayable: row.netPayable,
    };
  }).sort((a, b) => money.compare(b.grossFood, a.grossFood));
  const drivers = [...groupBy(lines.filter((l) => l.driverUserId), 'driverUserId')].map(([id, group]) => {
    const row = sumLines(group);
    return { driverUserId: id, name: driverNames.get(id) ?? null, deliveries: row.orders, deliveryFees: row.deliveryFee, earnings: row.driverEarning };
  }).sort((a, b) => b.deliveries - a.deliveries);
  return { totals, series, restaurants, drivers, driverPayMode };
}

/**
 * CSV for spreadsheets. Fields are quoted when needed, and a field that a
 * spreadsheet would run as a formula (=, +, -, @) is prefixed with a quote
 * mark - except plain numbers, which must stay numbers (BR-FR6).
 */
export function toCsv(columns, rows) {
  const cell = (value) => {
    let s = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map((c) => cell(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => cell(r[c.key])).join(','));
  return `${[header, ...body].join('\r\n')}\r\n`;
}
