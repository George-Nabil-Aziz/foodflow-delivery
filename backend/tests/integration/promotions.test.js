import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../../src/app.js';
import { knex, resetDatabase } from '../helpers/db.js';
import {
  makeUser, makeAddress, makeStockedRestaurant, makeCart, authHeader,
} from '../helpers/factories.js';

beforeEach(async () => { await resetDatabase(); });

/** Cart: 2 x main at 58.00 + 1 x soup at 18.00 = 134.00 (fee 12.00). */
async function setup() {
  const customer = await makeUser({ role: 'CUSTOMER' });
  const address = await makeAddress(customer);
  const r = await makeStockedRestaurant();
  await makeCart(customer, r.restaurant, [{ item: r.main, quantity: 2 }, { item: r.soup, quantity: 1 }]);
  return { customer, address, ...r };
}

const create = (owner, body) => request(app).post('/api/restaurant/promotions').set(authHeader(owner)).send(body);
const cartOf = async (customer) => (await request(app).get('/api/cart').set(authHeader(customer))).body.data;
const checkout = (customer, address) =>
  request(app).post('/api/orders').set(authHeader(customer)).send({ addressId: address.id });

async function makeCode(code, { type = 'PERCENT', value = '10.00' } = {}) {
  await knex('discount_codes').insert({ code, discount_type: type, value });
  return code;
}

describe('owners manage their promotions', () => {
  it('creates, reads, edits and switches off a promotion', async () => {
    const { owner } = await setup();
    const res = await create(owner, { name: 'Weekend 10%', kind: 'PERCENT', value: 10 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name: 'Weekend 10%', kind: 'PERCENT', value: '10.00', state: 'ACTIVE' });

    const id = res.body.data.id;
    const edited = await request(app).put(`/api/restaurant/promotions/${id}`).set(authHeader(owner))
      .send({ name: 'Weekend 15%', kind: 'PERCENT', value: 15 });
    expect(edited.body.data.value).toBe('15.00');

    const off = await request(app).patch(`/api/restaurant/promotions/${id}/active`).set(authHeader(owner)).send({ isActive: false });
    expect(off.body.data.state).toBe('INACTIVE');

    const list = await request(app).get('/api/restaurant/promotions').set(authHeader(owner));
    expect(list.body.data).toHaveLength(1);
  });

  it.each([
    [{ name: 'X', kind: 'PERCENT', value: 10 }, 'name'],
    [{ name: 'Too much', kind: 'PERCENT', value: 101 }, 'value'],
    [{ name: 'No value', kind: 'FIXED' }, 'value'],
    [{ name: 'Cap on fixed', kind: 'FIXED', value: 10, maxDiscountAmount: 5 }, 'maxDiscountAmount'],
    [{ name: 'Half a deal', kind: 'BUY_X_GET_Y', buyQuantity: 1 }, 'buyItemId'],
    [{ name: 'Backwards', kind: 'PERCENT', value: 10, startsAt: '2026-12-02', endsAt: '2026-12-01' }, 'endsAt'],
  ])('rejects %o', async (body, field) => {
    const { owner } = await setup();
    const res = await create(owner, body);
    expect(res.status).toBe(422);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  it('refuses items and categories from another restaurant', async () => {
    const { owner } = await setup();
    const other = await makeStockedRestaurant();
    const items = await create(owner, { name: 'Steal', kind: 'PERCENT', value: 10, foodItemIds: [other.main.id] });
    expect(items.status).toBe(422);
    const cats = await create(owner, { name: 'Steal', kind: 'PERCENT', value: 10, categoryIds: [other.category.id] });
    expect(cats.status).toBe(422);
    const bxgy = await create(owner, { name: 'Steal', kind: 'BUY_X_GET_Y', buyItemId: other.main.id, buyQuantity: 1, freeQuantity: 1 });
    expect(bxgy.status).toBe(422);
  });

  it('hides another restaurant\'s promotions (404) and the routes from other roles (403)', async () => {
    const { owner, customer } = await setup();
    const mine = (await create(owner, { name: 'Mine only', kind: 'PERCENT', value: 10 })).body.data;
    const other = await makeStockedRestaurant();
    const h = authHeader(other.owner);
    expect((await request(app).get(`/api/restaurant/promotions/${mine.id}`).set(h)).status).toBe(404);
    expect((await request(app).put(`/api/restaurant/promotions/${mine.id}`).set(h)
      .send({ name: 'Hijack', kind: 'PERCENT', value: 90 })).status).toBe(404);
    expect((await request(app).patch(`/api/restaurant/promotions/${mine.id}/active`).set(h).send({ isActive: false })).status).toBe(404);
    expect((await request(app).get('/api/restaurant/promotions').set(h)).body.data).toEqual([]);
    expect((await request(app).get('/api/restaurant/promotions').set(authHeader(customer))).status).toBe(403);
  });
});

describe('promotions price the cart and the order', () => {
  it('applies a percentage automatically, in the cart and at checkout, and snapshots it', async () => {
    const { owner, customer, address } = await setup();
    await create(owner, { name: 'Ten off', kind: 'PERCENT', value: 10 });

    const cart = await cartOf(customer);
    expect(cart.promotion).toMatchObject({ name: 'Ten off', amount: '13.40' });
    expect(cart.totals).toMatchObject({ subtotal: '134.00', discountAmount: '13.40' });

    const res = await checkout(customer, address);
    expect(res.status).toBe(201);
    // 134.00 - 13.40 = 120.60; tax 14% = 16.88; + 12.00 fee.
    expect(res.body.data).toMatchObject({ discountAmount: '13.40', taxAmount: '16.88', totalAmount: '149.48' });
    expect(res.body.data.promotion).toEqual({ name: 'Ten off', amount: '13.40' });
    const [snap] = await knex('order_promotions');
    expect(snap).toMatchObject({ name_snapshot: 'Ten off', amount: '13.40', funded_by: 'RESTAURANT' });
  });

  it('applies buy X get Y on one item', async () => {
    const { owner, customer, address, main } = await setup();
    await create(owner, { name: '2 for 1 grill', kind: 'BUY_X_GET_Y', buyItemId: main.id, buyQuantity: 1, freeQuantity: 1 });
    const res = await checkout(customer, address);
    expect(res.body.data.discountAmount).toBe('58.00');
  });

  it('limits a promotion to its items and categories', async () => {
    const { owner, customer, soup } = await setup();
    await create(owner, { name: 'Soup deal', kind: 'PERCENT', value: 50, foodItemIds: [soup.id] });
    expect((await cartOf(customer)).totals.discountAmount).toBe('9.00');
  });

  it('ignores scheduled, expired and switched-off promotions', async () => {
    const { owner, customer } = await setup();
    await create(owner, { name: 'Later', kind: 'PERCENT', value: 10, startsAt: '2099-01-01' });
    await create(owner, { name: 'Gone', kind: 'PERCENT', value: 10, startsAt: '2020-01-01', endsAt: '2020-02-01' });
    await create(owner, { name: 'Off', kind: 'PERCENT', value: 10, isActive: false });
    const cart = await cartOf(customer);
    expect(cart.promotion).toBeNull();
    expect(cart.totals.discountAmount).toBe('0.00');
  });

  it('does not apply another restaurant\'s promotion', async () => {
    const { customer } = await setup();
    const other = await makeStockedRestaurant();
    await create(other.owner, { name: 'Elsewhere', kind: 'PERCENT', value: 50 });
    expect((await cartOf(customer)).promotion).toBeNull();
  });

  it('keeps the order\'s promotion when the promotion is later edited', async () => {
    const { owner, customer, address } = await setup();
    const promo = (await create(owner, { name: 'Ten off', kind: 'PERCENT', value: 10 })).body.data;
    const order = (await checkout(customer, address)).body.data;
    await request(app).put(`/api/restaurant/promotions/${promo.id}`).set(authHeader(owner))
      .send({ name: 'Renamed', kind: 'PERCENT', value: 50 });
    const again = await request(app).get(`/api/orders/${order.id}`).set(authHeader(customer));
    expect(again.body.data.promotion).toEqual({ name: 'Ten off', amount: '13.40' });
  });
});

describe('a promotion and a discount code never stack', () => {
  it('uses the promotion when it takes more off, and does not use up the code', async () => {
    const { owner, customer, address } = await setup();
    await create(owner, { name: 'Twenty off', kind: 'FIXED', value: 20 });
    await makeCode('SAVE10');
    await request(app).post('/api/cart/discount').set(authHeader(customer)).send({ code: 'SAVE10' });

    const cart = await cartOf(customer);
    expect(cart.totals.discountAmount).toBe('20.00');
    expect(cart.discount).toMatchObject({ code: 'SAVE10', amount: '0.00', outranked: true });

    const res = await checkout(customer, address);
    expect(res.body.data.discountAmount).toBe('20.00');
    expect(res.body.data.discountCode).toBeNull();
    expect(await knex('order_discounts')).toHaveLength(0);
    expect(await knex('order_promotions')).toHaveLength(1);
  });

  it('uses the code when it takes more off', async () => {
    const { owner, customer, address } = await setup();
    await create(owner, { name: 'Five off', kind: 'FIXED', value: 5 });
    await makeCode('SAVE10');
    await request(app).post('/api/cart/discount').set(authHeader(customer)).send({ code: 'SAVE10' });

    const res = await checkout(customer, address);
    expect(res.body.data.discountAmount).toBe('13.40');
    expect(res.body.data.discountCode).toBe('SAVE10');
    expect(res.body.data.promotion).toBeNull();
    expect(await knex('order_promotions')).toHaveLength(0);
  });

  it('prefers the promotion on a tie', async () => {
    const { owner, customer, address } = await setup();
    await create(owner, { name: 'Same', kind: 'FIXED', value: 13.4 });
    await makeCode('SAVE10');
    await request(app).post('/api/cart/discount').set(authHeader(customer)).send({ code: 'SAVE10' });
    const res = await checkout(customer, address);
    expect(res.body.data.promotion.name).toBe('Same');
    expect(await knex('order_discounts')).toHaveLength(0);
  });
});

describe('admins oversee promotions', () => {
  it('lists every restaurant\'s promotions and switches one off, audited, for good', async () => {
    const { owner, customer } = await setup();
    const admin = await makeUser({ role: 'ADMIN' });
    const promo = (await create(owner, { name: 'Too generous', kind: 'PERCENT', value: 90 })).body.data;

    const list = await request(app).get('/api/admin/promotions').set(authHeader(admin));
    expect(list.body.data.map((p) => p.id)).toContain(promo.id);

    const res = await request(app).post(`/api/admin/promotions/${promo.id}/deactivate`).set(authHeader(admin))
      .send({ reason: 'Below cost' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ state: 'DISABLED', disabledByAdmin: true });
    const [log] = await knex('admin_audit_logs').where({ action: 'PROMOTION_DEACTIVATED' });
    expect(log.entity_id).toBe(promo.id);
    expect((await cartOf(customer)).promotion).toBeNull();

    // The owner reads why (owner's decision, December 2026).
    const owned = await request(app).get(`/api/restaurant/promotions/${promo.id}`).set(authHeader(owner));
    expect(owned.body.data).toMatchObject({ disabledByAdmin: true, disabledReason: 'Below cost' });

    // The owner cannot switch it back on.
    const back = await request(app).patch(`/api/restaurant/promotions/${promo.id}/active`).set(authHeader(owner))
      .send({ isActive: true });
    expect(back.status).toBe(409);
    expect(back.body.error.code).toBe('PROMOTION_DISABLED_BY_ADMIN');
  });

  it('requires a reason and an admin', async () => {
    const { owner } = await setup();
    const admin = await makeUser({ role: 'ADMIN' });
    const promo = (await create(owner, { name: 'Ten off', kind: 'PERCENT', value: 10 })).body.data;
    expect((await request(app).post(`/api/admin/promotions/${promo.id}/deactivate`).set(authHeader(admin)).send({})).status).toBe(422);
    expect((await request(app).post(`/api/admin/promotions/${promo.id}/deactivate`).set(authHeader(owner))
      .send({ reason: 'x' })).status).toBe(403);
    expect((await request(app).post('/api/admin/promotions/11111111-1111-1111-1111-111111111111/deactivate')
      .set(authHeader(admin)).send({ reason: 'Below cost' })).status).toBe(404);
  });
});

describe('analytics and the public page', () => {
  it('reports what promotions gave away on delivered orders', async () => {
    const { owner, customer, address } = await setup();
    await create(owner, { name: 'Ten off', kind: 'PERCENT', value: 10 });
    const order = (await checkout(customer, address)).body.data;
    await knex('orders').where({ id: order.id }).update({ status: 'DELIVERED', delivered_at: knex.fn.now() });
    const res = await request(app).get('/api/restaurant/analytics?days=7').set(authHeader(owner));
    expect(res.body.data).toMatchObject({ revenue: '120.60', promotionDiscount: '13.40', promotionOrders: 1 });
  });

  it('lists live promotions on the restaurant page', async () => {
    const { owner, restaurant } = await setup();
    await create(owner, { name: 'Ten off', kind: 'PERCENT', value: 10 });
    await create(owner, { name: 'Off', kind: 'PERCENT', value: 10, isActive: false });
    const res = await request(app).get(`/api/restaurants/${restaurant.id}`);
    expect(res.body.data.promotions.map((p) => p.name)).toEqual(['Ten off']);
  });
});
