import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { knex, resetDatabase } from '../helpers/db.js';
import {
  makeUser, makeAddress, makeStockedRestaurant, makeCart, makeDriver, makeOrder, authHeader,
} from '../helpers/factories.js';
import { config } from '../../src/config/index.js';

beforeEach(async () => { await resetDatabase(); });

/** Today's date in the platform time zone, as the report reads periods. */
const dayOf = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: config.platformTimezone }).format(date);
const today = () => dayOf(new Date());
const EARLIER = new Date(Date.now() - 90 * 86_400_000);
const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key] ?? 0), 0).toFixed(2);

/**
 * Three delivered orders today, priced by the real checkout:
 *  A1  Olive Grill, 2 x main (116.00), no discount
 *  A2  Olive Grill, main + soup (76.00), the restaurant's 10% promotion (7.60)
 *  B1  Koshary Corner, 2 x main (116.00), FoodFlow's SAVE10 code (11.60)
 * plus one cancelled order and one delivered about three months ago, which must not count.
 */
async function setup() {
  const customer = await makeUser({ role: 'CUSTOMER' });
  const address = await makeAddress(customer);
  const admin = await makeUser({ role: 'ADMIN' });
  const a = await makeStockedRestaurant({ name: 'Olive Grill' });
  const b = await makeStockedRestaurant({ name: 'Koshary Corner' });
  const driver = await makeDriver();
  const place = async (body = {}) => (await request(app).post('/api/orders').set(authHeader(customer))
    .send({ addressId: address.id, ...body })).body.data;

  await makeCart(customer, a.restaurant, [{ item: a.main, quantity: 2 }]);
  const a1 = await place();
  await knex('promotions').insert({ restaurant_id: a.restaurant.id, name: 'Ten off', kind: 'PERCENT', value: '10.00' });
  await makeCart(customer, a.restaurant, [{ item: a.main, quantity: 1 }, { item: a.soup, quantity: 1 }]);
  const a2 = await place();
  await knex('discount_codes').insert({ code: 'SAVE10', discount_type: 'PERCENT', value: '10.00' });
  await makeCart(customer, b.restaurant, [{ item: b.main, quantity: 2 }]);
  await request(app).post('/api/cart/discount').set(authHeader(customer)).send({ code: 'SAVE10' });
  const b1 = await place();

  const ids = [a1.id, a2.id, b1.id];
  await knex('orders').whereIn('id', ids)
    .update({ status: 'DELIVERED', delivered_at: knex.fn.now(), driver_user_id: driver.user.id, dispatch_state: 'COMPLETED' });
  await makeOrder({ customer, restaurant: a.restaurant, status: 'CANCELLED' });
  await makeOrder({ customer, restaurant: a.restaurant, status: 'DELIVERED', deliveredAt: EARLIER });

  return { customer, admin, driver, a, b, ids, orders: { a1, a2, b1 } };
}

const report = (user, query) => request(app).get('/api/admin/reports/finance').query(query).set(authHeader(user));

describe('the platform report reconciles with the orders', () => {
  it('sums the stored snapshots of the period\'s delivered orders, and only those', async () => {
    const ctx = await setup();
    const res = await report(ctx.admin, { from: today(), to: today() });
    expect(res.status).toBe(200);
    const { totals, restaurants, series, drivers, settings } = res.body.data;
    expect(settings).toMatchObject({ commissionRate: 0.15, driverPayMode: 'DELIVERY_FEE', currency: 'EGP' });

    const rows = await knex('orders').whereIn('id', ctx.ids);
    const db = (key) => sum(rows, key);
    expect(totals.orders).toBe(3);
    expect(totals.gmv).toBe(db('total_amount'));
    expect(totals.grossFood).toBe(db('subtotal'));
    expect(totals.deliveryFee).toBe(db('delivery_fee'));
    expect(totals.tax).toBe(db('tax_amount'));
    expect(totals.cancelledOrders).toBe(1);

    // Who funded each discount.
    expect(totals.restaurantPromotions).toBe('7.60');
    expect(totals.platformDiscounts).toBe('11.60');
    expect((Number(totals.restaurantPromotions) + Number(totals.platformDiscounts)).toFixed(2)).toBe(db('discount_amount'));

    // Every view of the money adds up to the same totals.
    expect(sum(restaurants, 'grossFood')).toBe(totals.grossFood);
    expect(sum(restaurants, 'commission')).toBe(totals.commission);
    expect(sum(restaurants, 'netPayable')).toBe(totals.netPayable);
    expect(sum(series, 'gmv')).toBe(totals.gmv);
    expect(series).toHaveLength(1);
    expect(sum(drivers, 'earnings')).toBe(totals.driverEarning);
    expect(drivers[0]).toMatchObject({ deliveries: 3, earnings: db('delivery_fee') });
  });

  it('pays each restaurant its food sales less its own promotions and the commission', async () => {
    const ctx = await setup();
    const { restaurants } = (await report(ctx.admin, { from: today(), to: today() })).body.data;
    const olive = restaurants.find((r) => r.name === 'Olive Grill');
    const koshary = restaurants.find((r) => r.name === 'Koshary Corner');
    // 116.00 + 76.00 = 192.00 gross; minus the 7.60 promotion = 184.40; 15% = 27.66.
    expect(olive).toMatchObject({ orders: 2, grossFood: '192.00', restaurantPromotions: '7.60', commissionBase: '184.40', commission: '27.66', netPayable: '156.74' });
    // The platform's code does not reduce what the restaurant is paid.
    expect(koshary).toMatchObject({ orders: 1, grossFood: '116.00', platformDiscounts: '11.60', commissionBase: '116.00', commission: '17.40', netPayable: '98.60' });
    for (const r of restaurants) {
      expect((Number(r.netPayable) + Number(r.commission) + Number(r.restaurantPromotions)).toFixed(2)).toBe(r.grossFood);
    }
  });

  it('reports refunds and wallet money', async () => {
    const ctx = await setup();
    await knex('payments').insert({
      order_id: ctx.orders.a1.id, customer_user_id: ctx.customer.id, provider: 'fake', amount: '50.00', currency: 'EGP',
      status: 'REFUNDED', refunded_amount: '50.00', refunded_at: knex.fn.now(),
    });
    await request(app).post(`/api/admin/users/${ctx.customer.id}/wallet/credits`).set(authHeader(ctx.admin))
      .send({ amount: '30.00', reason: 'Goodwill for a cold order' });
    const { totals } = (await report(ctx.admin, { from: today(), to: today() })).body.data;
    expect(totals).toMatchObject({ cardRefunds: '50.00', walletGoodwill: '30.00', walletRefunds: '0.00', walletOutstanding: '30.00' });
  });

  it('is empty for a period with no deliveries', async () => {
    const ctx = await setup();
    const { totals, restaurants } = (await report(ctx.admin, { from: '2024-01-01', to: '2024-01-31' })).body.data;
    expect(totals).toMatchObject({ orders: 0, gmv: '0.00' });
    expect(restaurants).toEqual([]);
  });

  it('groups by month', async () => {
    const ctx = await setup();
    const firstOfMonth = `${dayOf(EARLIER).slice(0, 8)}01`;
    const res = await report(ctx.admin, { from: firstOfMonth, to: today(), groupBy: 'month' });
    expect(res.status).toBe(200);
    // A month is named as one (YYYY-MM), so it cannot be read as its first day.
    expect(res.body.data.series[0].period).toBe(firstOfMonth.slice(0, 7));
    expect(res.body.data.totals.orders).toBe(4);
  });

  it('names a week by its ISO year and number', async () => {
    const ctx = await setup();
    const res = await report(ctx.admin, { from: dayOf(EARLIER), to: today(), groupBy: 'week' });
    expect(res.body.data.series.map((s) => s.period).every((p) => /^\d{4}-W\d{2}$/.test(p))).toBe(true);
  });
});

describe('exports', () => {
  it('downloads the restaurant table as CSV for spreadsheets', async () => {
    const ctx = await setup();
    const res = await request(app).get('/api/admin/reports/finance/export')
      .query({ from: today(), to: today(), section: 'restaurants' }).set(authHeader(ctx.admin));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="foodflow-restaurants-/);
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Restaurant,Orders,Gross food sales,Promotions (restaurant-funded),Discount codes (platform-funded),Commission base,Commission,Net payable');
    expect(lines).toHaveLength(3);
  });

  it('downloads every order line', async () => {
    const ctx = await setup();
    const res = await request(app).get('/api/admin/reports/finance/export')
      .query({ from: today(), to: today(), section: 'orders' }).set(authHeader(ctx.admin));
    const lines = res.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('Order,Restaurant,Delivered at,Gross food sales,Promotions,Commission base,Commission,Net payable,Paid from wallets');
    const rows = lines.slice(1).map((l) => l.split(','));
    expect(rows.map((r) => r[1]).sort()).toEqual(['Koshary Corner', 'Olive Grill', 'Olive Grill']);
    for (const r of rows) expect(r[2]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
});

describe('a restaurant\'s statement', () => {
  it('shows its own orders only and matches its row in the platform report', async () => {
    const ctx = await setup();
    const res = await request(app).get('/api/restaurant/statement').query({ from: today(), to: today() }).set(authHeader(ctx.a.owner));
    expect(res.status).toBe(200);
    const platform = (await report(ctx.admin, { from: today(), to: today() })).body.data;
    const row = platform.restaurants.find((r) => r.name === 'Olive Grill');
    expect(res.body.data.totals).toMatchObject({ orders: 2, grossFood: row.grossFood, commission: row.commission, netPayable: row.netPayable });
    expect(res.body.data.orders.map((o) => o.orderId).sort()).toEqual([ctx.orders.a1.id, ctx.orders.a2.id].sort());
    expect(sum(res.body.data.orders, 'netPayable')).toBe(row.netPayable);

    const csv = await request(app).get('/api/restaurant/statement/export').query({ from: today(), to: today() }).set(authHeader(ctx.a.owner));
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.text.trim().split('\r\n')).toHaveLength(3);
  });
});

describe('CSV column names', () => {
  it('are in Arabic for an Arabic reader, figures unchanged', async () => {
    const ctx = await setup();
    const period = { from: today(), to: today() };
    const en = await request(app).get('/api/admin/reports/finance/export')
      .query({ ...period, section: 'series' }).set(authHeader(ctx.admin));
    const ar = await request(app).get('/api/admin/reports/finance/export')
      .query({ ...period, section: 'series', lang: 'ar' }).set(authHeader(ctx.admin));
    const [enHead, ...enRows] = en.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    const [arHead, ...arRows] = ar.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(enHead).toBe('Period,Orders,GMV,Gross food sales,Commission,Delivery fees,Tax,Paid from wallets');
    expect(arHead.split(',')).toEqual([
      'الفترة', 'الطلبات', 'إجمالي قيمة الطلبات', 'إجمالي مبيعات الطعام', 'العمولة', 'رسوم التوصيل', 'الضريبة', 'المدفوع من المحافظ',
    ]);
    expect(arRows).toEqual(enRows);

    const statement = await request(app).get('/api/restaurant/statement/export')
      .query({ ...period, lang: 'ar' }).set(authHeader(ctx.a.owner));
    expect(statement.text.replace(/^\uFEFF/, '').split('\r\n')[0]).toContain('وقت التوصيل');
    expect((await request(app).get('/api/restaurant/statement/export')
      .query({ ...period, lang: 'fr' }).set(authHeader(ctx.a.owner))).status).toBe(422);
  });
});

describe('CSV dates', () => {
  it('writes when an order was delivered on the platform\'s clock, not in UTC', async () => {
    const ctx = await setup();
    // 22:30 UTC on 4 November is 00:30 on 5 November in Cairo (UTC+2 in November).
    await knex('orders').whereIn('id', [ctx.orders.a1.id, ctx.orders.a2.id]).update({ delivered_at: '2026-11-04T22:30:00Z' });
    const csv = await request(app).get('/api/restaurant/statement/export')
      .query({ from: '2026-11-05', to: '2026-11-05' }).set(authHeader(ctx.a.owner));
    const rows = csv.text.replace(/^\uFEFF/, '').trim().split('\r\n').slice(1);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.split(',')[1]).toBe('2026-11-05 00:30');
  });
});

describe('access and validation', () => {
  it('is admins only for the platform report, owners only for statements', async () => {
    const ctx = await setup();
    expect((await report(ctx.a.owner, { from: today(), to: today() })).status).toBe(403);
    expect((await report(ctx.customer, { from: today(), to: today() })).status).toBe(403);
    expect((await request(app).get('/api/restaurant/statement').query({ from: today(), to: today() }).set(authHeader(ctx.customer))).status).toBe(403);
  });

  it.each([
    [{ from: '2026-11-05', to: '2026-11-01' }],
    [{ from: '2024-01-01', to: '2025-06-01' }],
    [{ from: '2026-13-01', to: '2026-13-02' }],
    [{ from: '05/11/2026', to: '06/11/2026' }],
    [{ from: '2026-11-01', to: '2026-11-05', groupBy: 'year' }],
    [{ to: '2026-11-05' }],
  ])('refuses %o', async (query) => {
    const ctx = await setup();
    expect((await report(ctx.admin, query)).status).toBe(422);
  });
});
