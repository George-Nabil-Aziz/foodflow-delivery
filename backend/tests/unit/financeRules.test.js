import { describe, it, expect } from 'vitest';
import { orderLine, sumLines, buildReport, toCsv } from '../../src/modules/reports/financeRules.js';

const settings = { commissionRate: 0.15, driverPayMode: 'DELIVERY_FEE', driverPerDeliveryRate: '15.00' };
const order = (overrides = {}) => ({
  id: 'o1', order_number: 'FF-1', restaurant_id: 'r1', driver_user_id: 'd1', bucket: '2026-11-05',
  subtotal: '116.00', discount_amount: '0.00', delivery_fee: '12.00', tax_amount: '16.24', total_amount: '144.24',
  wallet_amount: '0.00', promotion_amount: null, code_amount: null, ...overrides,
});

describe('orderLine', () => {
  it('takes commission on food sales and pays the restaurant the rest', () => {
    expect(orderLine(order(), settings)).toMatchObject({
      grossFood: '116.00', restaurantPromotions: '0.00', platformDiscounts: '0.00',
      commissionBase: '116.00', commission: '17.40', netPayable: '98.60',
      deliveryFee: '12.00', tax: '16.24', gmv: '144.24', driverEarning: '12.00',
    });
  });

  it('takes a restaurant promotion off before commission', () => {
    const line = orderLine(order({ discount_amount: '11.60', promotion_amount: '11.60', total_amount: '131.01', tax_amount: '14.61' }), settings);
    expect(line).toMatchObject({ commissionBase: '104.40', commission: '15.66', netPayable: '88.74', restaurantPromotions: '11.60' });
  });

  it('leaves a platform-funded code out of the restaurant\'s figures', () => {
    const line = orderLine(order({ discount_amount: '11.60', code_amount: '11.60' }), settings);
    expect(line).toMatchObject({ commissionBase: '116.00', commission: '17.40', netPayable: '98.60', platformDiscounts: '11.60' });
  });

  it('rounds commission half-up', () => {
    // 0.15 x 10.10 = 1.515 -> 1.52.
    expect(orderLine(order({ subtotal: '10.10' }), settings).commission).toBe('1.52');
  });

  it('pays a flat rate per delivery when configured, and nothing without a driver', () => {
    expect(orderLine(order(), { ...settings, driverPayMode: 'PER_DELIVERY' }).driverEarning).toBe('15.00');
    expect(orderLine(order({ driver_user_id: null }), settings).driverEarning).toBe('0.00');
  });
});

describe('sumLines and buildReport', () => {
  const lines = [
    orderLine(order({ id: 'a' }), settings),
    orderLine(order({ id: 'b', restaurant_id: 'r2', subtotal: '76.00', bucket: '2026-11-06', driver_user_id: 'd2' }), settings),
    orderLine(order({ id: 'c', bucket: '2026-11-06' }), settings),
  ];

  it('adds every column', () => {
    expect(sumLines(lines)).toMatchObject({ orders: 3, grossFood: '308.00', commission: '46.20', netPayable: '261.80' });
    expect(sumLines([])).toMatchObject({ orders: 0, gmv: '0.00' });
  });

  it('reconciles: restaurants, series and drivers add up to the totals', () => {
    const report = buildReport(lines, { restaurantNames: new Map([['r1', 'Olive Grill']]) });
    const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key]), 0).toFixed(2);
    expect(sum(report.restaurants, 'grossFood')).toBe(report.totals.grossFood);
    expect(sum(report.restaurants, 'netPayable')).toBe(report.totals.netPayable);
    expect(sum(report.series, 'gmv')).toBe(report.totals.gmv);
    expect(sum(report.drivers, 'earnings')).toBe(report.totals.driverEarning);
    expect(report.series.map((s) => s.period)).toEqual(['2026-11-05', '2026-11-06']);
    expect(report.restaurants[0]).toMatchObject({ restaurantId: 'r1', name: 'Olive Grill', orders: 2 });
  });
});

describe('toCsv', () => {
  const columns = [{ key: 'name', label: 'Restaurant' }, { key: 'amount', label: 'Amount' }];

  it('writes a header and CRLF rows, quoting where needed', () => {
    expect(toCsv(columns, [{ name: 'Olive, "Grill"', amount: '12.50' }]))
      .toBe('Restaurant,Amount\r\n"Olive, ""Grill""",12.50\r\n');
  });

  it('defuses spreadsheet formulas but keeps negative numbers', () => {
    expect(toCsv(columns, [{ name: '=HYPERLINK("x")', amount: '-5.00' }]))
      .toBe('Restaurant,Amount\r\n"\'=HYPERLINK(""x"")",-5.00\r\n');
    expect(toCsv(columns, [{ name: '@SUM(A1)', amount: null }])).toBe("Restaurant,Amount\r\n'@SUM(A1),\r\n");
  });
});
