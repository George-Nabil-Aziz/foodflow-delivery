import { config } from '../../config/index.js';
import * as repo from './reports.repository.js';
import * as wallet from '../wallet/index.js';
import { buildReport, orderLine, sumLines, toCsv } from './financeRules.js';

/** The settings a report was computed with, returned with it so a figure can be checked. */
const settings = () => ({
  currency: 'EGP',
  timezone: config.platformTimezone,
  commissionRate: config.finance.commissionRate,
  driverPayMode: config.finance.driverPayMode,
  driverPerDeliveryRate: config.finance.driverPerDeliveryRate,
});

async function linesFor({ from, to, groupBy }, restaurantId = null) {
  const orders = await repo.deliveredOrders({ from, to, groupBy, zone: config.platformTimezone, restaurantId });
  return { orders, lines: orders.map((o) => orderLine(o, config.finance)) };
}

/**
 * The platform's financial report for a period (spec-26): totals, a series by
 * day, week or month, a row per restaurant and per driver, and what went back
 * to customers. Everything is summed from per-order lines (BR-FR2).
 */
export async function platformReport(query) {
  const zone = config.platformTimezone;
  const { orders, lines } = await linesFor(query);
  const driverIds = [...new Set(lines.map((l) => l.driverUserId).filter(Boolean))];
  const [names, refunds, cancelled, outstanding] = await Promise.all([
    repo.driverNames(driverIds),
    repo.refunds({ ...query, zone }),
    repo.cancelledCount({ ...query, zone }),
    wallet.walletOutstanding(),
  ]);
  const report = buildReport(lines, {
    restaurantNames: new Map(orders.map((o) => [o.restaurant_id, o.restaurant_name])),
    driverNames: names,
    driverPayMode: config.finance.driverPayMode,
  });
  return {
    period: { from: query.from, to: query.to, groupBy: query.groupBy },
    settings: settings(),
    totals: {
      ...report.totals,
      cancelledOrders: cancelled,
      cardRefunds: refunds.card,
      walletRefunds: refunds.wallet,
      walletGoodwill: refunds.goodwill,
      // A balance today, not a figure for the period: what customers hold unspent.
      walletOutstanding: outstanding,
    },
    series: report.series,
    restaurants: report.restaurants,
    drivers: report.drivers,
  };
}

/** One restaurant's statement: its totals, its series and every order line (BR-FR5). */
export async function restaurantStatement(restaurantId, query) {
  const { orders, lines } = await linesFor(query, restaurantId);
  const report = buildReport(lines);
  const numbers = new Map(orders.map((o) => [o.id, o]));
  return {
    period: { from: query.from, to: query.to, groupBy: query.groupBy },
    settings: { currency: 'EGP', timezone: config.platformTimezone, commissionRate: config.finance.commissionRate },
    totals: sumLines(lines),
    series: report.series,
    orders: lines.map((l) => ({
      orderId: l.orderId,
      orderNumber: l.orderNumber,
      deliveredAt: numbers.get(l.orderId).delivered_at,
      grossFood: l.grossFood,
      restaurantPromotions: l.restaurantPromotions,
      commissionBase: l.commissionBase,
      commission: l.commission,
      netPayable: l.netPayable,
    })),
  };
}

/* -------------------------------------------------------------------- csv */

/** "YYYY-MM-DD HH:mm" on the platform's clock: the day a CSV row belongs to (BR-FR3). */
const csvTime = (at) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: config.platformTimezone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(at));

const COLUMNS = {
  restaurants: [
    { key: 'name', label: 'Restaurant' }, { key: 'orders', label: 'Orders' },
    { key: 'grossFood', label: 'Gross food sales' }, { key: 'restaurantPromotions', label: 'Promotions (restaurant-funded)' },
    { key: 'platformDiscounts', label: 'Discount codes (platform-funded)' }, { key: 'commissionBase', label: 'Commission base' },
    { key: 'commission', label: 'Commission' }, { key: 'netPayable', label: 'Net payable' },
  ],
  drivers: [
    { key: 'name', label: 'Driver' }, { key: 'deliveries', label: 'Deliveries' },
    { key: 'deliveryFees', label: 'Delivery fees' }, { key: 'earnings', label: 'Earnings' },
  ],
  series: [
    { key: 'period', label: 'Period' }, { key: 'orders', label: 'Orders' }, { key: 'gmv', label: 'GMV' },
    { key: 'grossFood', label: 'Gross food sales' }, { key: 'commission', label: 'Commission' },
    { key: 'deliveryFee', label: 'Delivery fees' }, { key: 'tax', label: 'Tax' },
    { key: 'walletUsed', label: 'Paid from wallets' },
  ],
  orders: [
    { key: 'orderNumber', label: 'Order' }, { key: 'deliveredAt', label: 'Delivered at' },
    { key: 'grossFood', label: 'Gross food sales' }, { key: 'restaurantPromotions', label: 'Promotions' },
    { key: 'commissionBase', label: 'Commission base' }, { key: 'commission', label: 'Commission' },
    { key: 'netPayable', label: 'Net payable' },
  ],
};

// Every restaurant's orders in one file: each row says whose it is.
const PLATFORM_ORDER_COLUMNS = [
  COLUMNS.orders[0], { key: 'restaurant', label: 'Restaurant' }, ...COLUMNS.orders.slice(1),
  { key: 'walletUsed', label: 'Paid from wallets' },
];

/** Column names for a reader in Arabic; the figures and names stay as they are. */
const ARABIC = {
  Restaurant: 'المطعم',
  Orders: 'الطلبات',
  'Gross food sales': 'إجمالي مبيعات الطعام',
  'Promotions (restaurant-funded)': 'العروض (يمولها المطعم)',
  'Discount codes (platform-funded)': 'أكواد الخصم (تمولها المنصة)',
  'Commission base': 'أساس العمولة',
  Commission: 'العمولة',
  'Net payable': 'صافي المستحق',
  Driver: 'السائق',
  Deliveries: 'التوصيلات',
  'Delivery fees': 'رسوم التوصيل',
  Earnings: 'الأرباح',
  Period: 'الفترة',
  GMV: 'إجمالي قيمة الطلبات',
  Tax: 'الضريبة',
  'Paid from wallets': 'المدفوع من المحافظ',
  Order: 'الطلب',
  'Delivered at': 'وقت التوصيل',
  Promotions: 'العروض',
};

const named = (columns, lang) => (lang === 'ar'
  ? columns.map((c) => ({ ...c, label: ARABIC[c.label] ?? c.label }))
  : columns);

export async function platformCsv(query) {
  const section = query.section;
  if (section === 'orders') {
    const { orders, lines } = await linesFor(query);
    const byId = new Map(orders.map((o) => [o.id, o]));
    return toCsv(named(PLATFORM_ORDER_COLUMNS, query.lang), lines.map((l) => ({
      ...l,
      restaurant: byId.get(l.orderId).restaurant_name,
      deliveredAt: csvTime(byId.get(l.orderId).delivered_at),
    })));
  }
  const report = await platformReport(query);
  return toCsv(named(COLUMNS[section], query.lang), report[section]);
}

export async function statementCsv(restaurantId, query) {
  const statement = await restaurantStatement(restaurantId, query);
  return toCsv(named(COLUMNS.orders, query.lang), statement.orders.map((o) => ({
    ...o, deliveredAt: csvTime(o.deliveredAt),
  })));
}
